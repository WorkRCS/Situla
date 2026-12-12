import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { logger } from 'hono/logger';
import { connectDatabase } from './db.js';
import { createCatalogResponseCache } from './redis-cache.js';
import { createRequestConcurrencyGuard } from './request-guard.js';
import mongoose from 'mongoose';
import { getCookie, setCookie } from 'hono/cookie';
import {
  User, AuthSession, ActivitySession, Movie, TvSeries, AnimeSeries, CartoonMovie, CartoonSeries, CartoonEpisode, GuestSession, Announcement, AnnouncementRead
} from './models.js';
import {
  SESSION_COOKIE, OAUTH_STATE_COOKIE, OAUTH_NONCE_COOKIE,
  authSecret, normalizeEmail, validEmail, validPassword, hashPassword, hashToken, verifyPassword,
  getClientIp, isSameOriginRequest, enforceRateLimit, hasAdminRole, keyedHash,
  getSuspendedSession, isAccountSuspended,
  createLoginSession, getAuthenticatedSession, revokeCurrentSession, safeUser,
  getGoogleOAuthClient, randomToken, safeEqual, clearOAuthCookies
} from './auth.js';
import { getWatchPolicy, addCalendarMonths } from './membership-policy.js';
import { buildSearchYearFilter, escapeSearchRegex, rankSearchResults } from './search-ranking.js';
import adminRouter from './admin.js';
import upcomingRouter from './upcoming.js';
import { encryptSensitiveIp, parseUserAgent } from './admin-analytics.js';
import { approvedCartoonMovieFilter, approvedCartoonSeriesFilter, shuffleCartoonCatalog, cartoonDatabaseDateRange } from './cartoon-catalog.js';
import { deriveCartoonBadges } from './cartoon-seed.js';
import { buildCartoonSearchAlternatives } from './cartoon-search.js';
import { buildNewestFirstSort, PREMIUM_FEED_LIMIT } from './premium-feed.js';
import { buildSearchYearOptions } from './search-year-options.js';
import { getCatalogBadge, recordCatalogPlaybackStart } from './catalog-popularity.js';
import { normalizeSharePosterUrl, detectSharePosterMimeType, SHARE_POSTER_MAX_BYTES } from './media-image.js';
import {
  resolvePlaybackPrincipal, readAccessStatus, startPlaybackSession,
  heartbeatPlaybackSession, stopPlaybackSession
} from './access-control.js';

const app = new Hono();
const IMDB_ID = /^tt\d{5,12}$/i;

if (process.env.NODE_ENV === 'development') app.use('*', logger());
app.use('*', async (c, next) => {
  const suppliedId = String(c.req.header('x-request-id') || '');
  const requestId = /^[a-zA-Z0-9._:-]{1,96}$/.test(suppliedId) ? suppliedId : randomUUID();
  const startedAt = performance.now();
  c.set('requestId', requestId);
  await next();
  const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
  c.header('X-Situla-Request-Id', requestId);
  c.header('Server-Timing', 'app;dur=' + durationMs);
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), picture-in-picture=(), fullscreen=(self "https://vidlink.pro"), autoplay=(self "https://vidlink.pro")');
  c.header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; font-src 'self' https://cdn.jsdelivr.net data:; img-src 'self' data: https:; frame-src https:; connect-src 'self' https:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
  const status = c.res.status;
  if (status >= 500 || durationMs >= 1_000) {
    const event = {
      event: status >= 500 ? 'api_request_failed' : 'api_request_slow',
      requestId,
      method: c.req.method,
      route: new URL(c.req.url).pathname,
      status,
      durationMs,
      cache: c.res.headers.get('x-situla-cache') || null,
      vercelId: c.req.header('x-vercel-id') || null
    };
    (status >= 500 ? console.error : console.warn)(JSON.stringify(event));
  }
});
const catalogResponseCache = createCatalogResponseCache({
  getVariant: async (c, policy) => {
    if (!policy.premiumAware) return 'public';
    return await getPremiumCatalogAccess(c) ? 'premium' : 'standard';
  }
});

app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  await next();
});

function kidsModeEnabled(principal) {
  return principal?.ownerType === 'user'
    ? Boolean(principal.user?.kidsMode)
    : Boolean(principal?.guestSession?.kidsMode);
}

let legacyKidsModePinCleanup;

async function removeLegacyKidsModePinData() {
  if (!legacyKidsModePinCleanup) {
    legacyKidsModePinCleanup = Promise.all([
      User.collection.updateMany(
        { kidsModePinHash: { $exists: true } },
        { $unset: { kidsModePinHash: "" } }
      ),
      GuestSession.collection.updateMany(
        { kidsModePinHash: { $exists: true } },
        { $unset: { kidsModePinHash: "" } }
      )
    ]).catch((error) => {
      legacyKidsModePinCleanup = undefined;
      throw error;
    });
  }
  await legacyKidsModePinCleanup;
}

async function enforceAdultCatalogBoundary(c, next) {
  const pathname = new URL(c.req.url).pathname;
  const method = c.req.method.toUpperCase();

  // Reject malformed and empty lookups before opening MongoDB. This preserves
  // predictable 4xx/empty responses during a database outage and avoids
  // spending a connection on searches that cannot return catalog records.
  if ((pathname === '/api/search' || pathname === '/api/search/filters') && method === 'GET') {
    const selectedType = String(c.req.query('type') || 'all').toLowerCase();
    const allowedTypes = new Set(['all', 'movie', 'tv', 'anime']);
    if (!allowedTypes.has(selectedType)) {
      return c.json({ error: 'Choose a valid catalog filter.', items: [] }, 400);
    }
    if (pathname === '/api/search') {
      const selectedSort = String(c.req.query('sort') || 'relevance').toLowerCase();
      if (!new Set(['relevance', 'newest', 'popular', 'rating']).has(selectedSort)) {
        return c.json({ error: 'Choose a valid search sort order.', items: [] }, 400);
      }
      const query = safeText(c.req.query('q'));
      const yearText = String(c.req.query('year') || '').trim();
      const year = yearText ? Number(yearText) : null;
      if (yearText && (!/^\d{4}$/.test(yearText) || !Number.isInteger(year) ||
          year < 1870 || year > new Date().getFullYear())) {
        return c.json({ error: 'Choose a valid release year.', items: [] }, 400);
      }
      if ((query && query.length < 3) || (!query && selectedType === 'all' && year === null)) {
        return c.json({ items: [] });
      }
    }
  }

  const movieDetail = pathname.match(/^\/api\/movies\/([^/]+)$/);
  if (movieDetail && movieDetail[1] !== 'discover' &&
      !IMDB_ID.test(decodeURIComponent(movieDetail[1]).toLowerCase())) {
    return c.json({ error: 'Invalid IMDb title ID.' }, 400);
  }

  const tvDetail = pathname.match(/^\/api\/tv\/([^/]+)(?:\/seasons\/([^/]+))?$/);
  if (tvDetail) {
    const tmdbText = decodeURIComponent(tvDetail[1]);
    const seasonText = tvDetail[2] == null ? null : decodeURIComponent(tvDetail[2]);
    if (!/^[0-9]{1,12}$/.test(tmdbText) || !Number.isSafeInteger(Number(tmdbText)) ||
        Number(tmdbText) < 1 || (seasonText !== null &&
        (!/^[0-9]{1,3}$/.test(seasonText) || !Number.isSafeInteger(Number(seasonText))))) {
      return c.json({ error: 'Invalid TMDB series or season ID.' }, 400);
    }
  }

  const animeDetail = pathname.match(/^\/api\/anime\/([^/]+)$/);
  if (animeDetail && (!/^[0-9]{1,12}$/.test(decodeURIComponent(animeDetail[1])) ||
      Number(decodeURIComponent(animeDetail[1])) < 1)) {
    return c.json({ error: 'Invalid MyAnimeList ID.' }, 400);
  }

  if (pathname.startsWith('/api/upcoming')) {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !isSameOriginRequest(c)) {
      return c.json({ error: 'A same-origin request is required.' }, 403);
    }
    if (method === 'GET' && pathname === '/api/upcoming') {
      const type = String(c.req.query('type') || 'all').toLowerCase();
      if (!['all', 'movie', 'tv', 'anime'].includes(type)) {
        return c.json({ error: 'Choose Movies, TV Series or Anime.', items: [] }, 400);
      }
    }
    const upcomingAction = pathname.match(/^\/api\/upcoming\/([^/]+)\/(waitlist|poster)$/);
    if (upcomingAction && !/^[a-f0-9]{24}$/i.test(decodeURIComponent(upcomingAction[1]))) {
      return c.json({
        error: upcomingAction[2] === 'poster' ? 'Invalid upcoming poster.' : 'Invalid upcoming item.'
      }, 400);
    }
  }

  try {
    await connectDatabase();
    const principal = await resolvePlaybackPrincipal(c);
    c.set('situlaPrincipal', principal);
    if (kidsModeEnabled(principal)) {
      return c.json({
        error: 'Kids Mode is active. Only the approved Cartoons catalog is available.',
        code: 'KIDS_MODE_ACTIVE',
        redirectTo: '/cartoons'
      }, 403);
    }
    await next();
  } catch (error) {
    return apiError(c, error, 'Kids Mode access could not be verified.');
  }
}

for (const path of [
  '/api/movies', '/api/movies/*',
  '/api/tv', '/api/tv/*',
  '/api/anime', '/api/anime/*',
  '/api/search', '/api/search/*',
  '/api/upcoming', '/api/upcoming/*'
]) app.use(path, enforceAdultCatalogBoundary);

// Cache only after account and Kids Mode boundaries have been verified.
// A cache hit must never bypass an account's current content restrictions.
app.use('/api/*', catalogResponseCache);

// Cache hits return before consuming a database admission slot. Cache misses and non-cache APIs remain bounded.
app.use('/api/*', createRequestConcurrencyGuard({
  maxConcurrent: 8,
  maxQueued: 48,
  queueTimeoutMs: 800
}));

app.get('/api/kids-mode', async (c) => {
  try {
    await connectDatabase();
    await removeLegacyKidsModePinData();
    const principal = await resolvePlaybackPrincipal(c);
    return c.json({
      enabled: kidsModeEnabled(principal),
      viewer: principal.ownerType
    });
  } catch (error) {
    return apiError(c, error, 'Kids Mode settings are unavailable.');
  }
});

app.post('/api/kids-mode', async (c) => {
  const originFailure = requireSameOrigin(c);
  if (originFailure) return originFailure;
  try {
    await connectDatabase();
    await removeLegacyKidsModePinData();
    const principal = await resolvePlaybackPrincipal(c);
    const body = await c.req.json().catch(() => ({}));
    if (typeof body.enabled !== 'boolean') {
      return c.json({ error: 'Choose whether Kids Mode should be enabled.', code: 'KIDS_MODE_INVALID' }, 400);
    }
    const collection = principal.ownerType === 'user' ? User.collection : GuestSession.collection;
    const documentId = principal.ownerType === 'user' ? principal.ownerId : principal.guestSession?._id;
    if (!documentId) return c.json({ error: 'Account session not found.', code: 'SESSION_NOT_FOUND' }, 404);
    const result = await collection.updateOne(
      { _id: documentId },
      {
        $set: { kidsMode: body.enabled },
        $unset: { kidsModePinHash: "" }
      }
    );
    if (!result.matchedCount) return c.json({ error: 'Account session not found.', code: 'SESSION_NOT_FOUND' }, 404);
    return c.json({ enabled: Boolean(body.enabled) });
  } catch (error) {
    return apiError(c, error, 'Kids Mode could not be updated.');
  }
});

async function readSharePosterBytes(response) {
  const advertisedLength = Number(response.headers.get('content-length') || 0);
  if (advertisedLength > SHARE_POSTER_MAX_BYTES) {
    await response.body?.cancel().catch(() => {});
    const error = new Error('Poster image is too large to share.');
    error.status = 413;
    throw error;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > SHARE_POSTER_MAX_BYTES) {
      const error = new Error('Poster image is too large to share.');
      error.status = 413;
      throw error;
    }
    return bytes;
  }

  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > SHARE_POSTER_MAX_BYTES) {
        await reader.cancel().catch(() => {});
        const error = new Error('Poster image is too large to share.');
        error.status = 413;
        throw error;
      }
      chunks.push(Buffer.from(value));
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  return Buffer.concat(chunks, totalBytes);
}

async function fetchSharePosterSource(initialUrl) {
  let currentUrl = initialUrl;
  for (let redirectCount = 0; redirectCount <= 2; redirectCount += 1) {
    const response = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.1',
        'User-Agent': 'Mozilla/5.0 (compatible; SitulaShare/1.0)'
      }
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => {});
      if (!location || redirectCount === 2) throw new Error('Poster source redirected too many times.');
      const redirectedUrl = normalizeSharePosterUrl(new URL(location, currentUrl).toString());
      if (!redirectedUrl) throw new Error('Poster source redirected to an unsupported host.');
      currentUrl = redirectedUrl;
      continue;
    }

    return response;
  }
  throw new Error('Poster source could not be reached.');
}

