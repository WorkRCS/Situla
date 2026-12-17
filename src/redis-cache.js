import { createHash } from 'node:crypto';
import { Redis } from '@upstash/redis';
import { shuffleCartoonCatalog } from './cartoon-catalog.js';

const CACHE_NAMESPACE = 'situla:catalog:v2';
const DEFAULT_MAX_CACHE_BYTES = 1_500_000;
const MEMORY_CACHE_MAX_ENTRIES = 200;
const MEMORY_CACHE_MAX_BYTES = 16 * 1024 * 1024;
const REDIS_REQUEST_TIMEOUT_MS = 400;
const REDIS_FAILURE_THRESHOLD = 3;
const REDIS_COOLDOWN_MS = 12_000;
const STALE_WINDOW_SECONDS = 900;

let redisClient;
let redisCredentials = '';
let redisFailureCount = 0;
let redisRetryAfter = 0;

function noteRedisSuccess() {
  redisFailureCount = 0;
  redisRetryAfter = 0;
}

function noteRedisFailure() {
  redisFailureCount += 1;
  if (redisFailureCount >= REDIS_FAILURE_THRESHOLD) {
    redisRetryAfter = Date.now() + REDIS_COOLDOWN_MS;
  }
}

export function getRedisCacheHealth() {
  return {
    circuitOpen: redisRetryAfter > Date.now(),
    consecutiveFailures: redisFailureCount,
    retryAfter: redisRetryAfter || null
  };
}

export function getRedisClient() {
  if (process.env.NODE_ENV === 'test' && process.env.SITULA_REDIS_CACHE_IN_TESTS !== 'true') return null;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;

  const credentials = url + '\n' + token;
  if (!redisClient || redisCredentials !== credentials) {
    redisClient = new Redis({
      url,
      token,
      retry: { retries: 0 },
      signal: () => AbortSignal.timeout(REDIS_REQUEST_TIMEOUT_MS),
      enableTelemetry: false
    });
    redisCredentials = credentials;
  }
  return redisClient;
}

export function getCatalogCachePolicy(method, requestUrl) {
  if (String(method || '').toUpperCase() !== 'GET') return null;
  let url;
  try {
    url = new URL(requestUrl, 'http://localhost');
  } catch {
    return null;
  }

  const path = url.pathname;
  const random = url.searchParams.get('random') === 'true';
  const hasQuery = Boolean(String(url.searchParams.get('q') || '').trim());
  const hasYear = Number(url.searchParams.get('year') || 0) > 0;

  // Search filter metadata is read repeatedly but changes only when the catalogue is refreshed.
  // Keep it in the same bounded cache as catalogue reads to avoid repeated distinct() scans.
  if (path === '/api/search/filters') return { ttl: 300, premiumAware: false, kind: 'search-filters' };
  if (path === '/api/cartoons/search/filters') return { ttl: 300, premiumAware: false, kind: 'cartoon-search-filters' };

  if (path === '/api/movies/discover') return { ttl: 90, premiumAware: true, kind: 'movie-discovery' };
  if (path === '/api/cartoons/home') return { ttl: 60, premiumAware: false, kind: 'cartoon-home' };
  if (path === '/api/cartoons/catalog') return { ttl: url.searchParams.get('sort') === 'random' ? 20 : 45, premiumAware: false, kind: 'cartoon-catalog' };
  if (path === '/api/cartoons/movies') return { ttl: url.searchParams.get('sort') === 'random' ? 20 : 45, premiumAware: false, kind: 'cartoon-movies' };
  if (path === '/api/cartoons/series') return { ttl: url.searchParams.get('sort') === 'random' ? 20 : 45, premiumAware: false, kind: 'cartoon-series' };
  if (path === '/api/cartoons/search') return { ttl: 15, premiumAware: false, kind: 'cartoon-search' };
  if (/^\/api\/cartoons\/movies\/[0-9]{1,12}$/.test(path)) return { ttl: 300, premiumAware: false, kind: 'cartoon-movie-detail' };
  if (/^\/api\/cartoons\/series\/[0-9]{1,12}\/seasons\/[0-9]{1,4}$/.test(path)) return { ttl: 300, premiumAware: false, kind: 'cartoon-season-detail' };
  if (/^\/api\/cartoons\/series\/[0-9]{1,12}$/.test(path)) return { ttl: 300, premiumAware: false, kind: 'cartoon-series-detail' };
  if (path === '/api/movies') return { ttl: random ? 25 : 60, premiumAware: !hasQuery && !hasYear, kind: 'movie-list' };
  if (path === '/api/tv') return { ttl: random ? 25 : 60, premiumAware: !hasQuery, kind: 'tv-list' };
  if (path === '/api/anime') return { ttl: random ? 25 : 60, premiumAware: !hasQuery, kind: 'anime-list' };
  if (path === '/api/search') return { ttl: 20, premiumAware: false, kind: 'global-search' };
  if (path === '/api/movies/suggestions') return { ttl: 30, premiumAware: false, kind: 'movie-suggestions' };
  if (/^\/api\/movies\/tt[0-9]{5,12}$/i.test(path)) return { ttl: 300, premiumAware: false, kind: 'movie-detail' };
  if (/^\/api\/tv\/[0-9]{1,12}\/seasons\/[0-9]{1,4}$/.test(path)) return { ttl: 300, premiumAware: false, kind: 'tv-season-detail' };
  if (/^\/api\/tv\/[0-9]{1,12}$/.test(path)) return { ttl: 300, premiumAware: false, kind: 'tv-detail' };
  if (/^\/api\/anime\/[0-9]{1,12}$/.test(path)) return { ttl: 300, premiumAware: false, kind: 'anime-detail' };
  return null;
}

