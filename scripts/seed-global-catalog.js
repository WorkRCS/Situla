import "dotenv/config";
import mongoose from "mongoose";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { connectDatabase } from "../src/db.js";
import { prepareOfflineCatalog } from "./catalog-import.js";
import { seedMovieAdditions } from "./cinemeta-movie-import.js";
import { seedCartoonCatalog } from "./seed-cartoons.js";
import { mapTvmazeShow, validateTvSeriesRecord } from "./tvmaze-series-import.js";
import { isChildrenAnimation } from "../src/cartoon-seed.js";
import {
  Movie, TvSeries, AnimeSeries, CartoonMovie, CartoonSeries, CartoonEpisode
} from "../src/models.js";

export const GLOBAL_CATALOG_TARGETS = Object.freeze({
  movies: 350,
  tv: 250,
  anime: 250,
  cartoonMovies: 75,
  cartoonSeries: 75
});
export const GLOBAL_CATALOG_UPCOMING_TARGETS = Object.freeze({
  movies: 10,
  tv: 10,
  anime: 10,
  cartoonMovies: 3,
  cartoonSeries: 3
});
export const GLOBAL_CATALOG_TOTAL_TARGET = 1000;
export const GLOBAL_CATALOG_YEAR_START = 2020;
export const GLOBAL_CATALOG_YEAR_END = 2027;

const TMDB_API = "https://api.themoviedb.org/3";
const ANILIST_API = "https://graphql.anilist.co";
const TMDB_IMAGE = "https://image.tmdb.org/t/p/";
const CINEMETA_API = String(process.env.CINEMETA_API_BASE || "https://v3-cinemeta.strem.io").replace(/\/$/, "");
const TVMAZE_API = "https://api.tvmaze.com";
const WIKIDATA_API = "https://query.wikidata.org/sparql";
const STREAMX_API = "https://api.streamx.qzz.io";
const KEYLESS_TV_MAX_PAGES = 120;
const KEYLESS_TV_CANDIDATE_LIMIT = 1200;
const KEYLESS_TVMAZE_INTERVAL_MS = 550;
let nextKeylessTvmazeRequestAt = 0;
const CACHE_DIR = resolve(process.cwd(), "data", ".global-catalog-seed-cache");
const USER_AGENT = "Situla-Global-Catalog-Seed/1.0 (https://github.com/WorkRCS/Situla)";
const REFRESH_CACHE = process.argv.includes("--refresh");
const DRY_RUN = process.argv.includes("--dry-run");
const STRICT = process.argv.includes("--strict");
const DISCOVERY_PAGES = 2;
const MAX_DISCOVERY_PAGES = 6;
const MAX_ANILIST_PAGES = 5;
const MAX_TV_SEASONS = 24;
const ANILIST_REQUEST_INTERVAL_MS = 2200;
let nextAniListRequestAt = 0;

export function hasTmdbCredentials(environment = process.env) {
  return [
    environment.TMDB_API_KEY,
    environment.TMDB_READ_ACCESS_TOKEN,
    environment.TMDB_ACCESS_TOKEN
  ].some((value) => String(value || "").trim().length > 0);
}

const INDIAN_LANGUAGES = new Set([
  "hi", "hin", "hindi", "ta", "tam", "tamil", "te", "tel", "telugu",
  "ml", "mal", "malayalam", "kn", "kan", "kannada", "bn", "ben", "bengali",
  "mr", "mar", "marathi", "gu", "guj", "gujarati", "pa", "pan", "punjabi",
  "or", "ori", "odia", "as", "asm", "assamese", "ur", "urd", "urdu",
  "sa", "san", "sanskrit", "sd", "snd", "sindhi", "ks", "kok"
]);
const BLOCKED_GENRES = new Set([
  "war", "war politics", "war and politics", "politics", "documentary", "news", "reality", "talk"
]);
const ALLOWED_GENRES = new Set([
  "romance", "romantic", "horror", "science fiction", "sci fi", "fantasy",
  "mystery", "thriller", "comedy", "adventure", "crime", "drama", "action",
  "animation", "family", "kids", "supernatural", "suspense", "slice of life"
]);
const BLOCKED_TOPIC = /\b(?:war|warfare|battlefield|armed conflict|propaganda|military|politic(?:al|s)?|election|terrorism|terrorist|genocide|fascism|fascist|nazism|nazi|communism|communist)\b/i;
const MOVIE_GENRE_BUCKETS = [
  [10749, 35, 18, 80, 9648, 53],
  [27, 878, 14, 12, 28],
  [16, 10751]
];
const TV_GENRE_BUCKETS = [
  [18, 35, 80, 9648, 10759],
  [10765, 10759, 16, 10751, 10762]
];
const ANILIST_GENRES = [
  "Romance", "Horror", "Sci-Fi", "Fantasy", "Mystery", "Thriller",
  "Comedy", "Drama", "Adventure", "Action", "Supernatural", "Suspense", "Slice of Life"
];
const ANILIST_FORMATS = ["TV", "TV_SHORT", "MOVIE", "OVA", "ONA", "SPECIAL"];
export const ANILIST_QUERY = [
  "query($page:Int!,$year:Int!,$genres:[String!],$formats:[MediaFormat!]){",
  "Page(page:$page,perPage:50){",
  "media(type:ANIME,seasonYear:$year,format_in:$formats,genre_in:$genres,",
  "genre_not_in:[\"Hentai\",\"Ecchi\",\"War\",\"Politics\"],isAdult:false,",
  "sort:[POPULARITY_DESC,SCORE_DESC]){",
  "id idMal title{romaji english native} description(asHtml:false)",
  "startDate{year month day} season seasonYear episodes duration averageScore",
  "popularity trending favourites status format source countryOfOrigin",
  "coverImage{large extraLarge} bannerImage genres",
  "tags{name rank isAdult} studios{nodes{name}} trailer{site id} siteUrl",
  "nextAiringEpisode{episode airingAt}",
  "}}}"
].join(" ");

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const asNumber = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;

export function normalizeCatalogText(value) {
  return String(value || "").normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

export function isAllowedCatalogYear(value) {
  const year = Number(String(value ?? "").slice(0, 4));
  return Number.isInteger(year) &&
    year >= GLOBAL_CATALOG_YEAR_START && year <= GLOBAL_CATALOG_YEAR_END;
}

function countryValues(record) {
  return [
    record.productionCountries, record.production_countries, record.origin_country,
    record.originCountry, record.country, record.countryOfOrigin
  ].flat().filter(Boolean).map((value) => {
    if (typeof value === "object") {
      return String(value.iso_3166_1 || value.iso || value.name || value.english_name || "").toLowerCase().trim();
    }
    return String(value).toLowerCase().trim();
  });
}

export function isIndianOrigin(record = {}) {
  const language = String(record.originalLanguage || record.original_language || "").toLowerCase().trim();
  if (INDIAN_LANGUAGES.has(language)) return true;
  return countryValues(record).some((value) =>
    value === "in" || value === "india" || value.includes("india")
  );
}

export function isDisallowedCatalogContent(record = {}) {
  const genres = (Array.isArray(record.genres) ? record.genres : [])
    .map((value) => normalizeCatalogText(typeof value === "object" ? value.name : value));
  if (genres.some((genre) => BLOCKED_GENRES.has(genre))) return true;
  const keywords = [
    ...(Array.isArray(record.keywords) ? record.keywords : []),
    ...(Array.isArray(record.tags) ? record.tags : []),
    ...(Array.isArray(record.themes) ? record.themes : []),
    ...(Array.isArray(record.anilistTags) ? record.anilistTags : [])
  ].map((value) => typeof value === "object" ? value.name : value);
  const text = [
    record.title, record.originalTitle, record.titleEnglish, record.overview,
    record.synopsis, ...keywords, ...genres
  ].filter(Boolean).join(" ");
  return BLOCKED_TOPIC.test(text);
}

export function hasPreferredCatalogGenre(genres = []) {
  return (Array.isArray(genres) ? genres : []).some((value) =>
    ALLOWED_GENRES.has(normalizeCatalogText(typeof value === "object" ? value.name : value))
  );
}

export function titleYearKey(title, year) {
  const normalized = normalizeCatalogText(title);
  const parsedYear = Number(year);
  return normalized && Number.isInteger(parsedYear) ? normalized + "|" + parsedYear : "";
}

export function buildTmdbDiscoveryRequests(kind, pages = DISCOVERY_PAGES, firstPage = 1) {
  const buckets = kind === "movie" ? MOVIE_GENRE_BUCKETS : kind === "tv" ? TV_GENRE_BUCKETS : null;
  if (!buckets) throw new Error("TMDB discovery kind must be movie or tv.");
  const requests = [];
  for (let year = GLOBAL_CATALOG_YEAR_START; year <= GLOBAL_CATALOG_YEAR_END; year += 1) {
    for (const genres of buckets) {
      for (let page = firstPage; page < firstPage + pages; page += 1) {
        const params = {
          language: "en-US",
          page,
          sort_by: "popularity.desc",
          "vote_count.gte": kind === "movie" ? 15 : 8,
          with_genres: genres.join("|")
        };
        if (kind === "movie") {
          params.include_adult = "false";
          params.include_video = "false";
          params["primary_release_date.gte"] = year + "-01-01";
          params["primary_release_date.lte"] = year + "-12-31";
        } else {
          params["first_air_date.gte"] = year + "-01-01";
          params["first_air_date.lte"] = year + "-12-31";
        }
        requests.push({ kind, year, page, params });
      }
    }
  }
  return requests;
}

function isHttps(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function imageUrl(path, size = "w500") {
  return typeof path === "string" && path.startsWith("/") ? TMDB_IMAGE + size + path : null;
}

function cleanText(value, limit = 5000) {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, " ").replace(/<\/p>\s*<p[^>]*>/gi, " ")
    .replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ").trim().slice(0, limit);
}

function nameList(values, limit = 40) {
  return [...new Set((Array.isArray(values) ? values : []).map((value) => {
    if (typeof value === "string") return value.trim();
    return String(value?.name || value?.english_name || "").trim();
  }).filter(Boolean))].slice(0, limit);
}

function tmdbUrl(path, params = {}) {
  const url = new URL(TMDB_API + path);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  if (process.env.TMDB_API_KEY) url.searchParams.set("api_key", process.env.TMDB_API_KEY);
  return url.toString();
}

function cacheFile(key) {
  const digest = createHash("sha256").update(key).digest("hex");
  return resolve(CACHE_DIR, digest + ".json");
}

async function fetchCachedJson(key, url, options = {}) {
  if (!REFRESH_CACHE) {
    try {
      return JSON.parse(await readFile(cacheFile(key), "utf8"));
    } catch {}
  }
  let lastError;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...options,
        headers: {
          "Accept": "application/json",
          "User-Agent": USER_AGENT,
          ...(options.headers || {})
        },
        redirect: "follow",
        signal: AbortSignal.timeout(25000)
      });
      if (response.status === 404) return null;
      if (response.status === 429 || response.status >= 500) {
        const retryAfter = Number(response.headers.get("retry-after")) * 1000;
        await sleep(Math.max(retryAfter || 800 * (attempt + 1), 800));
        lastError = new Error("HTTP " + response.status + " for " + key);
        continue;
      }
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error("HTTP " + response.status + " for " + key +
          (detail ? ": " + detail.slice(0, 160) : ""));
      }
      const payload = await response.json();
      await mkdir(CACHE_DIR, { recursive: true });
      await writeFile(cacheFile(key), JSON.stringify(payload), "utf8");
      return payload;
    } catch (error) {
      lastError = error;
      if (attempt < 4) await sleep(350 * (attempt + 1));
    }
  }
  throw lastError || new Error("Request failed for " + key);
}