app.get('/api/share-poster', async (c) => {
  const posterUrl = normalizeSharePosterUrl(c.req.query('url'));
  if (!posterUrl) return c.json({ error: 'This poster source is not supported for sharing.' }, 400);

  try {
    const upstream = await fetchSharePosterSource(posterUrl);
    if (!upstream.ok) {
      await upstream.body?.cancel().catch(() => {});
      return c.json({ error: 'The poster image is temporarily unavailable.' }, 502);
    }

    const bytes = await readSharePosterBytes(upstream);
    const contentType = detectSharePosterMimeType(bytes);
    if (!contentType || !bytes.length) {
      return c.json({ error: 'The poster source did not return a supported image.' }, 415);
    }

    const extension = contentType === 'image/jpeg' ? 'jpg'
      : contentType === 'image/png' ? 'png'
      : contentType === 'image/webp' ? 'webp'
      : contentType === 'image/avif' ? 'avif' : 'gif';
    return c.body(new Uint8Array(bytes), 200, {
      'Content-Type': contentType,
      'Content-Length': String(bytes.length),
      'Content-Disposition': 'inline; filename="situla-poster.' + extension + '"',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff'
    });
  } catch (error) {
    const status = error?.status === 413 ? 413 : 502;
    console.error('Share poster proxy failed:', error?.message || 'Unknown error');
    return c.json({ error: status === 413 ? 'Poster image is too large to share.' : 'The poster image is temporarily unavailable.' }, status);
  }
});

app.route('/api/admin', adminRouter);
app.route('/api/upcoming', upcomingRouter);

export function pageOptions(c, defaultLimit = 10, maxLimit = 10) {
  const requestedPage = Number(c.req.query('page') || 1);
  const requestedLimit = Number(c.req.query('limit') || defaultLimit);
  return {
    page: Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100000) : 1,
    limit: Number.isSafeInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, maxLimit) : defaultLimit
  };
}

const catalogAccessMemo = new Map();
const CATALOG_ACCESS_MEMO_TTL_MS = 5_000;
const CATALOG_ACCESS_MEMO_MAX_ENTRIES = 1_000;

async function resolveCatalogAccess(sessionToken) {
  // Catalog tier lookup is tied to the authenticated account session, not a device registry.
  await connectDatabase();
  const now = new Date();
  const session = await AuthSession.findOne({
    tokenHash: hashToken(sessionToken),
    revokedAt: null
  }).select('userId').lean();
  if (!session) return null;

  const user = await User.findById(session.userId).select('status suspendedUntil planId membership').lean();
  if (!user) return null;

  const suspensionExpired = user.status === 'suspended' && user.suspendedUntil &&
    new Date(user.suspendedUntil) <= now;
  if (user.status !== 'active' && !suspensionExpired) return null;
  return getWatchPolicy(user, now).planId === 'premium' ? { plan: 'premium' } : null;
}

async function getMemoizedCatalogAccess(sessionToken) {
  const key = hashToken('catalog-tier:' + sessionToken);
  const now = Date.now();
  const existing = catalogAccessMemo.get(key);
  if (existing && existing.expiresAt > now) {
    catalogAccessMemo.delete(key);
    catalogAccessMemo.set(key, existing);
    return existing.promise;
  }
  if (existing) catalogAccessMemo.delete(key);

  const entry = { expiresAt: Number.POSITIVE_INFINITY, promise: null };
  entry.promise = resolveCatalogAccess(sessionToken).then((access) => {
    entry.expiresAt = Date.now() + CATALOG_ACCESS_MEMO_TTL_MS;
    return access;
  }).catch((error) => {
    catalogAccessMemo.delete(key);
    throw error;
  });
  catalogAccessMemo.set(key, entry);
  while (catalogAccessMemo.size > CATALOG_ACCESS_MEMO_MAX_ENTRIES) {
    const oldestKey = catalogAccessMemo.keys().next().value;
    if (oldestKey === key) break;
    catalogAccessMemo.delete(oldestKey);
  }
  return entry.promise;
}

async function getPremiumCatalogAccess(c) {
  if (c.get('premiumCatalogAccessResolved')) return c.get('premiumCatalogAccess');

  const principal = c.get('situlaPrincipal');
  if (principal) {
    const access = principal.ownerType === 'user' &&
      getWatchPolicy(principal.user || null).planId === 'premium'
      ? { plan: 'premium' }
      : null;
    c.set('premiumCatalogAccessResolved', true);
    c.set('premiumCatalogAccess', access);
    return access;
  }

  const sessionToken = getCookie(c, SESSION_COOKIE);
  // Anonymous traffic stays on the public feed and never opens a database connection for cache lookup.
  if (!sessionToken) {
    c.set('premiumCatalogAccessResolved', true);
    c.set('premiumCatalogAccess', null);
    return null;
  }

  const access = await getMemoizedCatalogAccess(sessionToken);
  c.set('premiumCatalogAccessResolved', true);
  c.set('premiumCatalogAccess', access);
  return access;
}

async function findNewestFeedPage({ Model, filter, sort, page, limit, select }) {
  const offset = (page - 1) * limit;
  let query = Model.find(filter);
  if (select) query = query.select(select);
  const [items, total] = await Promise.all([
    query.sort(sort).skip(offset).limit(limit).lean(),
    Model.countDocuments(filter)
  ]);
  return { items, total };
}

function safeText(value) {
  return String(value || '').trim().slice(0, 80);
}

function enrichCinematicMediaDto(dto, media, runtimeMinutes = null) {
  const score = Math.max(0, Math.min(100, Math.round((Number(dto.voteAverage) || 0) * 10)));
  const popularity = Number(media?.popularity) || Number(media?.anilistPopularity) || 0;
  const trending = Number(media?.trendScore) || Number(media?.anilistTrending) || popularity;
  const durationMinutes = Number(runtimeMinutes) || Number(media?.runtime) || 0;
  const totalDuration = durationMinutes > 0 ? Math.round(durationMinutes * 60) : 0;
  const badges = [];
  if (score >= 80) badges.push('Highly Rated');
  if (popularity >= 7500 || trending >= 7500) badges.push('Trending');
  if (totalDuration >= 5400) badges.push('Extended');

  return {
    ...dto,
    heroBillboardData: {
      backdropUrl: dto.backdropUrl || dto.posterUrl || null,
      trailerUrl: dto.trailerUrl || '',
      logoGraphic: null,
      matchScore: score
    },
    watchProgress: {
      playedDuration: 0,
      totalDuration,
      progressPercent: 0
    },
    badges,
    trendingScore: Math.max(0, Math.round(trending)),
    shimmerSkeletonState: 'poster'
  };
}

function catalogEnvelope(items, pagination, extra = {}) {
  return {
    success: true,
    data: items,
    ...extra,
    items,
    pagination
  };
}

export function movieDto(movie) {
  const imdbId = String(movie.imdbId || '').toLowerCase();
  const dto = {
    id: String(movie._id),
    imdbId,
    imdbUrl: IMDB_ID.test(imdbId) ? 'https://www.imdb.com/title/' + imdbId + '/' : null,
    title: movie.title,
    originalTitle: movie.originalTitle || '',
    overview: movie.overview || '',
    posterUrl: movie.posterUrl || null,
    backdropUrl: movie.backdropUrl || null,
    releaseDate: movie.releaseDate || null,
    releaseYear: movie.releaseYear || null,
    runtime: movie.runtime || null,
    voteAverage: Number(movie.voteAverage) || 0,
    voteCount: Number(movie.voteCount) || 0,
    popularity: Number(movie.popularity) || 0,
    catalogBadge: getCatalogBadge(movie, 'movie'),
    genres: Array.isArray(movie.genres) ? movie.genres : [],
    keywords: Array.isArray(movie.keywords) ? movie.keywords : [],
    certification: movie.certification || '',
    createdAt: movie.createdAt,
    updatedAt: movie.updatedAt
  };
  return enrichCinematicMediaDto(dto, movie, dto.runtime);
}

export function movieDetailsDto(movie) {
  return {
    ...movieDto(movie),
    tagline: movie.tagline || '',
    originalLanguage: movie.originalLanguage || '',
    adult: Boolean(movie.adult),
    status: movie.status || '',
    homepage: movie.homepage || '',
    sourceUrl: movie.sourceUrl || '',
    metadataSource: movie.metadataSource || '',
    budget: Number(movie.budget) || 0,
    revenue: Number(movie.revenue) || 0,
    productionCompanies: Array.isArray(movie.productionCompanies) ? movie.productionCompanies : [],
    productionCountries: Array.isArray(movie.productionCountries) ? movie.productionCountries : [],
    spokenLanguages: Array.isArray(movie.spokenLanguages) ? movie.spokenLanguages : [],
    cast: Array.isArray(movie.cast) ? movie.cast.map((person) => ({
      name: person.name || '',
      character: person.character || '',
      profileUrl: person.profileUrl || null
    })) : [],
    directors: Array.isArray(movie.directors) ? movie.directors : [],
    writers: Array.isArray(movie.writers) ? movie.writers : [],
    trailerUrl: movie.trailerUrl || '',
    collection: movie.collectionInfo ? {
      name: movie.collectionInfo.name || '',
      posterUrl: movie.collectionInfo.posterUrl || null,
      backdropUrl: movie.collectionInfo.backdropUrl || null
    } : null
  };
}

export function tvSeriesDto(series) {
  const tmdbId = Number(series.tmdbId) || null;
  const dto = {
    id: String(series._id),
    tmdbId,
    tmdbUrl: tmdbId ? 'https://www.themoviedb.org/tv/' + tmdbId : null,
    externalImdbId: String(series.externalImdbId || '').toLowerCase() || null,
    title: series.title,
    originalTitle: series.originalTitle || '',
    overview: series.overview || '',
    posterUrl: series.posterUrl || null,
    backdropUrl: series.backdropUrl || null,
    firstAirDate: series.firstAirDate || null,
    releaseYear: series.releaseYear || null,
    runtime: Number(series.runtime) || null,
    adult: Boolean(series.adult),
    certification: series.certification || '',
    voteAverage: Number(series.voteAverage) || 0,
    voteCount: Number(series.voteCount) || 0,
    popularity: Number(series.popularity) || 0,
    catalogBadge: getCatalogBadge(series, 'tv'),
    genres: Array.isArray(series.genres) ? series.genres : [],
    keywords: Array.isArray(series.keywords) ? series.keywords : [],
    metadataSource: series.metadataSource || '',
    sourceUrl: series.sourceUrl || '',
    referenceUrl: series.referenceUrl || '',
    network: series.network || '',
    country: series.country || '',
    creators: Array.isArray(series.creators) ? series.creators : [],
    numberOfSeasons: Number(series.numberOfSeasons) || (series.seasons || []).filter((season) => Number(season.seasonNumber) > 0).length,
    numberOfEpisodes: Number(series.numberOfEpisodes) || (series.seasons || []).reduce((sum, season) => sum + (Number(season.episodeCount) || 0), 0),
    seasons: (series.seasons || []).map((season) => ({
      seasonNumber: season.seasonNumber,
      name: season.name || '',
      airDate: season.airDate || null,
      episodeCount: Number(season.episodeCount) || (season.episodes || []).length,
      posterUrl: season.posterUrl || null
    })),
    status: series.status || ''
  };
  return enrichCinematicMediaDto(dto, series, dto.runtime);
}

export function tvSeasonDto(season) {
  return {
    seasonNumber: season.seasonNumber,
    name: season.name || '',
    overview: season.overview || '',
    airDate: season.airDate || null,
    episodeCount: Number(season.episodeCount) || (season.episodes || []).length,
    posterUrl: season.posterUrl || null,
    episodes: (season.episodes || []).map((episode) => ({
      episodeNumber: episode.episodeNumber,
      name: episode.name || '',
      overview: episode.overview || '',
      airDate: episode.airDate || null,
      runtime: episode.runtime || null,
      stillUrl: episode.stillUrl || null,
      voteAverage: Number(episode.voteAverage) || 0
    }))
  };
}

export function animeSeriesDto(anime) {
  const dto = {
    id: String(anime._id),
    malId: anime.malId,
    anilistId: anime.anilistId ?? null,
    anilistUrl: anime.anilistUrl || (anime.anilistId ? 'https://anilist.co/anime/' + anime.anilistId : ''),
    anilistScore: Number(anime.anilistScore) || 0,
    anilistPopularity: Number(anime.anilistPopularity) || 0,
    anilistTrending: Number(anime.anilistTrending) || 0,
    anilistFavourites: Number(anime.anilistFavourites) || 0,
    anilistTags: Array.isArray(anime.anilistTags) ? anime.anilistTags : [],
    anilistUpdatedAt: anime.anilistUpdatedAt || null,
    malUrl: anime.malUrl || ('https://myanimelist.net/anime/' + anime.malId),
    title: anime.title,
    titleEnglish: anime.titleEnglish || '',
    titleJapanese: anime.titleJapanese || '',
    synopsis: anime.synopsis || '',
    posterUrl: anime.posterUrl || null,
    posterFallbackUrl: anime.posterFallbackUrl || null,
    backdropUrl: anime.backdropUrl || anime.bannerUrl || anime.posterUrl || null,
    bannerUrl: anime.bannerUrl || anime.backdropUrl || null,
    sourceUrl: anime.sourceUrl || '',
    metadataSource: anime.metadataSource || '',
    trailerUrl: anime.trailerUrl || null,
    airedFrom: anime.airedFrom || null,
    releaseYear: anime.releaseYear || null,
    episodes: anime.episodes ?? null,
    duration: anime.duration || '',
    score: Number(anime.score) || 0,
    scoredBy: Number(anime.scoredBy) || 0,
    rank: anime.rank ?? null,
    popularity: anime.popularity ?? null,
    catalogBadge: getCatalogBadge(anime, 'anime'),
    status: anime.status || '',
    season: anime.season || '',
    type: anime.type || 'TV',
    source: anime.source || '',
    genres: Array.isArray(anime.genres) ? anime.genres : [],
    themes: Array.isArray(anime.themes) ? anime.themes : [],
    demographics: Array.isArray(anime.demographics) ? anime.demographics : [],
    studios: Array.isArray(anime.studios) ? anime.studios : [],
    producers: Array.isArray(anime.producers) ? anime.producers : [],
    episodeGuide: Array.isArray(anime.episodeGuide) ? anime.episodeGuide.map((episode) => ({
      episodeNumber: Number(episode.episodeNumber),
      absoluteEpisodeNumber: episode.absoluteEpisodeNumber ?? null,
      seasonNumber: Number(episode.seasonNumber) || 1,
      title: episode.title || '',
      titleJapanese: episode.titleJapanese || '',
      overview: episode.overview || '',
      airDate: episode.airDate || null,
      runtime: episode.runtime || null,
      imageUrl: episode.imageUrl || null,
      tvdbEpisodeId: episode.tvdbEpisodeId || null
    })) : [],
    relatedAnime: Array.isArray(anime.relatedAnime) ? anime.relatedAnime.map((item) => ({
      malId: Number(item.malId),
      title: item.title || '',
      relationType: item.relationType || 'RELATED',
      episodes: item.episodes ?? null,
      seasonYear: item.seasonYear ?? null,
      posterUrl: item.posterUrl || null
    })) : [],
    nextAiringEpisode: anime.nextAiringEpisode ? {
      episode: Number(anime.nextAiringEpisode.episode) || null,
      airDate: anime.nextAiringEpisode.airDate || null
    } : null,
    rating: anime.rating || ''
  };
  return enrichCinematicMediaDto(dto, anime, Number.parseInt(String(anime.duration || '').match(/\d+/)?.[0] || '24', 10));
}