export function buildCatalogCacheKey(requestUrl, variant = 'public', namespace = CACHE_NAMESPACE) {
  const url = new URL(requestUrl, 'http://localhost');
  if (variant === 'premium') {
    url.searchParams.delete('random');
    url.searchParams.delete('exclude');
  }
  const cartoonHome = url.pathname === '/api/cartoons/home';
  const firstRandomCartoonPage = [
    '/api/cartoons/catalog', '/api/cartoons/movies', '/api/cartoons/series'
  ].includes(url.pathname) &&
    url.searchParams.get('sort') === 'random' &&
    Number(url.searchParams.get('page') || 1) === 1;
  if (cartoonHome || firstRandomCartoonPage) url.searchParams.delete('seed');
  url.searchParams.sort();
  const canonical = url.pathname + url.search + '|variant=' + String(variant || 'public');
  const digest = createHash('sha256').update(canonical).digest('hex');
  return namespace + ':' + digest;
}

function withinTimeout(promise, timeoutMs) {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error('Cache request exceeded its time budget.');
        error.name = 'TimeoutError';
        reject(error);
      }, timeoutMs);
    })
  ]).finally(() => clearTimeout(timer));
}

function normalizeCacheEntry(value, now) {
  if (!value || value.status !== 200 || typeof value.body !== 'string') return null;
  const freshUntil = Number(value.freshUntil || 0);
  const staleUntil = Number(value.staleUntil || 0);
  // Legacy records only had a fresh TTL, so a live legacy key is still fresh.
  if (!freshUntil) {
    return { status: 200, body: value.body, freshUntil: Number.POSITIVE_INFINITY, staleUntil: Number.POSITIVE_INFINITY };
  }
  if (!staleUntil || staleUntil <= now) return null;
  return { status: 200, body: value.body, freshUntil, staleUntil };
}