async function tmdbGet(path, params = {}) {
  const token = process.env.TMDB_READ_ACCESS_TOKEN || process.env.TMDB_ACCESS_TOKEN || "";
  const url = tmdbUrl(path, params);
  return fetchCachedJson("tmdb:" + url, url, {
    headers: token ? { Authorization: "Bearer " + token } : {}
  });
}

async function aniListPost(key, body) {
  const cacheKey = "anilist:" + key;
  if (!REFRESH_CACHE) {
    try {
      return JSON.parse(await readFile(cacheFile(cacheKey), "utf8"));
    } catch {}
  }
  const wait = Math.max(0, nextAniListRequestAt - Date.now());
  if (wait) await sleep(wait);
  nextAniListRequestAt = Date.now() + ANILIST_REQUEST_INTERVAL_MS;
  return fetchCachedJson(cacheKey, ANILIST_API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

async function mapLimit(items, concurrency, mapper) {
  const output = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      try {
        output[index] = await mapper(items[index], index);
      } catch (error) {
        output[index] = null;
        console.warn("  Candidate skipped:", error?.message || error);
      }
    }
  }));
  return output;
}

async function discoverTmdb(kind, firstPage = 1) {
  const requests = buildTmdbDiscoveryRequests(kind, DISCOVERY_PAGES, firstPage);
  console.log("Discovering " + kind + " candidates from " + requests.length + " TMDB pages…");
  const pages = await mapLimit(requests, 5, async (request) => {
    const path = kind === "movie" ? "/discover/movie" : "/discover/tv";
    return tmdbGet(path, request.params);
  });
  const candidates = new Map();
  for (const payload of pages) {
    for (const item of Array.isArray(payload?.results) ? payload.results : []) {
      const id = Number(item?.id);
      const language = String(item?.original_language || "").toLowerCase();
      const origins = Array.isArray(item?.origin_country) ? item.origin_country : [];
      if (!Number.isSafeInteger(id) || id < 1 || item.adult === true ||
          INDIAN_LANGUAGES.has(language) || origins.includes("IN")) continue;
      if (!candidates.has(id)) candidates.set(id, item);
    }
  }
  return [...candidates.values()].sort((a, b) => {
    const ay = Number(String(kind === "movie" ? a.release_date : a.first_air_date).slice(0, 4));
    const by = Number(String(kind === "movie" ? b.release_date : b.first_air_date).slice(0, 4));
    return by - ay || asNumber(b.popularity) - asNumber(a.popularity);
  });
}

function certification(details, key) {
  if (key === "movie") {
    const countries = details?.release_dates?.results || [];
    const us = countries.find((row) => row.iso_3166_1 === "US");
    const entry = us?.release_dates?.find((row) => String(row.certification || "").trim());
    return String(entry?.certification || "").trim();
  }
  const countries = details?.content_ratings?.results || [];
  const us = countries.find((row) => row.iso_3166_1 === "US");
  return String(us?.rating || "").trim();
}

function keywordsFor(details, kind) {
  const rows = kind === "movie"
    ? details?.keywords?.keywords
    : details?.keywords?.results;
  return nameList(rows, 60);
}

function genreNames(details) {
  return nameList(details?.genres, 30);
}

function isJapaneseAnimation(details, genres) {
  const animated = genres.some((genre) => normalizeCatalogText(genre) === "animation");
  if (!animated) return false;
  const language = String(details?.original_language || "").toLowerCase();
  const production = (details?.production_countries || []).map((row) => row.iso_3166_1);
  const origins = Array.isArray(details?.origin_country) ? details.origin_country : [];
  return language === "ja" || production.includes("JP") || origins.includes("JP");
}

function eligibleBase(record, year) {
  return isAllowedCatalogYear(year) &&
    record?.adult !== true &&
    !isIndianOrigin(record) &&
    !isDisallowedCatalogContent(record) &&
    hasPreferredCatalogGenre(record.genres);
}

function mapMovie(details, candidate) {
  if (!details || details.adult === true) return null;
  const title = cleanText(details.title || candidate.title, 240);
  const originalTitle = cleanText(details.original_title || title, 240);
  const overview = cleanText(details.overview, 5000);
  const releaseDate = String(details.release_date || candidate.release_date || "").slice(0, 10);
  const year = Number(releaseDate.slice(0, 4));
  const genres = genreNames(details);
  const keywords = keywordsFor(details, "movie");
  const countries = Array.isArray(details.production_countries) ? details.production_countries : [];
  const language = String(details.original_language || "").toLowerCase();
  const posterUrl = imageUrl(details.poster_path, "w500");
  const backdropUrl = imageUrl(details.backdrop_path, "w1280");
  const runtime = asNumber(details.runtime);
  if (!title || overview.length < 80 || !posterUrl || !backdropUrl ||
      !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate) || runtime < 30 ||
      isIndianOrigin({ originalLanguage: language, productionCountries: countries }) ||
      !eligibleBase({ title, originalTitle, overview, genres, keywords }, year)) return null;

  const cast = (details.credits?.cast || []).slice(0, 18).map((person) => ({
    name: cleanText(person.name, 120),
    character: cleanText(person.character, 120),
    profileUrl: imageUrl(person.profile_path, "w185")
  })).filter((person) => person.name);
  const crew = Array.isArray(details.credits?.crew) ? details.credits.crew : [];
  const directors = nameList(crew.filter((person) => person.job === "Director"), 8);
  const writers = nameList(crew.filter((person) =>
    ["Writer", "Screenplay", "Story", "Novel"].includes(person.job)), 12);
  const imdbId = String(details.external_ids?.imdb_id || "").toLowerCase();
  if (!/^tt\d{5,12}$/.test(imdbId) || !cast.length || !directors.length) return null;

  const future = releaseDate > new Date().toISOString().slice(0, 10);
  const trailers = details.videos?.results || [];
  const trailer = trailers.find((row) => row.site === "YouTube" && row.type === "Trailer" && row.key);
  const collection = details.belongs_to_collection;
  return {
    imdbId,
    tmdbId: Number(details.id),
    title,
    originalTitle,
    overview,
    tagline: cleanText(details.tagline, 500),
    posterUrl,
    backdropUrl,
    releaseDate,
    releaseYear: year,
    runtime,
    originalLanguage: language,
    adult: false,
    status: future ? "Upcoming" : String(details.status || "Released"),
    homepage: isHttps(details.homepage) ? details.homepage : "",
    sourceUrl: "https://www.imdb.com/title/" + imdbId + "/",
    metadataSource: "TMDB API",
    budget: asNumber(details.budget),
    revenue: asNumber(details.revenue),
    voteAverage: Math.min(10, Math.max(0, asNumber(details.vote_average))),
    voteCount: Math.max(0, asNumber(details.vote_count)),
    popularity: Math.max(0, asNumber(details.popularity)),
    genres,
    keywords,
    certification: certification(details, "movie"),
    productionCompanies: nameList(details.production_companies, 30),
    productionCountries: nameList(countries, 30),
    spokenLanguages: nameList(details.spoken_languages, 30),
    cast,
    directors,
    writers,
    trailerUrl: trailer ? "https://www.youtube.com/watch?v=" + encodeURIComponent(trailer.key) : "",
    collectionInfo: collection ? {
      name: cleanText(collection.name, 200),
      posterUrl: imageUrl(collection.poster_path, "w500"),
      backdropUrl: imageUrl(collection.backdrop_path, "w1280")
    } : null
  };
}