app.get('/api/health', async (c) => {
  const required = ['MONGODB_URI', 'MONGODB_DB_NAME', 'AUTH_SECRET'];
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length) return c.json({ status: 'needs_configuration', missing, database: 'not_checked' }, 503);
  try {
    authSecret();
  } catch {
    return c.json({ status: 'needs_configuration', invalid: ['AUTH_SECRET must contain at least 32 bytes'], database: 'not_checked' }, 503);
  }
  try {
    await connectDatabase();
    await Movie.db.db.admin().ping();
    return c.json({
      status: 'ok',
      service: 'situla-backend',
      database: 'connected',
      authentication: 'enabled',
      googleOAuth: process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI ? 'configured' : 'needs_configuration'
    });
  } catch (error) {
    console.error('Health check failed:', error.message);
    return c.json({ status: 'error', database: 'unavailable' }, 503);
  }
});


// Authentication and server-owned access control.
function apiError(c, error, fallback = 'The request could not be completed.') {
  const status = Number.isInteger(error?.status) ? error.status : 500;
  if (status >= 500) console.error('Authentication/access request failed:', error?.cause?.message || error?.message || fallback);
  const safeConfigurationMessage = ['AUTH_SECRET_NOT_CONFIGURED', 'DATABASE_NOT_CONFIGURED']
    .includes(error?.code);
  return c.json({
    error: status >= 500 && !safeConfigurationMessage ? fallback : (error?.message || fallback),
    code: error?.code || 'REQUEST_FAILED',
    ...(error?.access ? { access: error.access } : {})
  }, status);
}

function requireSameOrigin(c) {
  if (isSameOriginRequest(c)) return null;
  return c.json({ error: 'Cross-origin request rejected.', code: 'ORIGIN_CHECK_FAILED' }, 403);
}

function displayNameFromEmail(email) {
  const local = email.split('@')[0].replace(/[._+-]+/g, ' ').trim();
  return local.replace(/\b\w/g, (letter) => letter.toUpperCase()).slice(0, 80) || 'Situla Member';
}

app.post('/api/auth/email', async (c) => {
  const originFailure = requireSameOrigin(c);
  if (originFailure) return originFailure;
  const body = await c.req.json().catch(() => ({}));
  const email = normalizeEmail(body.email);
  const password = body.password;
  if (!validEmail(email)) {
    return c.json({ error: 'Enter a valid email address.', code: 'INVALID_EMAIL' }, 400);
  }
  if (!validPassword(password)) {
    return c.json({ error: 'Password must contain at least 10 characters and no more than 128 bytes.', code: 'INVALID_PASSWORD' }, 400);
  }
  try {
    await connectDatabase();
    authSecret();
    const ip = getClientIp(c) || 'unknown';
    if (!await enforceRateLimit('email-login:' + ip + ':' + email, 8, 15 * 60)) {
      return c.json({ error: 'Too many sign-in attempts. Please try again later.', code: 'RATE_LIMITED' }, 429);
    }

    let user = await User.findOne({ email }).select('+passwordHash');
    let created = false;
    if (user) {
      if (await isAccountSuspended(user)) return c.json({ error: 'This account is suspended.', code: 'ACCOUNT_SUSPENDED', suspendedUntil: user.suspendedUntil || null, reason: user.suspensionReason || '' }, 403);
      if (!user.passwordHash || !await verifyPassword(password, user.passwordHash)) {
        return c.json({ error: 'Email or password is incorrect.', code: 'INVALID_CREDENTIALS' }, 401);
      }
      if (!user.hasPassword) {
        user.hasPassword = true;
        await user.save();
      }
    } else {
      const passwordHash = await hashPassword(password);
      try {
        user = await User.create({
          email,
          displayName: displayNameFromEmail(email),
          passwordHash,
          hasPassword: true,
          emailVerified: false,
          role: 'user',
          planId: 'free',
          membership: { status: 'inactive', billingCycle: null, startedAt: null, expiresAt: null },
          status: 'active'
        });
        created = true;
      } catch (error) {
        if (error?.code !== 11000) throw error;
        user = await User.findOne({ email }).select('+passwordHash');
        if (!user || !user.passwordHash || !await verifyPassword(password, user.passwordHash)) {
          return c.json({ error: 'Email or password is incorrect.', code: 'INVALID_CREDENTIALS' }, 401);
        }
      }
    }

    await createLoginSession(c, user);
    return c.json({ user: safeUser(user), created }, created ? 201 : 200);
  } catch (error) {
    return apiError(c, error, 'Email sign-in is temporarily unavailable.');
  }
});

app.get('/api/auth/google', async (c) => {
  try {
    await connectDatabase();
    authSecret();
    const ip = getClientIp(c) || 'unknown';
    if (!await enforceRateLimit('google-oauth:' + ip, 10, 15 * 60)) {
      return c.json({ error: 'Too many Google sign-in attempts. Try again later.', code: 'RATE_LIMITED' }, 429);
    }
    const state = randomToken(32);
    const nonce = randomToken(32);
    const client = getGoogleOAuthClient();
    const options = {
      access_type: 'online',
      prompt: 'select_account',
      response_type: 'code',
      scope: ['openid', 'email', 'profile'],
      state,
      nonce
    };
    setCookie(c, OAUTH_STATE_COOKIE, state, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production',
      sameSite: 'Lax', path: '/api/auth/google', maxAge: 600
    });
    setCookie(c, OAUTH_NONCE_COOKIE, nonce, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production',
      sameSite: 'Lax', path: '/api/auth/google', maxAge: 600
    });
    return c.redirect(client.generateAuthUrl(options), 302);
  } catch (error) {
    if (error?.code === 'GOOGLE_NOT_CONFIGURED') return c.redirect('/login?authError=google', 302);
    return apiError(c, error, 'Google Sign-in is not available yet. Check the server configuration.');
  }
});

app.get('/api/auth/google/callback', async (c) => {
  try {
    await connectDatabase();
    authSecret();
    const query = c.req.query();
    const expectedState = getCookie(c, OAUTH_STATE_COOKIE);
    const expectedNonce = getCookie(c, OAUTH_NONCE_COOKIE);
    if (query.error || !query.code || !safeEqual(query.state, expectedState) || !expectedNonce) {
      clearOAuthCookies(c);
      return c.redirect('/login?authError=google', 302);
    }

    const client = getGoogleOAuthClient();
    const tokenResponse = await client.getToken(query.code);
    if (!tokenResponse.tokens?.id_token) throw new Error('Google did not return an ID token.');
    const ticket = await client.verifyIdToken({
      idToken: tokenResponse.tokens.id_token,
      audience: process.env.GOOGLE_CLIENT_ID
    });
    const identity = ticket.getPayload();
    if (!identity?.sub || !identity.email || identity.email_verified !== true ||
        !safeEqual(identity.nonce, expectedNonce)) {
      throw new Error('Google identity verification failed.');
    }

    const email = normalizeEmail(identity.email);
    if (!validEmail(email)) throw new Error('Google returned an invalid account email.');
    let user = await User.findOne({ googleSub: String(identity.sub) }).select('+passwordHash');
    if (user && user.email !== email) throw new Error('Google account identity does not match the saved account.');
    if (!user) {
      user = await User.findOne({ email }).select('+passwordHash');
      if (user) {
        if (await isAccountSuspended(user)) throw new Error('This account is suspended.');
        if (user.googleSub && user.googleSub !== String(identity.sub)) throw new Error('This email is already linked to another Google identity.');
        user.googleSub = String(identity.sub);
        user.emailVerified = true;
        await user.save();
      } else {
        try {
          user = await User.create({
            email,
            displayName: String(identity.name || displayNameFromEmail(email)).slice(0, 80),
            googleSub: String(identity.sub),
            emailVerified: true,
            role: 'user',
            status: 'active',
            planId: 'free',
            membership: { status: 'inactive', billingCycle: null, startedAt: null, expiresAt: null }
          });
        } catch (error) {
          if (error?.code !== 11000) throw error;
          user = await User.findOne({ $or: [{ email }, { googleSub: String(identity.sub) }] }).select('+passwordHash');
          if (!user || user.email !== email || (user.googleSub && user.googleSub !== String(identity.sub))) throw error;
          if (!user.googleSub) {
            user.googleSub = String(identity.sub);
            user.emailVerified = true;
            user.hasPassword = Boolean(user.passwordHash);
            await user.save();
          }
        }
      }
    }
    if (await isAccountSuspended(user) || user.status !== 'active') {
      throw new Error('This account is suspended or unavailable.');
    }
    await createLoginSession(c, user);
    clearOAuthCookies(c);
    return c.redirect('/profile', 302);
  } catch (error) {
    console.error('Google OAuth callback failed:', error?.message || 'Unknown OAuth error');
    clearOAuthCookies(c);
    return c.redirect('/login?authError=google', 302);
  }
});

app.get('/api/auth/me', async (c) => {
  try {
    await connectDatabase();
    const suspended = await getSuspendedSession(c);
    if (suspended) {
      return c.json({
        error: 'This account is temporarily suspended.',
        code: 'ACCOUNT_SUSPENDED',
        suspendedUntil: suspended.user.suspendedUntil || null,
        reason: suspended.user.suspensionReason || ''
      }, 403);
    }
    const authenticated = await getAuthenticatedSession(c);
    if (!authenticated) return c.json({ error: 'Sign-in required.', code: 'UNAUTHENTICATED' }, 401);
    const user = authenticated.user;
    const access = await readAccessStatus({ ownerType: 'user', ownerId: user._id, user });
    return c.json({ user: safeUser(user), access });
  } catch (error) {
    return apiError(c, error, 'Could not load the account session.');
  }
});

app.post('/api/presence', async (c) => {
  const originFailure = requireSameOrigin(c);
  if (originFailure) return originFailure;
  try {
    const body = await c.req.json().catch(() => ({}));
    const activityId = String(body.activityId || '');
    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(activityId) ||
        (body.active !== undefined && typeof body.active !== 'boolean') ||
        (body.stop !== undefined && typeof body.stop !== 'boolean')) {
      return c.json({ error: 'Invalid activity heartbeat.' }, 400);
    }
    await connectDatabase();
    const principal = await resolvePlaybackPrincipal(c);
    const sourceSessionId = principal.ownerType === 'user'
      ? principal.session._id : principal.guestSession._id;
    const sessionKey = keyedHash('activity-session:' + principal.ownerType + ':' + sourceSessionId + ':' + activityId);
    const now = new Date();
    const ip = getClientIp(c);
    const userAgent = String(c.req.header('user-agent') || '').slice(0, 500);
    const parsedAgent = parseUserAgent(userAgent);
    const existing = await ActivitySession.findOne({ sessionKey });
    const deltaSeconds = existing && !existing.endedAt
      ? Math.min(90, Math.max(0, Math.floor((now.getTime() - new Date(existing.lastSeenAt).getTime()) / 1000)))
      : 0;
    const set = {
      ownerType: principal.ownerType,
      ownerId: principal.ownerId,
      guestAccessId: principal.ownerType === 'guest' ? principal.ownerId : null,
      lastSeenAt: now,
      isActive: body.stop === true ? false : body.active === true,
      endedAt: body.stop === true ? now : null,
      ipHash: ip ? keyedHash('activity-ip:' + ip) : null,
      ipEncrypted: ip ? encryptSensitiveIp(ip) : null,
      userAgent,
      browser: parsedAgent.browser,
      operatingSystem: parsedAgent.operatingSystem,
      deviceType: parsedAgent.deviceType,
      expiresAt: new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000)
    };
    if (body.active === true && body.stop !== true) set.lastActiveAt = now;
    if (existing?.endedAt) {
      await ActivitySession.updateOne({ _id: existing._id, endedAt: existing.endedAt }, { $set: {
        ...set, startedAt: now, activeSeconds: 0, lastActiveAt: body.active === true && body.stop !== true ? now : null
      } });
    } else if (existing) {
      if (body.active === true && body.stop !== true && deltaSeconds > 0) {
        const update = await ActivitySession.updateOne(
          { _id: existing._id, endedAt: null, lastSeenAt: existing.lastSeenAt },
          { $set: set, $inc: { activeSeconds: deltaSeconds } }
        );
        // Only one concurrent heartbeat may credit the same time interval.
        if (!update.matchedCount) {
          await ActivitySession.updateOne({ _id: existing._id, endedAt: null }, { $set: set });
        }
      } else {
        await ActivitySession.updateOne({ _id: existing._id, endedAt: null }, { $set: set });
      }
    } else {
      try {
        await ActivitySession.create({
          sessionKey, ...set, startedAt: now, activeSeconds: 0,
          lastActiveAt: body.active === true && body.stop !== true ? now : null
        });
      } catch (error) {
        // Strict Mode or a second tab can win the unique sessionKey race.
        if (error?.code !== 11000) throw error;
        await ActivitySession.updateOne({ sessionKey, endedAt: null }, { $set: set });
      }
    }
    if (body.stop === true) return c.json({ tracked: true, stopped: true });
    return c.json({ tracked: true, ownerType: principal.ownerType });
  } catch (error) {
    if (error?.code === 'ACCOUNT_SUSPENDED') {
      return c.json({ error: 'This account is suspended.', code: 'ACCOUNT_SUSPENDED', suspendedUntil: error.suspendedUntil || null }, 403);
    }
    return apiError(c, error, 'Activity could not be recorded.');
  }
});