export function createCatalogResponseCache({
  getRedis = getRedisClient,
  getVariant = async () => 'public',
  maxCacheBytes = DEFAULT_MAX_CACHE_BYTES
} = {}) {
  const memoryCache = new Map();
  const inFlight = new Map();
  let memoryBytes = 0;

  function readMemory(key, now) {
    const entry = memoryCache.get(key);
    if (!entry) return null;
    if (entry.staleUntil <= now) {
      memoryCache.delete(key);
      memoryBytes -= entry.bytes;
      return null;
    }
    memoryCache.delete(key);
    memoryCache.set(key, entry);
    return entry;
  }

  function writeMemory(key, body, freshUntil, staleUntil, bytes) {
    const previous = memoryCache.get(key);
    if (previous) {
      memoryCache.delete(key);
      memoryBytes -= previous.bytes;
    }
    if (bytes > MEMORY_CACHE_MAX_BYTES) return;
    while (memoryCache.size >= MEMORY_CACHE_MAX_ENTRIES || memoryBytes + bytes > MEMORY_CACHE_MAX_BYTES) {
      const oldestKey = memoryCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = memoryCache.get(oldestKey);
      memoryCache.delete(oldestKey);
      memoryBytes -= oldest?.bytes || 0;
    }
    memoryCache.set(key, { status: 200, body, freshUntil, staleUntil, bytes });
    memoryBytes += bytes;
  }

  function remixCartoonCacheEntry(entry, policy, requestUrl) {
    if (!entry || !['cartoon-home', 'cartoon-catalog', 'cartoon-movies', 'cartoon-series'].includes(policy?.kind)) {
      return entry;
    }
    try {
      const url = new URL(requestUrl, 'http://localhost');
      const seed = String(url.searchParams.get('seed') || '');
      if (!seed) return entry;
      const payload = JSON.parse(entry.body);
      if (policy.kind === 'cartoon-home') {
        if (Array.isArray(payload.movies)) {
          payload.movies = shuffleCartoonCatalog(payload.movies, seed + ':movies');
          payload.featuredMovie = payload.movies.find((item) => item.featured) || payload.movies[0] || null;
        }
        if (Array.isArray(payload.series)) {
          payload.series = shuffleCartoonCatalog(payload.series, seed + ':series');
          payload.featuredSeries = payload.series.find((item) => item.featured) || payload.series[0] || null;
        }
      } else if (url.searchParams.get('sort') === 'random' && Array.isArray(payload.items)) {
        payload.items = shuffleCartoonCatalog(payload.items, seed);
      }
      payload.shuffleSeed = seed;
      return { ...entry, body: JSON.stringify(payload) };
    } catch {
      return entry;
    }
  }

  function serveCached(c, entry, status, layer, policy, requestUrl) {
    // A direct replacement response must not inherit the failed downstream status.
    const outputEntry = remixCartoonCacheEntry(entry, policy, requestUrl);
    const headers = new Headers({
      'Content-Type': 'application/json; charset=UTF-8',
      'Cache-Control': 'no-store',
      'X-Situla-Cache': status
    });
    if (layer) headers.set('X-Situla-Cache-Layer', layer);
    if (status === 'STALE') {
      headers.set('X-Situla-Cache-Age', String(Math.max(0, Math.floor((Date.now() - entry.freshUntil) / 1000))));
    }
    const response = new Response(outputEntry.body, { status: 200, headers });
    c.res = response;
    return response;
  }

  return async (c, next) => {
    const policy = getCatalogCachePolicy(c.req.method, c.req.url);
    if (!policy) {
      await next();
      return;
    }

    let redis = null;
    if (Date.now() >= redisRetryAfter) {
      try {
        redis = await getRedis();
        if (redis) noteRedisSuccess();
      } catch {
        noteRedisFailure();
      }
    }

    let variant = 'public';
    if (policy.premiumAware) {
      try {
        variant = String(await getVariant(c, policy) || 'standard');
      } catch {
        // Unknown entitlement must never receive Premium feed data.
        variant = 'standard';
      }
    }

    const key = buildCatalogCacheKey(c.req.url, policy.premiumAware ? variant : 'public');
    const cacheTtlSeconds = variant === 'premium' ? Math.min(policy.ttl, 10) : policy.ttl;
    const now = Date.now();
    let staleCandidate = readMemory(key, now);

    if (staleCandidate && staleCandidate.freshUntil > now) {
      return serveCached(c, staleCandidate, 'HIT', 'memory', policy, c.req.url);
    }

    if (redis) {
      try {
        const cachedValue = await withinTimeout(redis.get(key), REDIS_REQUEST_TIMEOUT_MS + 80);
        noteRedisSuccess();
        const cached = normalizeCacheEntry(cachedValue, Date.now());
        if (cached) {
          if (!staleCandidate || cached.staleUntil > staleCandidate.staleUntil) staleCandidate = cached;
          if (cached.freshUntil > Date.now()) {
            writeMemory(key, cached.body, cached.freshUntil, cached.staleUntil, Buffer.byteLength(cached.body, 'utf8'));
            return serveCached(c, cached, 'HIT', 'redis', policy, c.req.url);
          }
        }
      } catch {
        noteRedisFailure();
        // Redis is a best-effort accelerator, not a hard dependency for catalog reads.
      }
    }

    // Coalesce simultaneous misses for the same safe cache key. One request
    // does the database work; waiters reuse its serialized JSON response.
    const pending = inFlight.get(key);
    if (pending) {
      const shared = await withinTimeout(pending, 12_000).catch(() => null);
      if (shared && shared.staleUntil > Date.now()) {
        writeMemory(key, shared.body, shared.freshUntil, shared.staleUntil, Buffer.byteLength(shared.body, 'utf8'));
        return serveCached(c, shared, 'COALESCED', 'memory', policy, c.req.url);
      }
    }

    let resolveFlight;
    const flight = new Promise((resolve) => { resolveFlight = resolve; });
    inFlight.set(key, flight);
    try {
      await next();
      const response = c.res;
      if (response?.status >= 500 && staleCandidate && staleCandidate.staleUntil > Date.now()) {
        resolveFlight(staleCandidate);
        return serveCached(c, staleCandidate, 'STALE', null, policy, c.req.url);
      }

      const contentType = response?.headers?.get('content-type') || '';
      if (!response || response.status !== 200 || !contentType.includes('application/json')) {
        c.header('X-Situla-Cache', redis ? 'MISS' : 'BYPASS');
        return;
      }

      try {
        const body = await response.clone().text();
        const bytes = Buffer.byteLength(body, 'utf8');
        if (bytes <= maxCacheBytes) {
          const freshUntil = Date.now() + cacheTtlSeconds * 1000;
          const staleUntil = freshUntil + STALE_WINDOW_SECONDS * 1000;
          const entry = { status: 200, body, freshUntil, staleUntil };
          writeMemory(key, body, freshUntil, staleUntil, bytes);
          resolveFlight(entry);
          if (redis) {
            // Cache writes never delay successful API responses.
            void Promise.resolve().then(() => redis.set(key, entry, {
              ex: cacheTtlSeconds + STALE_WINDOW_SECONDS
            })).then(noteRedisSuccess, noteRedisFailure);
          }
        } else {
          resolveFlight(null);
        }
        c.header('X-Situla-Cache', redis ? 'MISS' : 'BYPASS');
      } catch {
        resolveFlight(null);
        c.header('X-Situla-Cache', 'WRITE_FAILED');
      }
    } finally {
      resolveFlight(null);
      if (inFlight.get(key) === flight) inFlight.delete(key);
    }
  };
}