function mapCartoonMovie(details, candidate) {
  if (!details || details.adult === true) return null;
  const genres = genreNames(details);
  const keywords = keywordsFor(details, "movie");
  const releaseDate = String(details.release_date || candidate.release_date || "").slice(0, 10);
  const year = Number(releaseDate.slice(0, 4));
  const title = cleanText(details.title || candidate.title, 240);
  const originalTitle = cleanText(details.original_title || title, 240);
  const overview = cleanText(details.overview, 5000);
  const posterUrl = imageUrl(details.poster_path, "w500");
  const backdropUrl = imageUrl(details.backdrop_path, "w1280");
  const ageRating = certification(details, "movie");
  if (!title || overview.length < 60 || !posterUrl || !backdropUrl ||
      !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate) ||
      isIndianOrigin({ originalLanguage: details.original_language, productionCountries: details.production_countries }) ||
      isJapaneseAnimation(details, genres) ||
      !isChildrenAnimation({ genres, type: "animation", rating: ageRating }) ||
      isDisallowedCatalogContent({ title, originalTitle, overview, genres, keywords })) return null;
  return {
    tmdbId: Number(details.id),
    imdbId: /^tt\d{5,12}$/i.test(String(details.external_ids?.imdb_id || "")) ? String(details.external_ids.imdb_id).toLowerCase() : null,
    title,
    originalTitle,
    aliases: [],
    overview,
    posterUrl,
    backdropUrl,
    releaseDate,
    releaseYear: year,
    status: isFutureDate(releaseDate) ? "Upcoming" : "Released",
    runtime: asNumber(details.runtime) || null,
    genres,
    keywords,
    originalLanguage: String(details.original_language || ""),
    audioLanguages: nameList(details.spoken_languages, 20),
    dubLanguages: [],
    country: nameList(details.production_countries, 20),
    certification: ageRating,
    minimumAge: null,
    contentWarnings: [],
    kidsApproved: true,
    voteAverage: Math.min(10, Math.max(0, asNumber(details.vote_average))),
    voteCount: Math.max(0, asNumber(details.vote_count)),
    popularity: Math.max(0, asNumber(details.popularity)),
    featured: false,
    hot: false,
    popular: false,
    playbackStatus: "unverified",
    metadataSource: "TMDB API",
    sourceUrl: "https://www.themoviedb.org/movie/" + Number(details.id)
  };
}

async function loadMovieDetails(candidate) {
  return tmdbGet("/movie/" + candidate.id, {
    language: "en-US",
    append_to_response: "credits,external_ids,keywords,videos,release_dates"
  });
}

async function loadTvDetails(candidate) {
  return tmdbGet("/tv/" + candidate.id, {
    language: "en-US",
    append_to_response: "external_ids,content_ratings,keywords"
  });
}

async function loadTvSeasons(details) {
  const rows = (Array.isArray(details?.seasons) ? details.seasons : [])
    .filter((row) => Number.isSafeInteger(Number(row.season_number)) &&
      Number(row.season_number) >= 0 && Number(row.episode_count) > 0)
    .slice(0, MAX_TV_SEASONS);
  return mapLimit(rows, 3, async (season) => {
    const seasonNumber = Number(season.season_number);
    const data = await tmdbGet("/tv/" + details.id + "/season/" + seasonNumber, { language: "en-US" });
    const episodes = (Array.isArray(data?.episodes) ? data.episodes : [])
      .filter((episode) => Number(episode.episode_number) > 0 && String(episode.name || "").trim())
      .map((episode) => ({
        episodeNumber: Number(episode.episode_number),
        name: cleanText(episode.name, 240),
        overview: cleanText(episode.overview, 3000),
        airDate: /^\d{4}-\d{2}-\d{2}$/.test(String(episode.air_date || "")) ? episode.air_date : null,
        runtime: Number(episode.runtime) > 0 ? Number(episode.runtime) : null,
        stillUrl: imageUrl(episode.still_path, "w300"),
        voteAverage: Math.min(10, Math.max(0, asNumber(episode.vote_average)))
      }));
    return {
      seasonNumber,
      name: cleanText(data?.name || season.name || "Season " + seasonNumber, 240),
      overview: cleanText(data?.overview || season.overview, 2000),
      airDate: data?.air_date || season.air_date || null,
      episodeCount: episodes.length,
      posterUrl: imageUrl(data?.poster_path || season.poster_path, "w500"),
      voteAverage: Math.min(10, Math.max(0, asNumber(data?.vote_average || season.vote_average))),
      episodes
    };
  });
}

function mapTvSeries(details, candidate, seasons) {
  if (!details || details.adult === true) return null;
  const firstAirDate = String(details.first_air_date || candidate.first_air_date || "").slice(0, 10);
  const year = Number(firstAirDate.slice(0, 4));
  const title = cleanText(details.name || candidate.name, 240);
  const originalTitle = cleanText(details.original_name || title, 240);
  const overview = cleanText(details.overview, 5000);
  const genres = genreNames(details);
  const keywords = keywordsFor(details, "tv");
  const posterUrl = imageUrl(details.poster_path, "w500");
  const backdropUrl = imageUrl(details.backdrop_path, "w1280");
  const origin = Array.isArray(details.origin_country) ? details.origin_country : [];
  if (!title || overview.length < 60 || !posterUrl || !backdropUrl ||
      !/^\d{4}-\d{2}-\d{2}$/.test(firstAirDate) ||
      isIndianOrigin({ originalLanguage: details.original_language, origin_country: origin }) ||
      isDisallowedCatalogContent({ title, originalTitle, overview, genres, keywords })) return null;

  const japaneseAnimation = isJapaneseAnimation(details, genres);
  if (japaneseAnimation) return null;

  const certificationValue = certification(details, "tv");
  const cartoon = isChildrenAnimation({ genres, type: "animation", rating: certificationValue });
  if (!cartoon && !hasPreferredCatalogGenre(genres)) return null;

  const numberOfEpisodes = seasons.reduce((total, season) => total + season.episodes.length, 0);
  const numberOfSeasons = seasons.filter((season) => season.seasonNumber > 0).length;
  const future = firstAirDate > new Date().toISOString().slice(0, 10);
  const runtimeValues = Array.isArray(details.episode_run_time) ? details.episode_run_time : [];
  const runtime = runtimeValues.length
    ? Math.round(runtimeValues.reduce((sum, item) => sum + asNumber(item), 0) / runtimeValues.length)
    : null;
  const networks = nameList(details.networks, 20);
  const creators = nameList(details.created_by, 20);

  if (cartoon) {
    return {
      kind: "cartoonSeries",
      record: {
        tmdbId: Number(details.id),
        title,
        originalTitle,
        aliases: [],
        overview,
        posterUrl,
        backdropUrl,
        firstAirDate,
        lastAirDate: /^\d{4}-\d{2}-\d{2}$/.test(String(details.last_air_date || "")) ? details.last_air_date : "",
        releaseYear: year,
        genres,
        keywords,
        originalLanguage: String(details.original_language || ""),
        audioLanguages: [],
        dubLanguages: [],
        country: origin,
        networks,
        certification: certificationValue,
        minimumAge: null,
        contentWarnings: [],
        kidsApproved: true,
        voteAverage: Math.min(10, Math.max(0, asNumber(details.vote_average))),
        voteCount: Math.max(0, asNumber(details.vote_count)),
        popularity: Math.max(0, asNumber(details.popularity)),
        status: future ? "Upcoming" : String(details.status || ""),
        numberOfSeasons,
        numberOfEpisodes,
        seasons: seasons.map((season) => ({
          seasonNumber: season.seasonNumber,
          name: season.name,
          overview: season.overview,
          airDate: season.airDate || "",
          posterUrl: season.posterUrl || posterUrl,
          episodeCount: season.episodeCount
        })),
        featured: false,
        hot: false,
        popular: false,
        playbackStatus: "unverified",
        metadataSource: "TMDB API",
        sourceUrl: "https://www.themoviedb.org/tv/" + Number(details.id)
      },
      episodes: seasons.flatMap((season) => season.episodes.map((episode) => ({
        seriesTmdbId: Number(details.id),
        seasonNumber: season.seasonNumber,
        episodeNumber: episode.episodeNumber,
        tmdbEpisodeId: null,
        name: episode.name,
        overview: episode.overview,
        airDate: episode.airDate || "",
        runtime: episode.runtime,
        stillUrl: episode.stillUrl,
        voteAverage: episode.voteAverage,
        kidsApproved: true
      })))
    };
  }

  return {
    kind: "tv",
    record: {
      tmdbId: Number(details.id),
      externalImdbId: /^tt\d{5,12}$/i.test(String(details.external_ids?.imdb_id || "")) ? String(details.external_ids.imdb_id).toLowerCase() : null,
      title,
      originalTitle,
      overview,
      posterUrl,
      backdropUrl,
      firstAirDate,
      releaseYear: year,
      runtime,
      adult: false,
      providerRating: Math.min(10, Math.max(0, asNumber(details.vote_average))),
      providerPopularity: Math.max(0, asNumber(details.popularity)),
      metadataSource: "TMDB API",
      sourceId: null,
      sourceUrl: "https://www.themoviedb.org/tv/" + Number(details.id),
      referenceUrl: "",
      network: networks[0] || "",
      country: origin.join(", "),
      creators,
      voteAverage: Math.min(10, Math.max(0, asNumber(details.vote_average))),
      voteCount: Math.max(0, asNumber(details.vote_count)),
      popularity: Math.max(0, asNumber(details.popularity)),
      genres,
      keywords,
      certification: certificationValue,
      status: future ? "Upcoming" : String(details.status || ""),
      numberOfSeasons,
      numberOfEpisodes,
      seasons
    }
  };
}