app.post('/api/auth/logout', async (c) => {
  const originFailure = requireSameOrigin(c);
  if (originFailure) return originFailure;
  try {
    await connectDatabase();
    await revokeCurrentSession(c);
    return c.json({ signedOut: true });
  } catch (error) {
    return apiError(c, error, 'Sign-out is temporarily unavailable.');
  }
});

app.get('/api/access/status', async (c) => {
  try {
    await connectDatabase();
    const principal = await resolvePlaybackPrincipal(c);
    return c.json({ access: await readAccessStatus(principal) });
  } catch (error) {
    return apiError(c, error, 'Could not verify watch access.');
  }
});

app.post('/api/playback/start', async (c) => {
  const originFailure = requireSameOrigin(c);
  if (originFailure) return originFailure;
  const body = await c.req.json().catch(() => ({}));
  const mediaType = String(body.mediaType || '').toLowerCase();
  const mediaId = String(body.mediaId || '').trim();
  const media = { mediaType, mediaId };
  let validateCatalogRecord;

  // Validate request structure before opening a database connection.
  if (mediaType === 'movie') {
    if (!/^tt\d{5,12}$/i.test(mediaId)) return c.json({ error: 'Invalid movie ID.' }, 400);
    validateCatalogRecord = async () => Boolean(await Movie.exists({ imdbId: mediaId.toLowerCase(), adult: { $ne: true } }));
  } else if (mediaType === 'tv') {
    const tmdbId = Number(mediaId);
    const season = Number(body.season);
    const episode = Number(body.episode);
    if (!/^\d{1,12}$/.test(mediaId) || !Number.isSafeInteger(tmdbId) || tmdbId < 1 ||
        !Number.isSafeInteger(season) || season < 0 || !Number.isSafeInteger(episode) || episode < 1) {
      return c.json({ error: 'Invalid TV episode route.' }, 400);
    }
    media.season = season;
    media.episode = episode;
    validateCatalogRecord = async () => {
      const series = await TvSeries.findOne({ tmdbId, adult: { $ne: true } }).select('seasons').lean();
      const targetSeason = series?.seasons?.find((item) => Number(item.seasonNumber) === season);
      return Boolean(targetSeason?.episodes?.some((item) => Number(item.episodeNumber) === episode));
    };
  } else if (mediaType === 'anime') {
    const malId = Number(mediaId);
    const episode = Number(body.episode);
    const audio = String(body.audio || 'sub').toLowerCase();
    if (!/^\d{1,12}$/.test(mediaId) || !Number.isSafeInteger(malId) || malId < 1 ||
        !Number.isSafeInteger(episode) || episode < 1 || !['sub', 'dub'].includes(audio)) {
      return c.json({ error: 'Invalid Anime episode route.' }, 400);
    }
    media.episode = episode;
    media.audio = audio;
    validateCatalogRecord = async () => {
      const anime = await AnimeSeries.findOne({ malId, type: { $in: ['TV', 'ONA'] } }).select('episodes episodeGuide').lean();
      return Boolean(anime && !(Number(anime.episodes) > 0 && episode > Number(anime.episodes)));
    };
  } else if (mediaType === 'cartoon_movie') {
    const tmdbId = Number(mediaId);
    if (!/^[0-9]{1,12}$/.test(mediaId) || !Number.isSafeInteger(tmdbId) || tmdbId < 1) {
      return c.json({ error: 'Invalid cartoon movie ID.' }, 400);
    }
    validateCatalogRecord = async () => Boolean(await CartoonMovie.exists(approvedCartoonMovieFilter({ tmdbId })));
    media.mediaId = String(tmdbId);
  } else if (mediaType === 'cartoon_tv') {
    const tmdbId = Number(mediaId);
    const season = Number(body.season);
    const episode = Number(body.episode);
    if (!/^[0-9]{1,12}$/.test(mediaId) || !Number.isSafeInteger(tmdbId) || tmdbId < 1 ||
        !Number.isSafeInteger(season) || season < 0 || !Number.isSafeInteger(episode) || episode < 1) {
      return c.json({ error: 'Invalid cartoon TV episode route.' }, 400);
    }
    media.mediaId = String(tmdbId);
    media.season = season;
    media.episode = episode;
    validateCatalogRecord = async () => Boolean(
      await CartoonSeries.exists(approvedCartoonSeriesFilter({ tmdbId })) &&
      await CartoonEpisode.exists({ seriesTmdbId: tmdbId, seasonNumber: season, episodeNumber: episode, kidsApproved: true })
    );
  } else {
    return c.json({ error: 'Unsupported playback type.' }, 400);
  }

  try {
    await connectDatabase();
    const principal = await resolvePlaybackPrincipal(c);
    const kidsModeOn = kidsModeEnabled(principal);
    if (kidsModeOn && !['cartoon_movie', 'cartoon_tv'].includes(mediaType)) {
      return c.json({ error: 'Kids Mode allows playback only from the approved Cartoons catalog.', code: 'KIDS_MODE_PLAYBACK_BLOCKED' }, 403);
    }
    if (!await validateCatalogRecord()) {
      const label = mediaType === 'cartoon_movie' ? 'Cartoon movie'
        : mediaType === 'cartoon_tv' ? 'Cartoon episode'
          : mediaType === 'movie' ? 'Movie' : mediaType === 'tv' ? 'TV episode' : 'Anime episode';
      return c.json({ error: label + ' is not available in the Situla catalog.' }, 404);
    }

    const principalKey = String(principal.ownerId);
    if (!await enforceRateLimit('playback-start:' + principal.ownerType + ':' + principalKey, 20, 60)) {
      return c.json({ error: 'Too many playback starts. Please wait before opening another title.', code: 'PLAYBACK_RATE_LIMITED' }, 429);
    }
    const result = await startPlaybackSession(principal, media);
    return c.json(result, 201);
  } catch (error) {
    return apiError(c, error, 'Playback access could not be started.');
  }
});

app.post('/api/playback/heartbeat', async (c) => {
  const originFailure = requireSameOrigin(c);
  if (originFailure) return originFailure;
  try {
    const body = await c.req.json().catch(() => ({}));
    if (!/^[a-f0-9]{24}$/i.test(String(body.sessionId || '')) || typeof body.playing !== 'boolean') {
      return c.json({ error: 'Invalid playback heartbeat.' }, 400);
    }
    await connectDatabase();
    const principal = await resolvePlaybackPrincipal(c);
    const result = await heartbeatPlaybackSession(principal, body.sessionId, body.playing);
    if (result.startedPlaying) {
      const trendModel = ({
        movie: Movie, tv: TvSeries, anime: AnimeSeries,
        cartoon_movie: CartoonMovie, cartoon_tv: CartoonSeries
      })[result.mediaType];
      const trendFilter = result.mediaType === 'movie'
        ? { imdbId: String(result.mediaId).toLowerCase() }
        : result.mediaType === 'anime'
          ? { malId: Number(result.mediaId) }
          : { tmdbId: Number(result.mediaId) };
      try {
        await recordCatalogPlaybackStart(trendModel, trendFilter);
      } catch (trendError) {
        // Playback remains available even if the optional trend counter is degraded.
        console.warn('Catalog trend signal update failed:', trendError.message);
      }
    }
    const { startedPlaying, mediaType: trendMediaType, mediaId: trendMediaId, ...response } = result;
    return c.json(response);
  } catch (error) {
    return apiError(c, error, 'Playback heartbeat failed.');
  }
});

app.post('/api/playback/stop', async (c) => {
  const originFailure = requireSameOrigin(c);
  if (originFailure) return originFailure;
  try {
    const body = await c.req.json().catch(() => ({}));
    if (!/^[a-f0-9]{24}$/i.test(String(body.sessionId || ''))) return c.json({ error: 'Invalid playback session.' }, 400);
    await connectDatabase();
    const principal = await resolvePlaybackPrincipal(c);
    return c.json(await stopPlaybackSession(principal, body.sessionId));
  } catch (error) {
    return apiError(c, error, 'Playback session could not be stopped.');
  }
});


const MOVIE_CATEGORIES = [
  { key: 'action', name: 'Action' },
  { key: 'adventure', name: 'Adventure' },
  { key: 'science-fiction', name: 'Science Fiction' },
  { key: 'fantasy', name: 'Fantasy' },
  { key: 'mystery', name: 'Mystery' },
  { key: 'horror', name: 'Horror' }
];

const HOME_DISCOVERY_LIMIT = 60;
const HOME_MOVIE_DISCOVERY_SORT = {
  trendScore: -1,
  voteVelocity7d: -1,
  popularity: -1,
  voteCount: -1,
  releaseDate: -1,
  _id: 1
};

const CARTOON_BADGE_CACHE_TTL_MS = 5 * 60 * 1000;
let cartoonBadgeCache = { expiresAt: 0, value: null, pending: null };

async function getCartoonPublicBadgeIndex() {
  if (cartoonBadgeCache.value && cartoonBadgeCache.expiresAt > Date.now()) {
    return cartoonBadgeCache.value;
  }
  if (cartoonBadgeCache.pending) return cartoonBadgeCache.pending;

  const pending = (async () => {
    const [movieMetrics, seriesMetrics] = await Promise.all([
      CartoonMovie.find(approvedCartoonMovieFilter())
        .select('tmdbId releaseYear releaseDate voteAverage voteCount popularity').lean(),
      CartoonSeries.find(approvedCartoonSeriesFilter())
        .select('tmdbId releaseYear firstAirDate voteAverage voteCount popularity').lean()
    ]);
    const toIndex = (records) => new Map(deriveCartoonBadges(records).map((item) => [
      Number(item.tmdbId),
      { featured: item.featured === true, hot: item.hot === true, popular: item.popular === true }
    ]));
    const value = {
      movies: toIndex(movieMetrics),
      series: toIndex(seriesMetrics),
      movieDates: movieMetrics.map(({ releaseYear, releaseDate }) => ({ releaseYear, releaseDate })),
      seriesDates: seriesMetrics.map(({ releaseYear, firstAirDate }) => ({ releaseYear, firstAirDate }))
    };
    cartoonBadgeCache = {
      expiresAt: Date.now() + CARTOON_BADGE_CACHE_TTL_MS,
      value,
      pending: null
    };
    return value;
  })();

  cartoonBadgeCache.pending = pending;
  try {
    return await pending;
  } catch (error) {
    if (cartoonBadgeCache.pending === pending) cartoonBadgeCache.pending = null;
    throw error;
  }
}

function applyCartoonPublicBadges(records, index) {
  return records.map((item) => ({
    ...item,
    ...(index.get(Number(item.tmdbId)) || {
      featured: Boolean(item.featured),
      hot: Boolean(item.hot),
      popular: Boolean(item.popular)
    })
  }));
}

function compareCartoonPublicOrder(a, b) {
  return Number(Boolean(b.featured)) - Number(Boolean(a.featured)) ||
    Number(Boolean(b.hot)) - Number(Boolean(a.hot)) ||
    Number(Boolean(b.popular)) - Number(Boolean(a.popular)) ||
    (Number(b.popularity) || 0) - (Number(a.popularity) || 0) ||
    (Number(b.voteAverage) || 0) - (Number(a.voteAverage) || 0) ||
    (Number(b.voteCount) || 0) - (Number(a.voteCount) || 0) ||
    String(a.title || '').localeCompare(String(b.title || ''));
}

function cartoonCatalogBadge(item) {
  if (item.featured) return { label: 'Featured', kind: 'featured' };
  if (item.hot) return { label: 'Hot', kind: 'hot' };
  if (item.popular) return { label: 'Popular', kind: 'popular' };
  return { label: 'Featured', kind: 'featured' };
}

function cartoonMovieDto(item) {
  return {
    id: String(item._id),
    mediaType: 'cartoon_movie',
    tmdbId: Number(item.tmdbId),
    tmdbUrl: 'https://www.themoviedb.org/movie/' + Number(item.tmdbId),
    title: item.title,
    originalTitle: item.originalTitle || '',
    aliases: Array.isArray(item.aliases) ? item.aliases : [],
    overview: item.overview || '',
    posterUrl: item.posterUrl || null,
    backdropUrl: item.backdropUrl || null,
    releaseDate: item.releaseDate || null,
    releaseYear: item.releaseYear || null,
    runtime: Number(item.runtime) || null,
    genres: Array.isArray(item.genres) ? item.genres : [],
    keywords: Array.isArray(item.keywords) ? item.keywords : [],
    originalLanguage: item.originalLanguage || '',
    audioLanguages: Array.isArray(item.audioLanguages) ? item.audioLanguages : [],
    dubLanguages: Array.isArray(item.dubLanguages) ? item.dubLanguages : [],
    country: Array.isArray(item.country) ? item.country : [],
    certification: item.certification || '',
    minimumAge: Number.isFinite(Number(item.minimumAge)) ? Number(item.minimumAge) : null,
    contentWarnings: Array.isArray(item.contentWarnings) ? item.contentWarnings : [],
    kidsApproved: item.kidsApproved === true,
    voteAverage: Number(item.voteAverage) || 0,
    voteCount: Number(item.voteCount) || 0,
    popularity: Number(item.popularity) || 0,
    featured: Boolean(item.featured),
    hot: Boolean(item.hot),
    popular: Boolean(item.popular),
    catalogBadge: cartoonCatalogBadge(item),
    playbackStatus: item.playbackStatus || 'unverified'
  };
}

function cartoonSeriesDto(item, includeSeasons = false) {
  return {
    id: String(item._id),
    mediaType: 'cartoon_tv',
    tmdbId: Number(item.tmdbId),
    tmdbUrl: 'https://www.themoviedb.org/tv/' + Number(item.tmdbId),
    title: item.title,
    originalTitle: item.originalTitle || '',
    aliases: Array.isArray(item.aliases) ? item.aliases : [],
    overview: item.overview || '',
    posterUrl: item.posterUrl || null,
    backdropUrl: item.backdropUrl || null,
    firstAirDate: item.firstAirDate || null,
    lastAirDate: item.lastAirDate || null,
    releaseYear: item.releaseYear || null,
    genres: Array.isArray(item.genres) ? item.genres : [],
    keywords: Array.isArray(item.keywords) ? item.keywords : [],
    originalLanguage: item.originalLanguage || '',
    audioLanguages: Array.isArray(item.audioLanguages) ? item.audioLanguages : [],
    dubLanguages: Array.isArray(item.dubLanguages) ? item.dubLanguages : [],
    country: Array.isArray(item.country) ? item.country : [],
    networks: Array.isArray(item.networks) ? item.networks : [],
    certification: item.certification || '',
    minimumAge: Number.isFinite(Number(item.minimumAge)) ? Number(item.minimumAge) : null,
    contentWarnings: Array.isArray(item.contentWarnings) ? item.contentWarnings : [],
    kidsApproved: item.kidsApproved === true,
    voteAverage: Number(item.voteAverage) || 0,
    voteCount: Number(item.voteCount) || 0,
    popularity: Number(item.popularity) || 0,
    status: item.status || '',
    numberOfSeasons: Number(item.numberOfSeasons) || 0,
    numberOfEpisodes: Number(item.numberOfEpisodes) || 0,
    seasons: includeSeasons && Array.isArray(item.seasons) ? item.seasons : undefined,
    featured: Boolean(item.featured),
    hot: Boolean(item.hot),
    popular: Boolean(item.popular),
    catalogBadge: cartoonCatalogBadge(item),
    playbackStatus: item.playbackStatus || 'unverified'
  };
}

function cartoonEpisodeDto(item) {
  return {
    tmdbEpisodeId: Number(item.tmdbEpisodeId) || null,
    seasonNumber: Number(item.seasonNumber),
    episodeNumber: Number(item.episodeNumber),
    name: item.name,
    overview: item.overview || '',
    airDate: item.airDate || null,
    runtime: Number(item.runtime) || null,
    stillUrl: item.stillUrl || null,
    voteAverage: Number(item.voteAverage) || 0
  };
}

app.get('/api/cartoons/home', async (c) => {
  try {
    await connectDatabase();
    const movieFilter = approvedCartoonMovieFilter();
    const seriesFilter = approvedCartoonSeriesFilter();
    const [movieRows, seriesRows, movieTotal, seriesTotal, badgeIndex] = await Promise.all([
      CartoonMovie.find(movieFilter).lean(),
      CartoonSeries.find(seriesFilter).lean(),
      CartoonMovie.countDocuments(movieFilter),
      CartoonSeries.countDocuments(seriesFilter),
      getCartoonPublicBadgeIndex()
    ]);
    const shuffleSeed = String(c.req.query('seed') || randomUUID());
    const movies = shuffleCartoonCatalog(
      applyCartoonPublicBadges(movieRows, badgeIndex.movies).map(cartoonMovieDto),
      shuffleSeed + ':movies'
    ).slice(0, 60);
    const series = shuffleCartoonCatalog(
      applyCartoonPublicBadges(seriesRows, badgeIndex.series).map((item) => cartoonSeriesDto(item)),
      shuffleSeed + ':series'
    ).slice(0, 60);
    return c.json({
      featuredMovie: movies.find((item) => item.featured) || movies[0] || null,
      featuredSeries: series.find((item) => item.featured) || series[0] || null,
      movies,
      series,
      totals: { movies: movieTotal, series: seriesTotal },
      shuffleSeed
    });
  } catch (error) {
    return apiError(c, error, 'Cartoon home is temporarily unavailable.');
  }
});

app.get('/api/cartoons/catalog', async (c) => {
  try {
    await connectDatabase();
    const { page, limit } = pageOptions(c, 48, 48);
    const query = safeText(c.req.query('q'));
    const genre = safeText(c.req.query('genre'));
    const sortKey = String(c.req.query('sort') || 'random');
    const numericId = /^[0-9]{1,12}$/.test(query) ? Number(query) : null;
    const movieFilter = approvedCartoonMovieFilter();
    const seriesFilter = approvedCartoonSeriesFilter();

    for (const filter of [movieFilter, seriesFilter]) {
      if (genre) filter.genres = genre;
      if (numericId) filter.tmdbId = numericId;
      else if (query) filter.$text = { $search: query };
    }

    const [movieRows, seriesRows, movieGenres, seriesGenres, badgeIndex] = await Promise.all([
      CartoonMovie.find(movieFilter).lean(),
      CartoonSeries.find(seriesFilter).lean(),
      CartoonMovie.distinct('genres', approvedCartoonMovieFilter()),
      CartoonSeries.distinct('genres', approvedCartoonSeriesFilter()),
      getCartoonPublicBadgeIndex()
    ]);

    let items = [
      ...applyCartoonPublicBadges(movieRows, badgeIndex.movies).map(cartoonMovieDto),
      ...applyCartoonPublicBadges(seriesRows, badgeIndex.series).map((item) => cartoonSeriesDto(item))
    ];
    let shuffleSeed = null;

    if (sortKey === 'random') {
      shuffleSeed = String(c.req.query('seed') || randomUUID());
      items = shuffleCartoonCatalog(items, shuffleSeed);
    } else if (sortKey === 'newest') {
      items.sort((a, b) => String(b.releaseDate || b.firstAirDate || '').localeCompare(String(a.releaseDate || a.firstAirDate || '')));
    } else if (sortKey === 'rating') {
      items.sort((a, b) => (Number(b.voteAverage) || 0) - (Number(a.voteAverage) || 0) ||
        (Number(b.voteCount) || 0) - (Number(a.voteCount) || 0));
    } else if (sortKey === 'az') {
      items.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    } else {
      items.sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) ||
        Number(Boolean(b.hot)) - Number(Boolean(a.hot)) ||
        Number(Boolean(b.popular)) - Number(Boolean(a.popular)) ||
        (Number(b.popularity) || 0) - (Number(a.popularity) || 0) ||
        (Number(b.voteAverage) || 0) - (Number(a.voteAverage) || 0));
    }

    const total = items.length;
    return c.json({
      items: items.slice((page - 1) * limit, page * limit),
      genres: [...new Set([...movieGenres, ...seriesGenres].filter(Boolean))].sort(),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      shuffleSeed
    });
  } catch (error) {
    return apiError(c, error, 'Cartoon catalog is temporarily unavailable.');
  }
});

app.get('/api/cartoons/movies', async (c) => {
  try {
    await connectDatabase();
    const { page, limit } = pageOptions(c, 24, 48);
    const query = safeText(c.req.query('q'));
    const genre = safeText(c.req.query('genre'));
    const sortKey = String(c.req.query('sort') || 'popular');
    const filter = approvedCartoonMovieFilter();
    if (genre) filter.genres = genre;
    if (query && /^[0-9]{1,12}$/.test(query)) filter.tmdbId = Number(query);
    else if (query) filter.$text = { $search: query };
    const [rows, genres, badgeIndex] = await Promise.all([
      CartoonMovie.find(filter).lean(),
      CartoonMovie.distinct('genres', approvedCartoonMovieFilter()),
      getCartoonPublicBadgeIndex()
    ]);
    let allItems = applyCartoonPublicBadges(rows, badgeIndex.movies).map(cartoonMovieDto);
    let shuffleSeed = null;
    if (sortKey === 'random') {
      shuffleSeed = String(c.req.query('seed') || randomUUID());
      allItems = shuffleCartoonCatalog(allItems, shuffleSeed);
    } else if (sortKey === 'newest') {
      allItems.sort((a, b) => String(b.releaseDate || '').localeCompare(String(a.releaseDate || '')) ||
        (Number(b.popularity) || 0) - (Number(a.popularity) || 0));
    } else if (sortKey === 'rating') {
      allItems.sort((a, b) => (Number(b.voteAverage) || 0) - (Number(a.voteAverage) || 0) ||
        (Number(b.voteCount) || 0) - (Number(a.voteCount) || 0));
    } else if (sortKey === 'az') {
      allItems.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    } else {
      allItems.sort(compareCartoonPublicOrder);
    }
    const total = allItems.length;
    return c.json({
      items: allItems.slice((page - 1) * limit, page * limit),
      genres: [...new Set(genres.filter(Boolean))].sort(),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      shuffleSeed
    });
  } catch (error) {
    return apiError(c, error, 'Cartoon movie catalog is temporarily unavailable.');
  }
});

app.get('/api/cartoons/movies/:tmdbId', async (c) => {
  const tmdbId = Number(c.req.param('tmdbId'));
  if (!Number.isSafeInteger(tmdbId) || tmdbId < 1) return c.json({ error: 'Invalid cartoon movie ID.' }, 400);
  try {
    await connectDatabase();
    const item = await CartoonMovie.findOne(approvedCartoonMovieFilter({ tmdbId })).lean();
    if (!item) return c.json({ error: 'Approved cartoon movie not found.' }, 404);
    return c.json({ item: cartoonMovieDto(item) });
  } catch (error) {
    return apiError(c, error, 'Cartoon movie details are temporarily unavailable.');
  }
});

app.get('/api/cartoons/series', async (c) => {
  try {
    await connectDatabase();
    const { page, limit } = pageOptions(c, 24, 48);
    const query = safeText(c.req.query('q'));
    const genre = safeText(c.req.query('genre'));
    const sortKey = String(c.req.query('sort') || 'popular');
    const filter = approvedCartoonSeriesFilter();
    if (genre) filter.genres = genre;
    if (query && /^[0-9]{1,12}$/.test(query)) filter.tmdbId = Number(query);
    else if (query) filter.$text = { $search: query };
    const [rows, genres, badgeIndex] = await Promise.all([
      CartoonSeries.find(filter).lean(),
      CartoonSeries.distinct('genres', approvedCartoonSeriesFilter()),
      getCartoonPublicBadgeIndex()
    ]);
    let allItems = applyCartoonPublicBadges(rows, badgeIndex.series).map((item) => cartoonSeriesDto(item));
    let shuffleSeed = null;
    if (sortKey === 'random') {
      shuffleSeed = String(c.req.query('seed') || randomUUID());
      allItems = shuffleCartoonCatalog(allItems, shuffleSeed);
    } else if (sortKey === 'newest') {
      allItems.sort((a, b) => String(b.firstAirDate || '').localeCompare(String(a.firstAirDate || '')) ||
        (Number(b.popularity) || 0) - (Number(a.popularity) || 0));
    } else if (sortKey === 'rating') {
      allItems.sort((a, b) => (Number(b.voteAverage) || 0) - (Number(a.voteAverage) || 0) ||
        (Number(b.voteCount) || 0) - (Number(a.voteCount) || 0));
    } else if (sortKey === 'az') {
      allItems.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    } else {
      allItems.sort(compareCartoonPublicOrder);
    }
    const total = allItems.length;
    return c.json({
      items: allItems.slice((page - 1) * limit, page * limit),
      genres: [...new Set(genres.filter(Boolean))].sort(),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      shuffleSeed
    });
  } catch (error) {
    return apiError(c, error, 'Cartoon TV catalog is temporarily unavailable.');
  }
});

app.get('/api/cartoons/series/:tmdbId', async (c) => {
  const tmdbId = Number(c.req.param('tmdbId'));
  if (!Number.isSafeInteger(tmdbId) || tmdbId < 1) return c.json({ error: 'Invalid cartoon series ID.' }, 400);
  try {
    await connectDatabase();
    const item = await CartoonSeries.findOne(approvedCartoonSeriesFilter({ tmdbId })).lean();
    if (!item) return c.json({ error: 'Approved cartoon series not found.' }, 404);
    return c.json({ item: cartoonSeriesDto(item, true) });
  } catch (error) {
    return apiError(c, error, 'Cartoon series details are temporarily unavailable.');
  }
});