async function discoverAnime(pageNumber = 1) {
  const candidates = new Map();
  for (let year = GLOBAL_CATALOG_YEAR_START; year <= GLOBAL_CATALOG_YEAR_END; year += 1) {
    try {
      const payload = await aniListPost("anime-" + year + "-" + pageNumber, {
        query: ANILIST_QUERY,
        variables: { page: pageNumber, year, genres: ANILIST_GENRES, formats: ANILIST_FORMATS }
      });
      if (payload?.errors?.length) {
        console.warn("AniList " + year + " page failed:", payload.errors[0]?.message || "GraphQL error");
        continue;
      }
      for (const item of payload?.data?.Page?.media || []) {
        const malId = Number(item?.idMal);
        if (Number.isSafeInteger(malId) && malId > 0) candidates.set(malId, item);
      }
    } catch (error) {
      console.warn("AniList " + year + " page could not be fetched:", error?.message || error);
    }
  }
  return [...candidates.values()].sort((a, b) =>
    (Number(b.startDate?.year || b.seasonYear) - Number(a.startDate?.year || a.seasonYear)) ||
    asNumber(b.popularity) - asNumber(a.popularity) ||
    asNumber(b.averageScore) - asNumber(a.averageScore)
  );
}

export function mapAniListAnime(media) {
  if (!media || media.isAdult === true ||
      String(media.countryOfOrigin || "").toUpperCase() === "IN") return null;
  const year = Number(media.startDate?.year || media.seasonYear);
  const title = cleanText(media.title?.romaji || media.title?.english, 240);
  const titleEnglish = cleanText(media.title?.english || media.title?.romaji, 240);
  const titleJapanese = cleanText(media.title?.native, 240);
  const synopsis = cleanText(media.description, 5000);
  const genres = nameList(media.genres, 30);
  const tags = (Array.isArray(media.tags) ? media.tags : []).filter((tag) => tag?.isAdult !== true);
  const tagNames = tags.map((tag) => String(tag?.name || "")).filter(Boolean);
  const posterUrl = media.coverImage?.extraLarge || media.coverImage?.large || "";
  const bannerUrl = media.bannerImage || posterUrl;
  if (!Number.isSafeInteger(Number(media.idMal)) || !isAllowedCatalogYear(year) ||
      !title || synopsis.length < 70 || !isHttps(posterUrl) ||
      isIndianOrigin({ countryOfOrigin: media.countryOfOrigin }) ||
      isDisallowedCatalogContent({ title, originalTitle: titleJapanese, overview: synopsis, genres, tags: tagNames }) ||
      tags.some((tag) => /(?:ecchi|hentai|warfare|political propaganda)/i.test(String(tag.name || ""))) ||
      !hasPreferredCatalogGenre(genres)) return null;

  const startDate = media.startDate?.year
    ? String(media.startDate.year) + "-" +
      String(media.startDate.month || 1).padStart(2, "0") + "-" +
      String(media.startDate.day || 1).padStart(2, "0")
    : null;
  const nextDate = media.nextAiringEpisode?.airingAt
    ? new Date(Number(media.nextAiringEpisode.airingAt) * 1000).toISOString().slice(0, 10)
    : null;
  const studios = (media.studios?.nodes || []).map((studio) => studio.name).filter(Boolean);
  const trailer = media.trailer?.site === "youtube" && media.trailer?.id
    ? "https://www.youtube.com/watch?v=" + encodeURIComponent(media.trailer.id) : null;
  const ratingScore = Math.min(10, Math.max(0, asNumber(media.averageScore) / 10));
  return {
    malId: Number(media.idMal),
    anilistId: Number(media.id),
    anilistUrl: String(media.siteUrl || ""),
    anilistScore: ratingScore,
    anilistPopularity: Math.max(0, asNumber(media.popularity)),
    anilistTrending: Math.max(0, asNumber(media.trending)),
    anilistFavourites: Math.max(0, asNumber(media.favourites)),
    anilistTags: tagNames.slice(0, 50),
    anilistUpdatedAt: null,
    title,
    titleEnglish,
    titleJapanese,
    synopsis,
    posterUrl,
    posterFallbackUrl: posterUrl,
    backdropUrl: bannerUrl,
    bannerUrl,
    malUrl: "https://myanimelist.net/anime/" + Number(media.idMal),
    sourceUrl: String(media.siteUrl || "https://anilist.co/anime/" + Number(media.id)),
    metadataSource: "AniList GraphQL API",
    trailerUrl: trailer,
    airedFrom: startDate,
    releaseYear: year,
    episodes: Number.isSafeInteger(Number(media.episodes)) ? Number(media.episodes) : null,
    duration: asNumber(media.duration) > 0 ? asNumber(media.duration) + " min per episode" : "",
    score: ratingScore,
    scoredBy: Math.max(0, asNumber(media.popularity)),
    rank: null,
    popularity: Math.max(0, asNumber(media.popularity)),
    status: isFutureDate(startDate) ? "NOT_YET_RELEASED" : String(media.status || ""),
    season: String(media.season || "").toLowerCase() + (media.seasonYear ? " " + media.seasonYear : ""),
    type: String(media.format || "TV"),
    source: String(media.source || "AniList"),
    genres,
    themes: tagNames.slice(0, 50),
    demographics: [],
    studios,
    producers: [],
    episodeGuide: [],
    relatedAnime: [],
    nextAiringEpisode: nextDate ? {
      episode: Number(media.nextAiringEpisode?.episode) || null,
      airDate: nextDate
    } : null,
    rating: ""
  };
}