app.get('/api/cartoons/series/:tmdbId/seasons/:seasonNumber', async (c) => {
  const tmdbId = Number(c.req.param('tmdbId'));
  const seasonNumber = Number(c.req.param('seasonNumber'));
  if (!Number.isSafeInteger(tmdbId) || tmdbId < 1 || !Number.isSafeInteger(seasonNumber) || seasonNumber < 0) {
    return c.json({ error: 'Invalid cartoon season route.' }, 400);
  }
  try {
    await connectDatabase();
    const [series, items] = await Promise.all([
      CartoonSeries.findOne(approvedCartoonSeriesFilter({ tmdbId })).select('-seasons').lean(),
      CartoonEpisode.find({
        seriesTmdbId: tmdbId, seasonNumber, kidsApproved: true
      }).select('tmdbEpisodeId seasonNumber episodeNumber name overview airDate runtime stillUrl voteAverage')
        .sort({ episodeNumber: 1 }).lean()
    ]);
    if (!series) return c.json({ error: 'Approved cartoon series not found.' }, 404);
    return c.json({
      item: cartoonSeriesDto(series),
      series: { tmdbId, title: series.title },
      seasonNumber,
      items: items.map(cartoonEpisodeDto)
    });
  } catch (error) {
    return apiError(c, error, 'Cartoon episodes are temporarily unavailable.');
  }
});

app.get('/api/cartoons/search/filters', async (c) => {
  try {
    await connectDatabase();
    const movieFilter = approvedCartoonMovieFilter();
    const seriesFilter = approvedCartoonSeriesFilter();
    const [movieYears, movieDates, movieGenres, seriesYears, seriesDates, seriesGenres] = await Promise.all([
      CartoonMovie.distinct('releaseYear', movieFilter),
      CartoonMovie.distinct('releaseDate', movieFilter),
      CartoonMovie.distinct('genres', movieFilter),
      CartoonSeries.distinct('releaseYear', seriesFilter),
      CartoonSeries.distinct('firstAirDate', seriesFilter),
      CartoonSeries.distinct('genres', seriesFilter)
    ]);
    const genres = [...new Map([...movieGenres, ...seriesGenres]
      .filter((value) => typeof value === 'string' && value.trim())
      .map((value) => [value.trim().toLocaleLowerCase(), value.trim()])).values()]
      .sort((left, right) => left.localeCompare(right));
    return c.json({ ...buildSearchYearOptions([movieYears, movieDates, seriesYears, seriesDates], {
      minimumYear: 2000,
      maximumYear: new Date().getFullYear()
    }), genres });
  } catch (error) {
    return apiError(c, error, 'Cartoon search filters are temporarily unavailable.');
  }
});

app.get('/api/cartoons/search', async (c) => {
  const query = safeText(c.req.query('q'));
  const yearText = String(c.req.query('year') || '').trim();
  const year = yearText ? Number(yearText) : null;
  const genre = safeText(c.req.query('genre')).trim();
  if (genre.length > 48) return c.json({ error: 'Choose a valid Cartoon genre.', items: [] }, 400);
  const genrePattern = genre ? new RegExp('^' + escapeSearchRegex(genre) + '$', 'i') : null;
  if (yearText && (!/^\d{4}$/.test(yearText) || !Number.isInteger(year) || year < 2000 || year > 2099)) {
    return c.json({ error: 'Choose a valid Cartoon release year.', items: [] }, 400);
  }
  if (query.length === 1) return c.json({ items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 }, hasMore: false });

  try {
    await connectDatabase();
    const { page, limit } = pageOptions(c, 20, 48);
    const offset = (page - 1) * limit;
    const numericId = /^[0-9]{1,12}$/.test(query) ? Number(query) : null;
    const movieFilter = approvedCartoonMovieFilter();
    const seriesFilter = approvedCartoonSeriesFilter();
    if (year !== null) {
      movieFilter.$and.push({ $or: [{ releaseYear: year }, { releaseDate: { $regex: '^' + year } }] });
      seriesFilter.$and.push({ $or: [{ releaseYear: year }, { firstAirDate: { $regex: '^' + year } }] });
    }
    if (genrePattern) {
      movieFilter.$and.push({ genres: genrePattern });
      seriesFilter.$and.push({ genres: genrePattern });
    }

    const findMatches = (Model, filter, dateSort) => {
      if (numericId !== null) {
        return Model.find({ ...filter, tmdbId: numericId }).sort(dateSort).lean();
      }
      if (!query) {
        return Model.find(filter).sort(dateSort).lean();
      }
      return Model.find({
        ...filter,
        $or: buildCartoonSearchAlternatives(query, ['title', 'originalTitle', 'aliases'])
      }).sort(dateSort).lean();
    };

    const [movieRows, seriesRows] = await Promise.all([
      findMatches(CartoonMovie, movieFilter, { releaseDate: -1, releaseYear: -1, popularity: -1, voteAverage: -1 }),
      findMatches(CartoonSeries, seriesFilter, { firstAirDate: -1, releaseYear: -1, popularity: -1, voteAverage: -1 })
    ]);

    // These values enrich the UI but are not required to return valid search matches.
    const [badgeIndexResult] = await Promise.allSettled([getCartoonPublicBadgeIndex()]);
    const badgeIndex = badgeIndexResult.status === 'fulfilled'
      ? badgeIndexResult.value
      : { movies: new Map(), series: new Map(), movieDates: movieRows, seriesDates: seriesRows };

    const dateRange = cartoonDatabaseDateRange(
      badgeIndex.movieDates || movieRows,
      badgeIndex.seriesDates || seriesRows
    );
    const combined = [
      ...applyCartoonPublicBadges(movieRows, badgeIndex.movies).map((item) => ({
        ...cartoonMovieDto(item),
        searchDate: item.releaseDate || (item.releaseYear ? String(item.releaseYear) : '')
      })),
      ...applyCartoonPublicBadges(seriesRows, badgeIndex.series).map((item) => ({
        ...cartoonSeriesDto(item),
        searchDate: item.firstAirDate || (item.releaseYear ? String(item.releaseYear) : '')
      }))
    ];

    if (query) {
      const ranked = rankSearchResults(combined, query);
      combined.splice(0, combined.length, ...ranked);
    } else {
      combined.sort((a, b) =>
        String(b.searchDate || '').localeCompare(String(a.searchDate || '')) ||
        (Number(b.popularity) || 0) - (Number(a.popularity) || 0) ||
        (Number(b.voteAverage) || 0) - (Number(a.voteAverage) || 0) ||
        String(a.title || '').localeCompare(String(b.title || ''))
      );
    }

    const total = combined.length;
    const items = combined.slice(offset, offset + limit).map(({ searchDate, ...item }) => item);
    const totalPages = Math.ceil(total / limit);
    return c.json({
      success: true,
      data: items,
      items,
      dateRange,
      years: dateRange.years,
      pagination: { page, limit, total, totalPages },
      hasMore: page < totalPages
    });
  } catch (error) {
    console.error('Cartoon catalogue search failed:', error?.message || 'Unknown error');
    return apiError(c, error, 'Cartoon search is temporarily unavailable.');
  }
});

app.get('/api/movies/discover', async (c) => {
  try {
    await connectDatabase();
    const baseFilter = { imdbId: IMDB_ID, adult: { $ne: true } };
    const publicFilter = { ...baseFilter };
    const excludedIds = [...new Set(String(c.req.query('exclude') || '')
      .split(',').map((value) => value.trim().toLowerCase()).filter((value) => IMDB_ID.test(value)))].slice(0, 120);
    if (excludedIds.length) publicFilter.imdbId = { $nin: excludedIds, $regex: IMDB_ID };

    const premiumAccess = await getPremiumCatalogAccess(c);
    if (premiumAccess) {
      const dateSort = buildNewestFirstSort('releaseDate', { popularity: -1 });
      const facets = {
        featuredLatest: [{ $limit: 1 }],
        itemsLatest: [{ $limit: HOME_DISCOVERY_LIMIT }]
      };
      for (const category of MOVIE_CATEGORIES) {
        facets[category.key + 'Latest'] = [
          { $match: { genres: category.name } },
          { $limit: PREMIUM_FEED_LIMIT }
        ];
      }
      let [result, total] = await Promise.all([
        Movie.aggregate([{ $match: baseFilter }, { $sort: dateSort }, { $facet: facets }]).then((rows) => rows[0] || {}),
        Movie.countDocuments(baseFilter)
      ]);
      if (!result.itemsLatest?.length && total > 0) {
        const fallbackItems = await Movie.find(baseFilter).sort(dateSort).limit(HOME_DISCOVERY_LIMIT).lean();
        result = {
          ...result,
          itemsLatest: fallbackItems,
          featuredLatest: result.featuredLatest?.length ? result.featuredLatest : fallbackItems.slice(0, 1)
        };
      }
      const categories = MOVIE_CATEGORIES.map((category) => ({
        key: category.key,
        name: category.name === 'Science Fiction' ? 'Sci-Fi' : category.name,
        genre: category.name,
        items: (result?.[category.key + 'Latest'] || []).map(movieDto)
      })).filter((category) => category.items.length > 0);
      const featured = result?.featuredLatest?.[0] || null;
      return c.json({
        featured: featured ? movieDto(featured) : null,
        items: (result?.itemsLatest || []).map(movieDto),
        categories,
        personalizedFeed: { plan: 'premium', sort: 'newest_first' },
        pagination: { page: 1, limit: HOME_DISCOVERY_LIMIT, total, totalPages: Math.ceil(total / HOME_DISCOVERY_LIMIT) }
      });
    }

    const facets = {
      featured: [{ $limit: 1 }],
      items: [{ $limit: HOME_DISCOVERY_LIMIT }]
    };
    for (const category of MOVIE_CATEGORIES) {
      facets[category.key] = [
        { $match: { genres: category.name } },
        { $limit: PREMIUM_FEED_LIMIT }
      ];
    }
    let [result, total] = await Promise.all([
      Movie.aggregate([
        { $match: publicFilter },
        { $sort: HOME_MOVIE_DISCOVERY_SORT },
        { $facet: facets }
      ]).then((rows) => rows[0] || {}),
      Movie.countDocuments(publicFilter)
    ]);
    // A browser may have marked every record as recently shown (for example,
    // after a small local catalog was exhausted). Restart at the full catalog
    // instead of returning an empty page with a positive total.
    if (excludedIds.length && (!result.items?.length || total === 0)) {
      [result, total] = await Promise.all([
        Movie.aggregate([
          { $match: baseFilter },
          { $sort: HOME_MOVIE_DISCOVERY_SORT },
          { $facet: facets }
        ]).then((rows) => rows[0] || {}),
        Movie.countDocuments(baseFilter)
      ]);
    }
    // If the aggregation facet is unexpectedly empty while records exist,
    // fall back to a direct indexed read so the catalogue does not render blank.
    if (!result.items?.length && total > 0) {
      const fallbackItems = await Movie.find(baseFilter)
        .sort(HOME_MOVIE_DISCOVERY_SORT)
        .limit(HOME_DISCOVERY_LIMIT)
        .lean();
      if (fallbackItems.length) {
        result = {
          ...result,
          items: fallbackItems,
          featured: result.featured?.length ? result.featured : [fallbackItems[0]]
        };
      }
    }
    const categories = MOVIE_CATEGORIES.map((category) => ({
      key: category.key,
      name: category.name === 'Science Fiction' ? 'Sci-Fi' : category.name,
      genre: category.name,
      items: (result?.[category.key] || []).map(movieDto)
    })).filter((category) => category.items.length > 0);
    return c.json({
      featured: result?.featured?.[0] ? movieDto(result.featured[0]) : null,
      items: (result?.items || []).map(movieDto),
      categories,
      pagination: { page: 1, limit: HOME_DISCOVERY_LIMIT, total, totalPages: Math.ceil(total / HOME_DISCOVERY_LIMIT) }
    });
  } catch (error) {
    console.error('Movie discovery feed failed:', error.message);
    return c.json({ error: 'Movie discovery is temporarily unavailable.' }, 503);
  }
});

app.get('/api/search/filters', async (c) => {
  const selectedType = String(c.req.query('type') || 'all').toLowerCase();
  const catalogs = [
    {
      type: 'movie',
      Model: Movie,
      dateField: 'releaseDate',
      baseFilter: { imdbId: IMDB_ID, adult: { $ne: true } }
    },
    {
      type: 'tv',
      Model: TvSeries,
      dateField: 'firstAirDate',
      baseFilter: { tmdbId: { $type: 'number', $gt: 0 }, adult: { $ne: true } }
    },
    {
      type: 'anime',
      Model: AnimeSeries,
      dateField: 'airedFrom',
      baseFilter: { type: { $in: ['TV', 'ONA'] } }
    }
  ].filter((catalog) => selectedType === 'all' || catalog.type === selectedType);

  try {
    await connectDatabase();
    const [values, genreGroups] = await Promise.all([
      Promise.all(catalogs.map(async (catalog) => {
        const [releaseYears, releaseDates] = await Promise.all([
          catalog.Model.distinct('releaseYear', catalog.baseFilter),
          catalog.Model.distinct(catalog.dateField, catalog.baseFilter)
        ]);
        return [...releaseYears, ...releaseDates];
      })),
      Promise.all(catalogs.map((catalog) => catalog.Model.distinct('genres', catalog.baseFilter)))
    ]);
    const genres = [...new Map(genreGroups.flat()
      .filter((value) => typeof value === 'string' && value.trim())
      .map((value) => [value.trim().toLocaleLowerCase(), value.trim()])).values()]
      .sort((left, right) => left.localeCompare(right));
    return c.json({ ...buildSearchYearOptions(values), genres });
  } catch (error) {
    return apiError(c, error, 'Search filters are temporarily unavailable.');
  }
});

app.get('/api/search', async (c) => {
  const query = safeText(c.req.query('q'));
  const selectedType = String(c.req.query('type') || 'all').toLowerCase();
  const allowedTypes = new Set(['all', 'movie', 'tv', 'anime']);
  if (!allowedTypes.has(selectedType)) return c.json({ error: 'Choose a valid catalog filter.', items: [] }, 400);
  const sort = String(c.req.query('sort') || 'relevance').toLowerCase();
  if (!new Set(['relevance', 'newest', 'popular', 'rating']).has(sort)) {
    return c.json({ error: 'Choose a valid search sort order.', items: [] }, 400);
  }

  const yearText = String(c.req.query('year') || '').trim();
  const year = yearText ? Number(yearText) : null;
  const genre = safeText(c.req.query('genre')).trim();
  if (genre.length > 48) return c.json({ error: 'Choose a valid genre.', items: [] }, 400);
  const genrePattern = genre ? new RegExp('^' + escapeSearchRegex(genre) + '$', 'i') : null;
  if (yearText && (!/^\d{4}$/.test(yearText) || !Number.isInteger(year) ||
      year < 1870 || year > new Date().getFullYear())) {
    return c.json({ error: 'Choose a valid release year.', items: [] }, 400);
  }
  if (query && query.length < 2) return c.json({ items: [] });
  if (!query && selectedType === 'all' && year === null && !genre && sort === 'relevance') return c.json({ items: [] });

  const requestedPage = Number(c.req.query('page') || 1);
  const requestedLimit = Number(c.req.query('limit') || 20);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 20) : 1;
  const limit = Number.isSafeInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 30) : 20;
  const offset = (page - 1) * limit;
  const candidateLimit = Math.min(600, Math.max(80, offset + limit + 1));
  const numericId = /^[0-9]{1,12}$/.test(query) ? Number(query) : null;
  const normalizedId = query.toLowerCase();
  const escapedQuery = escapeSearchRegex(query);
  const titlePattern = query ? new RegExp(escapedQuery, 'i') : null;
  const fuzzyTokens = query.split(/\s+/).filter((token) => token.length >= 5 && token.length <= 24).slice(0, 3);
  const fuzzyAlternatives = fuzzyTokens.flatMap((token) =>
    Array.from({ length: token.length }, (_, index) =>
      escapeSearchRegex(token.slice(0, index)) + '.' + escapeSearchRegex(token.slice(index + 1))
    )
  );
  const fuzzyPattern = fuzzyAlternatives.length ? new RegExp('(?:' + fuzzyAlternatives.join('|') + ')', 'i') : null;

  const catalogs = [
    {
      type: 'movie',
      Model: Movie,
      dateField: 'releaseDate',
      searchFields: ['title', 'originalTitle', 'genres', 'keywords', 'directors', 'writers', 'cast.name'],
      baseFilter: { imdbId: IMDB_ID, adult: { $ne: true } },
      exactFilter: IMDB_ID.test(normalizedId) ? { imdbId: normalizedId } : null,
      popularSort: { popularity: -1, voteAverage: -1, voteCount: -1, _id: 1 },
      ratingSort: { voteAverage: -1, voteCount: -1, popularity: -1, _id: 1 },
      select: 'imdbId title originalTitle overview posterUrl backdropUrl releaseDate releaseYear runtime voteAverage voteCount popularity trendScore trendUpdatedAt voteVelocity7d genres keywords directors writers cast.name adult',
      toDto: movieDto
    },
    {
      type: 'tv',
      Model: TvSeries,
      dateField: 'firstAirDate',
      searchFields: ['title', 'originalTitle', 'genres', 'keywords', 'creators', 'network', 'country'],
      baseFilter: { tmdbId: { $type: 'number', $gt: 0 }, adult: { $ne: true } },
      exactFilter: numericId ? { tmdbId: numericId }
        : IMDB_ID.test(normalizedId) ? { externalImdbId: normalizedId } : null,
      popularSort: { popularity: -1, voteAverage: -1, voteCount: -1, _id: 1 },
      ratingSort: { voteAverage: -1, voteCount: -1, popularity: -1, _id: 1 },
      select: 'tmdbId externalImdbId title originalTitle overview posterUrl backdropUrl firstAirDate releaseYear runtime adult certification voteAverage voteCount popularity trendScore trendUpdatedAt voteVelocity7d providerRating providerPopularity genres keywords creators network country numberOfSeasons numberOfEpisodes status',
      toDto: tvSeriesDto
    },
    {
      type: 'anime',
      Model: AnimeSeries,
      dateField: 'airedFrom',
      searchFields: ['title', 'titleEnglish', 'titleJapanese', 'genres', 'themes', 'demographics', 'studios', 'producers', 'anilistTags'],
      baseFilter: { type: { $in: ['TV', 'ONA'] } },
      exactFilter: numericId ? { $or: [{ malId: numericId }, { anilistId: numericId }] } : null,
      popularSort: { anilistPopularity: -1, popularity: -1, anilistTrending: -1, score: -1, _id: 1 },
      ratingSort: { anilistScore: -1, score: -1, scoredBy: -1, popularity: -1, _id: 1 },
      select: 'malId anilistId anilistUrl anilistScore anilistPopularity anilistTrending anilistFavourites anilistTags anilistUpdatedAt title titleEnglish titleJapanese synopsis posterUrl posterFallbackUrl backdropUrl bannerUrl airedFrom releaseYear episodes duration score scoredBy rank popularity trendScore trendUpdatedAt voteVelocity7d status season type source genres themes demographics studios producers rating',
      toDto: animeSeriesDto
    }
  ].filter((catalog) => selectedType === 'all' || catalog.type === selectedType);

  try {
    await connectDatabase();
    const groups = await Promise.all(catalogs.map(async (catalog) => {
      const scope = [catalog.baseFilter];
      if (year !== null) scope.push(buildSearchYearFilter(catalog.dateField, 'releaseYear', year));
      if (genrePattern) scope.push({ genres: genrePattern });
      const dateSort = { [catalog.dateField]: -1, releaseYear: -1, _id: 1 };
      const browseSort = sort === 'popular' ? catalog.popularSort
        : sort === 'rating' ? catalog.ratingSort : dateSort;
      const projection = (builder) => builder.select(catalog.select).lean();

      if (!query) {
        const records = await projection(
          catalog.Model.find(scope.length === 1 ? scope[0] : { $and: scope })
            .sort(browseSort).limit(candidateLimit)
        );
        return {
          items: records.map((record) => ({ ...catalog.toDto(record), mediaType: catalog.type })),
          hasMoreCandidate: records.length === candidateLimit
        };
      }

      const textFilter = { $and: [...scope, { $text: { $search: query } }] };
      const textTask = projection(
        catalog.Model.find(textFilter)
          .sort({ score: { $meta: 'textScore' }, ...dateSort })
          .limit(candidateLimit)
      );

      const partialAlternatives = catalog.searchFields.map((field) => ({ [field]: titlePattern }));
      if (fuzzyPattern) {
        for (const field of catalog.searchFields) partialAlternatives.push({ [field]: fuzzyPattern });
      }
      if (catalog.exactFilter) partialAlternatives.push(catalog.exactFilter);
      const partialFilter = { $and: [...scope, { $or: partialAlternatives }] };
      const partialTask = projection(
        catalog.Model.find(partialFilter).sort(browseSort).limit(candidateLimit)
      );
      const batches = await Promise.allSettled([textTask, partialTask]);
      const successful = batches.filter((batch) => batch.status === 'fulfilled').map((batch) => batch.value);
      if (!successful.length) throw batches.find((batch) => batch.status === 'rejected')?.reason || new Error('Search query failed.');

      const recordsById = new Map();
      for (const records of successful) {
        for (const record of records) recordsById.set(String(record._id), record);
      }
      return {
        items: [...recordsById.values()].map((record) => {
          const searchTerms = catalog.searchFields.flatMap((field) => {
            const value = field.split('.').reduce((current, key) => (
              Array.isArray(current) ? current.flatMap((entry) => entry?.[key]) : current?.[key]
            ), record);
            return (Array.isArray(value) ? value : [value])
              .filter((entry) => typeof entry === 'string' && entry.trim());
          });
          return { ...catalog.toDto(record), searchTerms, mediaType: catalog.type };
        }),
        hasMoreCandidate: successful.some((batch) => batch.length === candidateLimit)
      };
    }));

    const uniqueItems = [];
    const seen = new Set();
    for (const item of groups.flatMap((group) => group.items)) {
      const identity = item.mediaType === 'movie' ? item.imdbId
        : item.mediaType === 'tv' ? item.tmdbId : item.malId;
      const key = item.mediaType + ':' + String(identity || '');
      if (!identity || seen.has(key)) continue;
      seen.add(key);
      uniqueItems.push(item);
    }

    const rankedItems = sort === 'relevance'
      ? rankSearchResults(uniqueItems, query)
      : rankSearchResults(uniqueItems, query, sort);
    const items = rankedItems.slice(offset, offset + limit);
    const hasMore = page < 20 && (
      rankedItems.length > offset + limit ||
      groups.some((group) => group.hasMoreCandidate)
    );
    return c.json({
      success: true,
      data: items,
      items,
      hasMore,
      page,
      limit,
      returned: items.length,
      minQueryLength: 2,
      sort
    });
  } catch (error) {
    console.error('Global catalog search failed:', error?.message || 'Unknown error');
    return c.json({ error: 'Search is temporarily unavailable. Please retry.', items: [], hasMore: false }, 503);
  }
});

app.get('/api/movies/suggestions', async (c) => {
  try {
    await connectDatabase();
    const query = safeText(c.req.query('q'));
    if (query.length < 2) return c.json({ items: [] });
    if (IMDB_ID.test(query)) {
      const direct = await Movie.findOne({ imdbId: query.toLowerCase() }).lean();
      return c.json({ items: direct ? [movieDto(direct)] : [] });
    }
    const tokens = [...new Set(query.toLowerCase().split(/\s+/).filter((token) => token.length >= 2))].slice(0, 6);
    const candidates = tokens.length
      ? await Movie.find({
        imdbId: IMDB_ID,
        adult: { $ne: true },
        $text: { $search: tokens.join(' ') }
      }).sort({ score: { $meta: 'textScore' }, popularity: -1, releaseDate: -1 }).limit(40).lean()
      : [];
    const normalized = query.toLowerCase();
    const ranked = candidates.map((item) => {
      const title = String(item.title || '').toLowerCase();
      const hits = tokens.reduce((count, token) => count + (title.includes(token) ? 1 : 0), 0);
      return { item, score: hits * 10 + (title.includes(normalized) ? 20 : 0) + Math.min(9, Number(item.popularity || 0) / 100) };
    }).sort((a, b) => b.score - a.score);
    return c.json({ items: ranked.slice(0, 8).map(({ item }) => movieDto(item)) });
  } catch (error) {
    console.error('Movie suggestions failed:', error.message);
    return c.json({ items: [], warning: 'Suggestions are temporarily unavailable.' });
  }
});

app.get('/api/movies', async (c) => {
  try {
    await connectDatabase();
    const { page, limit } = pageOptions(c);
    const year = Number(c.req.query('year') || 0);
    const query = safeText(c.req.query('q'));
    const genre = safeText(c.req.query('genre'));
    const filter = { imdbId: IMDB_ID, adult: { $ne: true } };
    if (year >= 1870 && year <= new Date().getFullYear()) filter.releaseYear = year;
    if (genre) filter.genres = genre;
    if (IMDB_ID.test(query)) filter.imdbId = query.toLowerCase();
    else if (query) filter.$text = { $search: query };
    const sort = query && !IMDB_ID.test(query)
      ? { score: { $meta: 'textScore' }, popularity: -1, releaseDate: -1 }
      : { popularity: -1, releaseDate: -1 };
    const randomOrder = c.req.query('random') === 'true';
    const excludedIds = [...new Set(String(c.req.query('exclude') || '')
      .split(',').map((value) => value.trim().toLowerCase()).filter((value) => IMDB_ID.test(value)))].slice(0, 900);
    const randomFilter = { ...filter };
    if (randomOrder && excludedIds.length) randomFilter.imdbId = { $nin: excludedIds, $regex: IMDB_ID };

    const premiumAccess = !query && !year ? await getPremiumCatalogAccess(c) : null;
    if (premiumAccess) {
      const feed = await findNewestFeedPage({
        Model: Movie,
        filter,
        sort: buildNewestFirstSort('releaseDate', { popularity: -1 }),
        page, limit
      });
      const items = feed.items.map(movieDto);
      const pagination = { page, limit, total: feed.total, totalPages: Math.ceil(feed.total / limit) };
      return c.json({
        ...catalogEnvelope(items, pagination, { personalizedFeed: { plan: 'premium', sort: 'newest_first' } }),
        personalizedFeed: { plan: 'premium', sort: 'newest_first' },
        pagination
      });
    }

    const [items, total] = await Promise.all([
      randomOrder
        ? Movie.aggregate([{ $match: randomFilter }, { $sample: { size: limit } }])
        : Movie.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
      Movie.countDocuments(filter)
    ]);
    const catalogItems = items.map(movieDto);
    const pagination = { page, limit, total, totalPages: Math.ceil(total / limit) };
    return c.json(catalogEnvelope(catalogItems, pagination));
  } catch (error) {
    console.error('Movie catalog read failed:', error.message);
    return c.json({ error: 'Movie catalog is temporarily unavailable.' }, 503);
  }
});