export function isFutureDate(value) {
  const date = String(value || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date > new Date().toISOString().slice(0, 10);
}

export function isUpcomingCatalogRecord(record, year, dateField) {
  return Number(year) === GLOBAL_CATALOG_YEAR_END && isFutureDate(record?.[dateField]);
}

function yearOf(record, dateField) {
  const date = String(record?.[dateField] || "").trim();
  if (/^\d{4}(?:-|$)/.test(date)) return Number(date.slice(0, 4));
  return Number(record?.releaseYear);
}

export function categoryEligible(record, year, category) {
  if (!isAllowedCatalogYear(year) || record?.adult === true ||
      isIndianOrigin(record) || isDisallowedCatalogContent(record) ||
      !hasPreferredCatalogGenre(record?.genres)) return false;
  if (category === "cartoonMovies" || category === "cartoonSeries") {
    return record.kidsApproved === true;
  }
  return true;
}

export function createContext(rows) {
  const context = {
    counts: { movies: 0, tv: 0, anime: 0, cartoonMovies: 0, cartoonSeries: 0 },
    upcomingCounts: { movies: 0, tv: 0, anime: 0, cartoonMovies: 0, cartoonSeries: 0 },
    ids: {
      movies: new Set(), tv: new Set(), anime: new Set(),
      cartoonMovies: new Set(), cartoonSeries: new Set()
    },
    titleKeys: new Set(),
    records: {
      movies: [], tv: [], anime: [], cartoonMovies: [], cartoonSeries: [], cartoonEpisodes: []
    },
    episodeKeys: new Set()
  };
  const add = (items, category, dateField, idField) => {
    for (const item of items) {
      const id = String(item?.[idField] ?? "");
      if (id) context.ids[category].add(id);
      const year = yearOf(item, dateField);
      if (!categoryEligible(item, year, category)) continue;
      const keys = [item.title, item.originalTitle, item.titleEnglish]
        .map((title) => titleYearKey(title, year)).filter(Boolean);
      if (keys.some((key) => context.titleKeys.has(key))) continue;
      context.counts[category] += 1;
      if (isUpcomingCatalogRecord(item, year, dateField)) context.upcomingCounts[category] += 1;
      for (const key of keys) context.titleKeys.add(key);
    }
  };
  add(rows.movies, "movies", "releaseDate", "imdbId");
  add(rows.tv, "tv", "firstAirDate", "tmdbId");
  add(rows.anime, "anime", "airedFrom", "malId");
  add(rows.cartoonMovies, "cartoonMovies", "releaseDate", "tmdbId");
  add(rows.cartoonSeries, "cartoonSeries", "firstAirDate", "tmdbId");
  for (const item of rows.cartoonEpisodes) {
    context.episodeKeys.add(item.seriesTmdbId + ":" + item.seasonNumber + ":" + item.episodeNumber);
  }
  return context;
}

function idConflict(context, category, id) {
  if (category === "tv" || category === "cartoonSeries") {
    return context.ids.tv.has(id) || context.ids.cartoonSeries.has(id);
  }
  return context.ids[category].has(id);
}

export function acceptRecord(context, category, record, year, dateField, idField) {
  const id = String(record?.[idField] ?? "");
  if (!id || !categoryEligible(record, year, category) ||
      idConflict(context, category, id)) return false;
  const regularNeed = Math.max(0, GLOBAL_CATALOG_TARGETS[category] - context.counts[category]);
  const upcomingNeed = Math.max(0, GLOBAL_CATALOG_UPCOMING_TARGETS[category] - context.upcomingCounts[category]);
  if (!regularNeed && upcomingNeed && !isUpcomingCatalogRecord(record, year, dateField)) return false;
  if (category === "cartoonMovies" && record.imdbId &&
      context.ids.movies.has(String(record.imdbId).toLowerCase())) return false;
  const titleNames = [record.title, record.originalTitle, record.titleEnglish].filter(Boolean);
  if (titleNames.some((title) => context.titleKeys.has(titleYearKey(title, year)))) return false;

  context.ids[category].add(id);
  if (category === "tv" || category === "cartoonSeries") {
    context.ids.tv.add(id);
    context.ids.cartoonSeries.add(id);
  }
  for (const title of titleNames) {
    const key = titleYearKey(title, year);
    if (key) context.titleKeys.add(key);
  }
  context.records[category].push(record);
  context.counts[category] += 1;
  if (isUpcomingCatalogRecord(record, year, dateField)) context.upcomingCounts[category] += 1;
  return true;
}

export function remaining(context, category) {
  const regularNeed = Math.max(0, GLOBAL_CATALOG_TARGETS[category] - context.counts[category]);
  const upcomingNeed = Math.max(0, GLOBAL_CATALOG_UPCOMING_TARGETS[category] - context.upcomingCounts[category]);
  return Math.max(regularNeed, upcomingNeed);
}

async function readExistingRows() {
  const [movies, tv, anime, cartoonMovies, cartoonSeries, cartoonEpisodes] = await Promise.all([
    Movie.find({}).select("imdbId title originalTitle releaseYear releaseDate originalLanguage productionCountries genres keywords overview adult").lean(),
    TvSeries.find({}).select("tmdbId title originalTitle releaseYear firstAirDate originalLanguage country genres keywords overview adult").lean(),
    AnimeSeries.find({}).select("malId title titleEnglish titleJapanese releaseYear airedFrom genres themes anilistTags synopsis").lean(),
    CartoonMovie.find({}).select("tmdbId title originalTitle releaseYear releaseDate originalLanguage country genres keywords overview kidsApproved").lean(),
    CartoonSeries.find({}).select("tmdbId title originalTitle releaseYear firstAirDate originalLanguage country genres keywords overview kidsApproved").lean(),
    CartoonEpisode.find({}).select("seriesTmdbId seasonNumber episodeNumber").lean()
  ]);
  return { movies, tv, anime, cartoonMovies, cartoonSeries, cartoonEpisodes };
}

function stageOfflineCatalog(context) {
  const offline = prepareOfflineCatalog();
  for (const record of offline.movie.records) {
    if (remaining(context, "movies")) {
      acceptRecord(context, "movies", record, yearOf(record, "releaseDate"), "releaseDate", "imdbId");
    }
  }
  for (const record of offline.tv.records) {
    if (remaining(context, "tv")) {
      acceptRecord(context, "tv", record, yearOf(record, "firstAirDate"), "firstAirDate", "tmdbId");
    }
  }
  for (const record of offline.anime.records) {
    if (remaining(context, "anime")) {
      acceptRecord(context, "anime", record, yearOf(record, "airedFrom"), "airedFrom", "malId");
    }
  }
  return {
    offlineMovies: context.records.movies.length,
    offlineTv: context.records.tv.length,
    offlineAnime: context.records.anime.length
  };
}

async function processMovieCandidates(candidates, context) {
  let cursor = 0;
  const worker = async () => {
    while (cursor < candidates.length && (remaining(context, "movies") || remaining(context, "cartoonMovies"))) {
      const candidate = candidates[cursor++];
      try {
        const details = await loadMovieDetails(candidate);
        if (!details) continue;
        if (isJapaneseAnimation(details, genreNames(details))) continue;
        const cartoon = mapCartoonMovie(details, candidate);
        if (cartoon) {
          if (remaining(context, "cartoonMovies")) {
            acceptRecord(context, "cartoonMovies", cartoon, cartoon.releaseYear, "releaseDate", "tmdbId");
          }
          continue;
        }
        if (!remaining(context, "movies")) continue;
        const movie = mapMovie(details, candidate);
        if (movie) acceptRecord(context, "movies", movie, movie.releaseYear, "releaseDate", "imdbId");
      } catch (error) {
        console.warn("Movie candidate " + candidate.id + " skipped:", error?.message || error);
      }
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
}

async function processTvCandidates(candidates, context) {
  let cursor = 0;
  const worker = async () => {
    while (cursor < candidates.length && (remaining(context, "tv") || remaining(context, "cartoonSeries"))) {
      const candidate = candidates[cursor++];
      try {
        const details = await loadTvDetails(candidate);
        if (!details) continue;
        const seasons = (await loadTvSeasons(details)).filter((season) => season && season.episodes.length > 0);
        const mapped = mapTvSeries(details, candidate, seasons);
        if (!mapped) continue;
        if (mapped.kind === "cartoonSeries") {
          if (remaining(context, "cartoonSeries") &&
              acceptRecord(context, "cartoonSeries", mapped.record, mapped.record.releaseYear, "firstAirDate", "tmdbId")) {
            for (const episode of mapped.episodes) {
              const key = episode.seriesTmdbId + ":" + episode.seasonNumber + ":" + episode.episodeNumber;
              if (!context.episodeKeys.has(key)) {
                context.episodeKeys.add(key);
                context.records.cartoonEpisodes.push(episode);
              }
            }
          }
        } else if (remaining(context, "tv")) {
          acceptRecord(context, "tv", mapped.record, mapped.record.releaseYear, "firstAirDate", "tmdbId");
        }
      } catch (error) {
        console.warn("TV candidate " + candidate.id + " skipped:", error?.message || error);
      }
    }
  };
  await Promise.all(Array.from({ length: 3 }, worker));
}

async function processAnimeCandidates(candidates, context) {
  let cursor = 0;
  const worker = async () => {
    while (cursor < candidates.length && remaining(context, "anime")) {
      const candidate = candidates[cursor++];
      try {
        const anime = mapAniListAnime(candidate);
        if (anime) acceptRecord(context, "anime", anime, anime.releaseYear, "airedFrom", "malId");
      } catch (error) {
        console.warn("Anime candidate skipped:", error?.message || error);
      }
    }
  };
  await Promise.all(Array.from({ length: 3 }, worker));
}

async function insertInBatches(Model, records, label) {
  let inserted = 0;
  let duplicates = 0;
  let rejected = 0;
  for (let offset = 0; offset < records.length; offset += 100) {
    const batch = records.slice(offset, offset + 100);
    if (!batch.length) continue;
    try {
      await Model.insertMany(batch, { ordered: false });
      inserted += batch.length;
    } catch (error) {
      const writeErrors = error.writeErrors || error.result?.writeErrors || [];
      if (!writeErrors.length) throw error;
      const duplicateErrors = writeErrors.filter((item) =>
        Number(item.code || item.err?.code) === 11000
      );
      const invalidErrors = writeErrors.filter((item) =>
        Number(item.code || item.err?.code) !== 11000
      );
      duplicates += duplicateErrors.length;
      rejected += invalidErrors.length;
      const knownInserted = Array.isArray(error.insertedDocs)
        ? error.insertedDocs.length
        : Math.max(0, batch.length - writeErrors.length);
      inserted += knownInserted;
      if (invalidErrors.length) {
        console.warn(label + ": MongoDB rejected " + invalidErrors.length +
          " candidate document(s); successful insertions were kept and will be re-counted.");
      }
    }
  }
  const total = await Model.countDocuments();
  console.log(label + ": " + inserted + " inserted; " + duplicates +
    " concurrent duplicate(s) skipped; " + rejected + " rejected; " + total + " total.");
  return { inserted, duplicates, rejected, total };
}

function combineWriteSummary(previous, next) {
  if (!previous) return next;
  return {
    inserted: previous.inserted + next.inserted,
    duplicates: previous.duplicates + next.duplicates,
    rejected: (previous.rejected || 0) + (next.rejected || 0),
    total: next.total
  };
}

async function persistMoviePhase(context, summary) {
  summary.movies = combineWriteSummary(
    summary.movies,
    await insertInBatches(Movie, context.records.movies.splice(0), "Movies")
  );
  summary.cartoonMovies = combineWriteSummary(
    summary.cartoonMovies,
    await insertInBatches(CartoonMovie, context.records.cartoonMovies.splice(0), "Cartoon Movies")
  );
}

async function persistTvPhase(context, summary, existingCartoonSeriesIds) {
  summary.tv = combineWriteSummary(
    summary.tv,
    await insertInBatches(TvSeries, context.records.tv.splice(0), "TV")
  );
  const series = context.records.cartoonSeries.splice(0);
  summary.cartoonSeries = combineWriteSummary(
    summary.cartoonSeries,
    await insertInBatches(CartoonSeries, series, "Cartoon TV")
  );
  const candidateSeriesIds = series.map((record) => Number(record.tmdbId))
    .filter((id) => !existingCartoonSeriesIds.has(id));
  const savedSeries = candidateSeriesIds.length
    ? await CartoonSeries.find({ tmdbId: { $in: candidateSeriesIds } }).select("tmdbId").lean()
    : [];
  const savedSeriesIds = new Set(savedSeries.map((record) => Number(record.tmdbId)));
  const episodesForNewSeries = context.records.cartoonEpisodes.splice(0).filter((episode) =>
    savedSeriesIds.has(Number(episode.seriesTmdbId))
  );
  const existingEpisodes = episodesForNewSeries.length
    ? await CartoonEpisode.find({ seriesTmdbId: { $in: [...savedSeriesIds] } })
      .select("seriesTmdbId seasonNumber episodeNumber").lean()
    : [];
  const episodeKeys = new Set(existingEpisodes.map((item) =>
    item.seriesTmdbId + ":" + item.seasonNumber + ":" + item.episodeNumber
  ));
  const newEpisodes = episodesForNewSeries.filter((episode) => {
    const key = episode.seriesTmdbId + ":" + episode.seasonNumber + ":" + episode.episodeNumber;
    if (episodeKeys.has(key)) return false;
    episodeKeys.add(key);
    return true;
  });
  summary.cartoonEpisodes = combineWriteSummary(
    summary.cartoonEpisodes,
    await insertInBatches(CartoonEpisode, newEpisodes, "Cartoon Episodes")
  );
}

async function persistAnimePhase(context, summary) {
  summary.anime = combineWriteSummary(
    summary.anime,
    await insertInBatches(AnimeSeries, context.records.anime.splice(0), "Anime")
  );
}

async function persistPrepared(context, existingCartoonSeriesIds) {
  const summary = {};
  await persistMoviePhase(context, summary);
  await persistTvPhase(context, summary, existingCartoonSeriesIds);
  await persistAnimePhase(context, summary);
  return summary;
}

async function keylessTvmazeJson(key, url) {
  const cacheKey = "keyless-tvmaze:" + key;
  if (!REFRESH_CACHE) {
    try {
      return JSON.parse(await readFile(cacheFile(cacheKey), "utf8"));
    } catch {}
  }
  const wait = Math.max(0, nextKeylessTvmazeRequestAt - Date.now());
  if (wait) await sleep(wait);
  nextKeylessTvmazeRequestAt = Date.now() + KEYLESS_TVMAZE_INTERVAL_MS;
  return fetchCachedJson(cacheKey, url, {
    headers: { "User-Agent": USER_AGENT }
  });
}

function keylessTvShowCandidate(show) {
  if (!show?.id || !String(show.name || "").trim()) return null;
  const firstAirDate = String(show.premiered || "").slice(0, 10);
  const year = Number(firstAirDate.slice(0, 4));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstAirDate) || !isAllowedCatalogYear(year)) return null;
  const imdbId = String(show.externals?.imdb || "").trim().toLowerCase();
  if (!/^tt\d{5,12}$/.test(imdbId)) return null;
  const genres = nameList(show.genres, 30);
  const language = String(show.language || "").trim();
  const countryCode = String(show.network?.country?.code || show.webChannel?.country?.code || "").toUpperCase();
  const countryName = String(show.network?.country?.name || show.webChannel?.country?.name || "").trim();
  if (isIndianOrigin({ originalLanguage: language, productionCountries: [countryCode, countryName] })) return null;
  const animation = String(show.type || "").toLowerCase() === "animation" || genres.some((genre) => normalizeCatalogText(genre) === "animation");
  if (animation && (
    normalizeCatalogText(language) === "japanese" ||
    countryCode === "JP"
  )) return null;
  const overview = cleanText(show.summary, 5000);
  if (isDisallowedCatalogContent({ title: show.name, overview, genres }) ||
      !hasPreferredCatalogGenre(genres)) return null;
  return {
    show,
    showId: Number(show.id),
    imdbId,
    title: cleanText(show.name, 240),
    firstAirDate,
    year,
    genres
  };
}

async function discoverKeylessTvShows(needed) {
  const candidates = new Map();
  const addRows = (rows) => {
    for (const item of Array.isArray(rows) ? rows : []) {
      const show = item?.show || item;
      const candidate = keylessTvShowCandidate(show);
      if (candidate) candidates.set(candidate.showId, candidate);
    }
  };
  const terms = [
    "romance tv series", "fantasy tv series", "science fiction tv series",
    "mystery tv series", "thriller tv series", "comedy tv series",
    "drama tv series", "adventure tv series", "crime tv series",
    "2024 tv series", "2025 tv series", "2026 tv series", "2027 tv series"
  ];
  for (const term of terms) {
    try {
      const payload = await keylessTvmazeJson(
        "search-" + term,
        TVMAZE_API + "/search/shows?q=" + encodeURIComponent(term)
      );
      addRows(payload);
    } catch (error) {
      console.warn("Keyless TVmaze search skipped:", term, error?.message || error);
    }
  }

  const candidateTarget = Math.min(
    KEYLESS_TV_CANDIDATE_LIMIT,
    Math.max(300, Math.max(0, needed) * 5)
  );
  for (let page = 0; page < KEYLESS_TV_MAX_PAGES && candidates.size < candidateTarget; page += 1) {
    try {
      const rows = await keylessTvmazeJson(
        "shows-page-" + page,
        TVMAZE_API + "/shows?page=" + page
      );
      if (!Array.isArray(rows) || !rows.length) break;
      addRows(rows);
      if (rows.length < 200) break;
    } catch (error) {
      console.warn("Keyless TVmaze discovery stopped on page " + page + ":", error?.message || error);
      break;
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  return [...candidates.values()].sort((a, b) =>
    Number(b.firstAirDate > today) - Number(a.firstAirDate > today) ||
    Number(b.show.weight || 0) - Number(a.show.weight || 0) ||
    Number(b.show.rating?.average || 0) - Number(a.show.rating?.average || 0) ||
    b.year - a.year
  );
}

async function resolveKeylessTvTmdbIds(imdbIds) {
  const ids = [...new Set(imdbIds.map((value) => String(value || "").toLowerCase())
    .filter((value) => /^tt\d{5,12}$/.test(value)))];
  const output = new Map();
  for (let offset = 0; offset < ids.length; offset += 25) {
    const batch = ids.slice(offset, offset + 25);
    const values = batch.map((id) => '"' + id + '"').join(" ");
    const query = "SELECT ?imdb ?tmdb WHERE { VALUES ?imdb { " + values +
      " } ?item wdt:P345 ?imdb; wdt:P4983 ?tmdb. }";
    const url = WIKIDATA_API + "?query=" + encodeURIComponent(query) + "&format=json";
    try {
      const payload = await fetchCachedJson("keyless-tv-wikidata:" + batch.join("-"), url, {
        headers: { Accept: "application/sparql-results+json" }
      });
      for (const binding of payload?.results?.bindings || []) {
        const imdbId = String(binding?.imdb?.value || "").toLowerCase();
        const tmdbId = Number(binding?.tmdb?.value);
        if (/^tt\d{5,12}$/.test(imdbId) && Number.isSafeInteger(tmdbId) && tmdbId > 0) {
          output.set(imdbId, tmdbId);
        }
      }
    } catch (error) {
      console.warn("Keyless TV Wikidata lookup skipped:", error?.message || error);
    }
    if (offset + 25 < ids.length) await sleep(250);
  }
  return output;
}

async function fetchKeylessTvCinemetaMeta(imdbId) {
  const url = CINEMETA_API + "/meta/series/" + encodeURIComponent(imdbId) + ".json";
  const payload = await fetchCachedJson("keyless-tv-cinemeta:" + imdbId, url);
  return payload?.meta && typeof payload.meta === "object" ? payload.meta : null;
}

async function resolveKeylessTvStreamxId(imdbId) {
  const url = STREAMX_API + "/meta/series/" + encodeURIComponent(imdbId) + "?enrich=0";
  try {
    const payload = await fetchCachedJson("keyless-tv-streamx:" + imdbId, url);
    const id = Number(payload?.meta?.externalIds?.tmdb || payload?.externalIds?.tmdb);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

async function discoverAndStageKeylessTv(context) {
  const needed = remaining(context, "tv");
  if (!needed) return { candidates: 0, linked: 0, accepted: 0 };
  console.log("\nDiscovering keyless TV series through TVmaze, Cinemeta and public IMDb/TMDB crosswalks…");
  const candidates = await discoverKeylessTvShows(needed);
  console.log("Keyless TV candidates with verified IMDb IDs:", candidates.length);
  const metaRows = await mapLimit(candidates, 10, async (candidate) => {
    try {
      const meta = await fetchKeylessTvCinemetaMeta(candidate.imdbId);
      return {
        ...candidate,
        meta,
        tmdbId: Number(meta?.moviedb_id || meta?.tmdbId || meta?.tmdb_id) || null
      };
    } catch {
      return { ...candidate, meta: null, tmdbId: null };
    }
  });
  const unresolved = metaRows.filter((item) => !item.tmdbId);
  const wikidata = await resolveKeylessTvTmdbIds(unresolved.map((item) => item.imdbId));
  for (const item of metaRows) {
    if (!item.tmdbId && wikidata.has(item.imdbId)) item.tmdbId = wikidata.get(item.imdbId);
  }
  const streamxCandidates = metaRows.filter((item) => !item.tmdbId).slice(0, 500);
  const streamxRows = await mapLimit(streamxCandidates, 8, async (item) => ({
    imdbId: item.imdbId,
    tmdbId: await resolveKeylessTvStreamxId(item.imdbId)
  }));
  const streamx = new Map(streamxRows.filter((item) => item.tmdbId)
    .map((item) => [item.imdbId, item.tmdbId]));
  for (const item of metaRows) {
    if (!item.tmdbId && streamx.has(item.imdbId)) item.tmdbId = streamx.get(item.imdbId);
  }

  const today = new Date().toISOString().slice(0, 10);
  const linked = [...new Map(metaRows.filter((item) => Number.isSafeInteger(Number(item.tmdbId)) && Number(item.tmdbId) > 0)
    .map((item) => [Number(item.tmdbId), item])).values()]
    .filter((item) => !context.ids.tv.has(String(item.tmdbId)))
    .sort((a, b) =>
      Number(String(b.firstAirDate || "") > today) - Number(String(a.firstAirDate || "") > today) ||
      Number(b.show.weight || 0) - Number(a.show.weight || 0)
    );
  console.log("Keyless TV candidates with TMDB crosswalk:", linked.length);

  let cursor = 0;
  const before = context.counts.tv;
  const worker = async () => {
    while (remaining(context, "tv") > 0) {
      const index = cursor++;
      if (index >= linked.length) return;
      const candidate = linked[index];
      try {
        const detail = await keylessTvmazeJson(
          "show-detail-" + candidate.showId,
          TVMAZE_API + "/shows/" + candidate.showId + "?embed=episodes"
        );
        if (!detail) continue;
        const meta = candidate.meta || {};
        const combinedGenres = [...new Set([
          ...candidate.genres,
          ...nameList(meta.genres, 30)
        ])];
        const metaCountry = Array.isArray(meta.country) ? meta.country : [meta.country].filter(Boolean);
        if (meta.adult === true ||
            isIndianOrigin({
              originalLanguage: meta.language || detail.language,
              productionCountries: [...metaCountry, detail.network?.country?.code, detail.network?.country?.name]
            }) ||
            isDisallowedCatalogContent({
              title: candidate.title,
              originalTitle: meta.original_name || meta.originalTitle,
              overview: cleanText(meta.description || detail.summary, 5000),
              genres: combinedGenres,
              keywords: [...nameList(meta.tags, 50), ...nameList(meta.keywords, 50)]
            })) continue;
        const tvmazeSummary = cleanText(detail.summary || "", 5000);
        const cinemetaSummary = cleanText(meta.description || "", 5000);
        const enrichedDetail = {
          ...detail,
          genres: combinedGenres,
          summary: tvmazeSummary.length >= 80 ? detail.summary : (cinemetaSummary.length >= 80 ? meta.description : (detail.summary || meta.description || ""))
        };
        const candidateData = {
          tmdbId: Number(candidate.tmdbId),
          title: candidate.title,
          firstAirDate: candidate.firstAirDate,
          posterUrl: detail.image?.original || detail.image?.medium ||
            meta.poster || meta.background || null,
          backdropUrl: meta.background || meta.backdrop || null,
          genres: combinedGenres,
          creators: []
        };
        const record = mapTvmazeShow(enrichedDetail, candidateData);
        if (!record) continue;
        const year = yearOf(record, "firstAirDate");
        if (!categoryEligible(record, year, "tv")) continue;
        validateTvSeriesRecord(record);
        if (acceptRecord(context, "tv", record, year, "firstAirDate", "tmdbId")) {
          console.log("  + " + record.title + " (" + year + ") · TMDB " + record.tmdbId);
        }
      } catch (error) {
        console.warn("Keyless TV candidate " + candidate.imdbId + " skipped:", error?.message || error);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  const accepted = context.counts.tv - before;
  console.log("Keyless TV accepted:", accepted, "; remaining:", remaining(context, "tv"));
  return { candidates: candidates.length, linked: linked.length, accepted };
}

export async function seedGlobalCatalog() {
  if (!process.env.MONGODB_URI || !process.env.MONGODB_DB_NAME) {
    throw new Error("Set MONGODB_URI and MONGODB_DB_NAME in .env before running this seed.");
  }
  const tmdbEnabled = hasTmdbCredentials();
  if (!tmdbEnabled) {
    console.warn("TMDB credentials not configured. Continuing with keyless discovery.");
    console.warn("The seed will use Cinemeta + IMDb/TMDB crosswalks, TVmaze + public crosswalks, AniList and keyless cartoon discovery.");
  }
  await mkdir(CACHE_DIR, { recursive: true });
  await connectDatabase();

  const existingRows = await readExistingRows();
  const existingContext = createContext(existingRows);
  const existingCartoonSeriesIds = new Set(existingRows.cartoonSeries.map((row) => Number(row.tmdbId)));
  let context = createContext(existingRows);
  const offlineSummary = stageOfflineCatalog(context);

  console.log("\nSitula Global Catalogue Seed");
  console.log("Target:", GLOBAL_CATALOG_TOTAL_TARGET, "eligible records across Movies, TV, Anime and Cartoons.");
  console.log("Release window:", GLOBAL_CATALOG_YEAR_START + "–" + GLOBAL_CATALOG_YEAR_END + "; future-dated 2027 titles are tagged Upcoming.");
  console.log("Existing eligible records:", JSON.stringify(existingContext.counts));
  console.log("After validated offline packs:", JSON.stringify(context.counts));

  const incrementalInserted = {};
  const incrementalWrites = !STRICT && !DRY_RUN;
  if (incrementalWrites) {
    // Write validated local packs before potentially slow third-party discovery.
    await persistMoviePhase(context, incrementalInserted);
    await persistTvPhase(context, incrementalInserted, existingCartoonSeriesIds);
    await persistAnimePhase(context, incrementalInserted);
  }

  const movieNeeded = remaining(context, "movies") || remaining(context, "cartoonMovies");
  if (movieNeeded && tmdbEnabled) {
    for (let firstPage = 1; firstPage <= MAX_DISCOVERY_PAGES &&
        (remaining(context, "movies") || remaining(context, "cartoonMovies")); firstPage += DISCOVERY_PAGES) {
      try {
        const candidates = await discoverTmdb("movie", firstPage);
        await processMovieCandidates(candidates, context);
      } catch (error) {
        console.warn("TMDB Movie discovery stopped on page " + firstPage + "; keeping all validated records:", error?.message || error);
        break;
      }
    }
  } else if (movieNeeded) {
    console.log("TMDB is keyless; the global seed will supplement Movies and Cartoons from public metadata crosswalks.");
  }

  const movieNeedAfterTmdb = remaining(context, "movies");
  if (movieNeedAfterTmdb > 0) {
    try {
      const moviePrep = await seedMovieAdditions({
        targetNewRecords: Math.max(40, Math.min(180, movieNeedAfterTmdb * 4)),
        yearStart: GLOBAL_CATALOG_YEAR_START,
        yearEnd: GLOBAL_CATALOG_YEAR_END,
        requireTmdbId: true,
        prepareOnly: true,
        allowPartial: true
      });
      let accepted = 0;
      for (const record of moviePrep.preparedRecords || []) {
        const year = yearOf(record, "releaseDate");
        if (acceptRecord(context, "movies", record, year, "releaseDate", "imdbId")) accepted += 1;
      }
      console.log("Keyless Cinemeta Movie records prepared:", moviePrep.prepared || 0,
        "; accepted into global quotas:", accepted, "; remaining:", remaining(context, "movies"));
    } catch (error) {
      console.warn("Keyless Movie discovery could not complete; validated existing records are kept:", error?.message || error);
    }
  }
  if (incrementalWrites) await persistMoviePhase(context, incrementalInserted);

  const tvNeeded = remaining(context, "tv") || remaining(context, "cartoonSeries");
  if (tvNeeded && tmdbEnabled) {
    for (let firstPage = 1; firstPage <= MAX_DISCOVERY_PAGES &&
        (remaining(context, "tv") || remaining(context, "cartoonSeries")); firstPage += DISCOVERY_PAGES) {
      try {
        const candidates = await discoverTmdb("tv", firstPage);
        await processTvCandidates(candidates, context);
      } catch (error) {
        console.warn("TMDB TV discovery stopped on page " + firstPage + "; keeping all validated records:", error?.message || error);
        break;
      }
    }
  } else if (tvNeeded) {
    console.log("TMDB is keyless; the global seed will discover TV from TVmaze and public IMDb/TMDB crosswalks.");
  }
  if (remaining(context, "tv") > 0) {
    try {
      await discoverAndStageKeylessTv(context);
    } catch (error) {
      console.warn("Keyless TV discovery stopped; validated records are kept:", error?.message || error);
    }
  }
  if (incrementalWrites) {
    await persistTvPhase(context, incrementalInserted, existingCartoonSeriesIds);
  }

  if (remaining(context, "anime")) {
    for (let page = 1; page <= MAX_ANILIST_PAGES && remaining(context, "anime"); page += 1) {
      const candidates = await discoverAnime(page);
      await processAnimeCandidates(candidates, context);
    }
  }
  if (incrementalWrites) await persistAnimePhase(context, incrementalInserted);

  const cartoonMovieNeed = remaining(context, "cartoonMovies");
  const cartoonSeriesNeed = remaining(context, "cartoonSeries");
  let cartoonSeedAttempted = false;
  if (!STRICT && !DRY_RUN && (cartoonMovieNeed > 0 || cartoonSeriesNeed > 0)) {
    cartoonSeedAttempted = true;
    try {
      await seedCartoonCatalog({
        targetMovies: cartoonMovieNeed,
        targetSeries: cartoonSeriesNeed,
        yearStart: GLOBAL_CATALOG_YEAR_START,
        yearEnd: GLOBAL_CATALOG_YEAR_END,
        targetCandidates: Math.min(1000, Math.max(250, Math.max(cartoonMovieNeed, cartoonSeriesNeed) * 5)),
        maxPages: 40
      });
    } catch (error) {
      console.warn("Keyless Cartoon discovery stopped; any successful insertions will be kept and counted:", error?.message || error);
    }
  }
  if (incrementalWrites && cartoonSeedAttempted) {
    const [cartoonMovieTotal, cartoonSeriesTotal, cartoonEpisodeTotal] = await Promise.all([
      CartoonMovie.countDocuments(),
      CartoonSeries.countDocuments(),
      CartoonEpisode.countDocuments()
    ]);
    // Re-count actual database totals so partial unordered inserts are never reported as failed
    // merely because another document in the batch was rejected or duplicated.
    incrementalInserted.cartoonMovies = {
      inserted: Math.max(0, cartoonMovieTotal - existingRows.cartoonMovies.length),
      duplicates: 0,
      total: cartoonMovieTotal
    };
    incrementalInserted.cartoonSeries = {
      inserted: Math.max(0, cartoonSeriesTotal - existingRows.cartoonSeries.length),
      duplicates: 0,
      total: cartoonSeriesTotal
    };
    incrementalInserted.cartoonEpisodes = {
      inserted: Math.max(0, cartoonEpisodeTotal - existingRows.cartoonEpisodes.length),
      duplicates: 0,
      total: cartoonEpisodeTotal
    };
    context = createContext(await readExistingRows());
  }

  const prepared = {
    movies: context.counts.movies - existingContext.counts.movies,
    tv: context.counts.tv - existingContext.counts.tv,
    anime: context.counts.anime - existingContext.counts.anime,
    cartoonMovies: context.counts.cartoonMovies - existingContext.counts.cartoonMovies,
    cartoonSeries: context.counts.cartoonSeries - existingContext.counts.cartoonSeries,
    cartoonEpisodes: 0
  };
  const shortfalls = Object.keys(GLOBAL_CATALOG_TARGETS).flatMap((kind) => {
    const totalRequired = Math.max(0, GLOBAL_CATALOG_TARGETS[kind] - context.counts[kind]);
    const upcomingRequired = Math.max(0,
      GLOBAL_CATALOG_UPCOMING_TARGETS[kind] - context.upcomingCounts[kind]
    );
    return [
      ...(totalRequired ? [{ kind, requirement: "category-total", required: totalRequired, prepared: prepared[kind] }] : []),
      ...(upcomingRequired ? [{
        kind, requirement: "2027-upcoming", required: upcomingRequired,
        prepared: Math.max(0, context.upcomingCounts[kind] - existingContext.upcomingCounts[kind])
      }] : [])
    ];
  });

  console.log("Validated offline contribution:", JSON.stringify(offlineSummary));
  console.log("Prepared new records:", JSON.stringify(prepared));
  if (shortfalls.length) {
    console.warn("Public catalogues did not provide enough validated records for every quota:", JSON.stringify(shortfalls));
    if (STRICT) {
      throw new Error("Strict preflight incomplete. No database records were written. Re-run later to use cached metadata and continue discovery.");
    }
    process.exitCode = 2;
    console.warn(DRY_RUN
      ? "DRY RUN: quotas are incomplete; no database records were written."
      : "Partial seed saved every validated record available. Exit code 2 means one or more catalogue quotas still need records; re-run after public sources have refreshed.");
  }
  if (DRY_RUN) {
    console.log("DRY RUN: database was not changed.");
    return { dryRun: true, existing: existingContext.counts, prepared, shortfalls };
  }

  const inserted = incrementalWrites
    ? incrementalInserted
    : await persistPrepared(context, existingCartoonSeriesIds);
  const finalContext = createContext(await readExistingRows());
  const qualifiedTotal = Object.values(finalContext.counts).reduce((sum, value) => sum + value, 0);
  const summary = {
    inserted,
    counts: finalContext.counts,
    upcomingCounts: finalContext.upcomingCounts,
    upcomingTargets: GLOBAL_CATALOG_UPCOMING_TARGETS,
    qualifiedTotal,
    target: GLOBAL_CATALOG_TOTAL_TARGET,
    shortfalls
  };
  await writeFile(
    resolve(process.cwd(), "data", "global-catalog-seed-report.json"),
    JSON.stringify(summary, null, 2) + "\n",
    "utf8"
  );
  console.log("\nGlobal catalogue seed summary:", JSON.stringify(summary, null, 2));
  if (qualifiedTotal < GLOBAL_CATALOG_TOTAL_TARGET) {
    console.warn("Current eligible total is " + qualifiedTotal + "/" + GLOBAL_CATALOG_TOTAL_TARGET +
      ". Re-run npm run seed:global to fill remaining categories from the local response cache.");
  }
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  seedGlobalCatalog()
    .catch((error) => {
      console.error("\nGlobal catalogue seed failed:", error?.message || error);
      console.error("Existing database records are never updated or deleted. Safe to rerun after fixing the issue.");
      process.exitCode = 1;
    })
    .finally(async () => {
      await mongoose.disconnect().catch(() => {});
    });
}