app.get('/api/movies/:imdbId', async (c) => {
  const imdbId = String(c.req.param('imdbId') || '').toLowerCase();
  if (!IMDB_ID.test(imdbId)) return c.json({ error: 'Invalid IMDb title ID.' }, 400);
  try {
    await connectDatabase();
    const movie = await Movie.findOne({ imdbId }).lean();
    if (!movie) return c.json({ error: 'Movie not found.' }, 404);
    const item = movieDetailsDto(movie);
    return c.json({ success: true, data: item, item });
  } catch (error) {
    console.error('IMDb movie detail read failed:', error.message);
    return c.json({ error: 'Movie details are temporarily unavailable.' }, 503);
  }
});

app.get('/api/tv', async (c) => {
  try {
    await connectDatabase();
    const { page, limit } = pageOptions(c, 10, 60);
    const query = safeText(c.req.query('q'));
    const filter = { tmdbId: { $type: 'number', $gt: 0 }, adult: { $ne: true } };
    if (/^[0-9]+$/.test(query) && Number(query) > 0) filter.tmdbId = Number(query);
    else if (query) filter.$text = { $search: query };
    const sort = query && !(/^[0-9]+$/.test(query) && Number(query) > 0)
      ? { score: { $meta: 'textScore' }, popularity: -1, firstAirDate: -1 }
      : { popularity: -1, firstAirDate: -1 };
    const randomOrder = c.req.query('random') === 'true';
    const excludedIds = [...new Set(String(c.req.query('exclude') || '')
      .split(',').map((value) => value.trim()).filter((value) => /^[0-9]{1,12}$/.test(value)).map(Number))].slice(0, 900);
    const randomFilter = { ...filter };
    if (randomOrder && excludedIds.length) randomFilter.tmdbId = { $nin: excludedIds, $type: 'number', $gt: 0 };

    const premiumAccess = !query ? await getPremiumCatalogAccess(c) : null;
    if (premiumAccess) {
      const feed = await findNewestFeedPage({
        Model: TvSeries,
        filter,
        sort: buildNewestFirstSort('firstAirDate', { popularity: -1 }),
        page, limit, select: '-seasons.episodes'
      });
      const items = feed.items.map(tvSeriesDto);
      const pagination = { page, limit, total: feed.total, totalPages: Math.ceil(feed.total / limit) };
      return c.json({
        ...catalogEnvelope(items, pagination, { personalizedFeed: { plan: 'premium', sort: 'newest_first' } }),
        personalizedFeed: { plan: 'premium', sort: 'newest_first' },
        pagination
      });
    }

    const [items, total] = await Promise.all([
      randomOrder
        ? TvSeries.aggregate([{ $match: randomFilter }, { $sample: { size: limit } }, { $project: { 'seasons.episodes': 0 } }])
        : TvSeries.find(filter).select('-seasons.episodes').sort(sort).skip((page - 1) * limit).limit(limit).lean(),
      TvSeries.countDocuments(filter)
    ]);
    const catalogItems = items.map(tvSeriesDto);
    const pagination = { page, limit, total, totalPages: Math.ceil(total / limit) };
    return c.json(catalogEnvelope(catalogItems, pagination));
  } catch (error) {
    console.error('TV catalog read failed:', error.message);
    return c.json({ error: 'TV catalog is temporarily unavailable.' }, 503);
  }
});

app.get('/api/tv/:tmdbId/seasons/:seasonNumber', async (c) => {
  const tmdbIdText = String(c.req.param('tmdbId') || '');
  const tmdbId = Number(tmdbIdText);
  const seasonNumber = Number(c.req.param('seasonNumber'));
  if (!/^[0-9]{1,12}$/.test(tmdbIdText) || !Number.isSafeInteger(tmdbId) || tmdbId < 1 ||
      !Number.isSafeInteger(seasonNumber) || seasonNumber < 0) {
    return c.json({ error: 'Invalid TMDB series or season ID.' }, 400);
  }
  try {
    await connectDatabase();
    const series = await TvSeries.findOne({ tmdbId }).select('seasons').lean();
    if (!series) return c.json({ error: 'TV series not found.' }, 404);
    const season = (series.seasons || []).find((item) => Number(item.seasonNumber) === seasonNumber);
    if (!season) return c.json({ error: 'Season not found.' }, 404);
    return c.json({ item: tvSeasonDto(season) });
  } catch (error) {
    console.error('TV season read failed:', error.message);
    return c.json({ error: 'TV season episodes are temporarily unavailable.' }, 503);
  }
});

app.get('/api/tv/:tmdbId', async (c) => {
  const tmdbIdText = String(c.req.param('tmdbId') || '');
  const tmdbId = Number(tmdbIdText);
  if (!/^[0-9]{1,12}$/.test(tmdbIdText) || !Number.isSafeInteger(tmdbId) || tmdbId < 1) {
    return c.json({ error: 'Invalid TMDB series ID.' }, 400);
  }
  try {
    await connectDatabase();
    const item = await TvSeries.findOne({ tmdbId }).select('-seasons.episodes').lean();
    if (!item) return c.json({ error: 'TV series not found.' }, 404);
    return c.json({ item: tvSeriesDto(item) });
  } catch (error) {
    console.error('TV detail read failed:', error.message);
    return c.json({ error: 'TV series details are temporarily unavailable.' }, 503);
  }
});

app.get('/api/anime', async (c) => {
  try {
    await connectDatabase();
    const { page, limit } = pageOptions(c, 10, 60);
    const query = safeText(c.req.query('q'));
    const filter = { type: { $in: ['TV', 'ONA'] } };
    if (/^\d+$/.test(query)) filter.malId = Number(query);
    else if (query) filter.$text = { $search: query };
    const sort = query && !/^\d+$/.test(query)
      ? { score: { $meta: 'textScore' }, rank: 1, popularity: 1 }
      : { rank: 1, score: -1, popularity: 1 };
    const randomOrder = c.req.query('random') === 'true';
    const excludedIds = [...new Set(String(c.req.query('exclude') || '')
      .split(',').map((value) => value.trim()).filter((value) => /^[0-9]{1,12}$/.test(value)).map(Number))].slice(0, 900);
    const randomFilter = { ...filter };
    if (randomOrder && excludedIds.length) randomFilter.malId = { $nin: excludedIds, $type: 'number', $gt: 0 };

    const premiumAccess = !query ? await getPremiumCatalogAccess(c) : null;
    if (premiumAccess) {
      const feed = await findNewestFeedPage({
        Model: AnimeSeries,
        filter,
        sort: buildNewestFirstSort('airedFrom', { score: -1, rank: 1, popularity: 1 }),
        page, limit, select: '-episodeGuide -relatedAnime'
      });
      const items = feed.items.map(animeSeriesDto);
      const pagination = { page, limit, total: feed.total, totalPages: Math.ceil(feed.total / limit) };
      return c.json({
        ...catalogEnvelope(items, pagination, { personalizedFeed: { plan: 'premium', sort: 'newest_first' } }),
        personalizedFeed: { plan: 'premium', sort: 'newest_first' },
        pagination
      });
    }

    const [items, total] = await Promise.all([
      randomOrder
        ? AnimeSeries.aggregate([{ $match: randomFilter }, { $sample: { size: limit } }, { $project: { episodeGuide: 0, relatedAnime: 0 } }])
        : AnimeSeries.find(filter).select('-episodeGuide -relatedAnime').sort(sort).skip((page - 1) * limit).limit(limit).lean(),
      AnimeSeries.countDocuments(filter)
    ]);
    const catalogItems = items.map(animeSeriesDto);
    const pagination = { page, limit, total, totalPages: Math.ceil(total / limit) };
    return c.json(catalogEnvelope(catalogItems, pagination));
  } catch (error) {
    console.error('Anime catalog read failed:', error.message);
    return c.json({ error: 'Anime catalog is temporarily unavailable.' }, 503);
  }
});

app.get('/api/anime/:malId', async (c) => {
  const malId = Number(c.req.param('malId'));
  if (!Number.isSafeInteger(malId) || malId <= 0) return c.json({ error: 'Invalid MyAnimeList ID.' }, 400);
  try {
    await connectDatabase();
    const item = await AnimeSeries.findOne({ malId, type: { $in: ['TV', 'ONA'] } }).lean();
    if (!item) return c.json({ error: 'Anime series not found.' }, 404);
    return c.json({ item: animeSeriesDto(item) });
  } catch (error) {
    console.error('Anime detail read failed:', error.message);
    return c.json({ error: 'Anime details are temporarily unavailable.' }, 503);
  }
});


app.get('/api/announcements', async (c) => {
  try {
    await connectDatabase();
    const now = new Date();
    const items = await Announcement.find({ status: { $in: ['published', 'scheduled'] }, scheduledAt: { $lte: now } })
      .select('title description mediaUrl imageContentType scheduledAt createdAt')
      .sort({ scheduledAt: -1, _id: -1 })
      .limit(20)
      .lean();
    let readIds = new Set();
    let viewerScope = 'guest';
    try {
      const authenticated = await getAuthenticatedSession(c);
      if (authenticated) {
        viewerScope = 'user:' + keyedHash('announcement-read-scope:' + String(authenticated.user._id));
        if (items.length) {
          const reads = await AnnouncementRead.find({
            userId: authenticated.user._id,
            announcementId: { $in: items.map((item) => item._id) }
          }).select('announcementId').lean();
          readIds = new Set(reads.map((item) => String(item.announcementId)));
        }
      }
    } catch {}
    return c.json({
      viewerScope,
      items: items.map((item) => ({
        id: String(item._id),
        title: item.title,
        description: item.description,
        mediaUrl: item.mediaUrl || '',
        imageUrl: item.imageContentType ? '/api/announcements/' + String(item._id) + '/image' : '',
        scheduledAt: item.scheduledAt,
        createdAt: item.createdAt,
        isRead: readIds.has(String(item._id))
      }))
    });
  } catch (error) {
    console.error('Announcement feed failed:', error?.message || 'Unknown error');
    return c.json({ error: 'Announcements are temporarily unavailable.', items: [] }, 503);
  }
});

app.get('/api/announcements/:announcementId/image', async (c) => {
  const id = String(c.req.param('announcementId') || '');
  if (!/^[a-f0-9]{24}$/i.test(id)) return c.json({ error: 'Invalid announcement ID.' }, 400);
  try {
    await connectDatabase();
    const item = await Announcement.findOne({
      _id: id, status: { $in: ['published', 'scheduled'] }, scheduledAt: { $lte: new Date() }
    }).select('+imageData imageContentType').lean();
    if (!item?.imageData || !['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'].includes(item.imageContentType)) {
      return c.json({ error: 'Announcement image not found.' }, 404);
    }
    return c.body(item.imageData, 200, {
      'Content-Type': item.imageContentType,
      'Content-Length': String(item.imageData.length),
      'Cache-Control': 'public, max-age=300, s-maxage=300',
      'X-Content-Type-Options': 'nosniff'
    });
  } catch (error) {
    console.error('Announcement image read failed:', error?.message || 'Unknown error');
    return c.json({ error: 'Announcement image is temporarily unavailable.' }, 503);
  }
});

app.post('/api/announcements/:announcementId/read', async (c) => {
  const originFailure = requireSameOrigin(c);
  if (originFailure) return originFailure;
  const id = String(c.req.param('announcementId') || '');
  if (!/^[a-f0-9]{24}$/i.test(id)) return c.json({ error: 'Invalid announcement ID.' }, 400);
  try {
    await connectDatabase();
    const authenticated = await getAuthenticatedSession(c);
    if (!authenticated) return c.json({ error: 'Sign-in required to sync read status.', code: 'UNAUTHENTICATED' }, 401);
    const announcement = await Announcement.findOne({
      _id: id, status: { $in: ['published', 'scheduled'] }, scheduledAt: { $lte: new Date() }
    }).select('_id').lean();
    if (!announcement) return c.json({ error: 'Announcement not found.' }, 404);
    await AnnouncementRead.updateOne(
      { userId: authenticated.user._id, announcementId: announcement._id },
      { $setOnInsert: { readAt: new Date() } },
      { upsert: true }
    );
    return c.json({ read: true, announcementId: id });
  } catch (error) {
    console.error('Announcement read receipt failed:', error?.message || 'Unknown error');
    return c.json({ error: 'Could not mark this announcement as read.' }, 503);
  }
});

app.notFound((c) => c.json({ error: 'Not found.' }, 404));
app.onError((error, c) => {
  const requestId = c.get('requestId') || randomUUID();
  console.error(JSON.stringify({
    event: 'api_unhandled_error',
    requestId,
    method: c.req.method,
    route: new URL(c.req.url).pathname,
    errorName: error?.name || 'Error',
    errorCode: error?.code || null,
    message: String(error?.message || 'Unknown error').slice(0, 240)
  }));
  c.header('X-Situla-Request-Id', requestId);
  return c.json({
    error: 'Internal server error.',
    code: 'INTERNAL_SERVER_ERROR',
    requestId
  }, 500);
});

export default app;
