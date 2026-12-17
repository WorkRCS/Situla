import test from "node:test";
import assert from "node:assert/strict";
import {
  ANILIST_QUERY, GLOBAL_CATALOG_TARGETS, GLOBAL_CATALOG_UPCOMING_TARGETS,
  GLOBAL_CATALOG_TOTAL_TARGET, GLOBAL_CATALOG_YEAR_START, GLOBAL_CATALOG_YEAR_END,
  buildTmdbDiscoveryRequests, hasTmdbCredentials, isAllowedCatalogYear, isIndianOrigin,
  isDisallowedCatalogContent, hasPreferredCatalogGenre, titleYearKey,
  isFutureDate, isUpcomingCatalogRecord, mapAniListAnime, createContext, acceptRecord, remaining
} from "../scripts/seed-global-catalog.js";

test("the category quotas total 1,000 records", () => {
  assert.equal(Object.values(GLOBAL_CATALOG_TARGETS).reduce((a, b) => a + b, 0), 1000);
  assert.equal(GLOBAL_CATALOG_TOTAL_TARGET, 1000);
  assert.deepEqual(GLOBAL_CATALOG_TARGETS, { movies: 350, tv: 250, anime: 250, cartoonMovies: 75, cartoonSeries: 75 });
});

test("reserved 2027 records are added even when a category's regular total is already full", () => {
  assert.deepEqual(GLOBAL_CATALOG_UPCOMING_TARGETS, {
    movies: 10, tv: 10, anime: 10, cartoonMovies: 3, cartoonSeries: 3
  });
  const context = createContext({
    movies: [], tv: [], anime: [], cartoonMovies: [], cartoonSeries: [], cartoonEpisodes: []
  });
  context.counts.movies = GLOBAL_CATALOG_TARGETS.movies;
  assert.equal(remaining(context, "movies"), GLOBAL_CATALOG_UPCOMING_TARGETS.movies);
  const oldRecord = {
    imdbId: "tt1111111", title: "Older Film", genres: ["Romance"], adult: false
  };
  assert.equal(acceptRecord(context, "movies", oldRecord, 2026, "releaseDate", "imdbId"), false);
  const upcoming = {
    imdbId: "tt1111112", title: "Future Film", genres: ["Romance"], adult: false,
    releaseDate: "2027-07-01"
  };
  assert.equal(isUpcomingCatalogRecord(upcoming, 2027, "releaseDate"), true);
  assert.equal(acceptRecord(context, "movies", upcoming, 2027, "releaseDate", "imdbId"), true);
  assert.equal(context.upcomingCounts.movies, 1);
  assert.equal(remaining(context, "movies"), GLOBAL_CATALOG_UPCOMING_TARGETS.movies - 1);
});

test("release years are restricted to 2020 through 2027", () => {
  assert.equal(GLOBAL_CATALOG_YEAR_START, 2020);
  assert.equal(GLOBAL_CATALOG_YEAR_END, 2027);
  assert.equal(isAllowedCatalogYear("2019-12-31"), false);
  assert.equal(isAllowedCatalogYear("2020-01-01"), true);
  assert.equal(isAllowedCatalogYear(2026), true);
  assert.equal(isAllowedCatalogYear("2027-12-31"), true);
  assert.equal(isAllowedCatalogYear(2028), false);
});

test("TMDB credentials are optional and detected only when nonblank", () => {
  assert.equal(hasTmdbCredentials({}), false);
  assert.equal(hasTmdbCredentials({ TMDB_API_KEY: "" }), false);
  assert.equal(hasTmdbCredentials({ TMDB_READ_ACCESS_TOKEN: "   " }), false);
  assert.equal(hasTmdbCredentials({ TMDB_API_KEY: "public-key-configured" }), true);
  assert.equal(hasTmdbCredentials({ TMDB_READ_ACCESS_TOKEN: "read-token-configured" }), true);
  assert.equal(hasTmdbCredentials({ TMDB_ACCESS_TOKEN: "legacy-token-configured" }), true);
});

test("TMDB discovery requests filter by year, genre and requested page", () => {
  const requests = buildTmdbDiscoveryRequests("movie", 1, 2);
  assert.equal(requests.length, 24);
  assert.ok(requests.every((request) => request.page === 2));
  const future = requests.find((request) => request.year === 2027);
  assert.equal(future.params["primary_release_date.gte"], "2027-01-01");
  assert.equal(future.params["primary_release_date.lte"], "2027-12-31");
  const tv = buildTmdbDiscoveryRequests("tv", 1, 3).find((request) => request.year === 2024);
  assert.equal(tv.params["first_air_date.gte"], "2024-01-01");
  assert.equal(tv.params["first_air_date.lte"], "2024-12-31");
  assert.throws(() => buildTmdbDiscoveryRequests("anime"), /movie or tv/);
});

test("Indian-language and India-origin records are rejected", () => {
  assert.equal(isIndianOrigin({ originalLanguage: "hi" }), true);
  assert.equal(isIndianOrigin({ original_language: "ta" }), true);
  assert.equal(isIndianOrigin({ productionCountries: [{ iso_3166_1: "IN", name: "India" }] }), true);
  assert.equal(isIndianOrigin({ origin_country: ["IN"] }), true);
  assert.equal(isIndianOrigin({ originalLanguage: "ja", country: ["JP"] }), false);
  assert.equal(isIndianOrigin({ originalLanguage: "en", productionCountries: ["United States"] }), false);
});

test("war and propaganda metadata is excluded while requested genres are allowed", () => {
  assert.equal(isDisallowedCatalogContent({ genres: ["War"] }), true);
  assert.equal(isDisallowedCatalogContent({ keywords: ["propaganda"] }), true);
  assert.equal(isDisallowedCatalogContent({ keywords: ["War"] }), true);
  assert.equal(isDisallowedCatalogContent({ overview: "A military propaganda campaign." }), true);
  assert.equal(isDisallowedCatalogContent({ overview: "A story set during a war." }), true);
  assert.equal(isDisallowedCatalogContent({ genres: ["Romance"], overview: "A romantic comedy." }), false);
  for (const genre of ["Romance", "Horror", "Science Fiction", "Fantasy", "Mystery", "Thriller"]) {
    assert.equal(hasPreferredCatalogGenre([genre]), true);
  }
  assert.equal(hasPreferredCatalogGenre(["Documentary"]), false);
});

test("normalized title/year keys prevent cross-collection duplicates", () => {
  assert.equal(titleYearKey("Café: Love & Fate", 2024), titleYearKey("Cafe Love and Fate", 2024));
  assert.notEqual(titleYearKey("Same Title", 2024), titleYearKey("Same Title", 2025));
  const context = createContext({ movies: [], tv: [], anime: [], cartoonMovies: [], cartoonSeries: [], cartoonEpisodes: [] });
  const movie = { imdbId: "tt1234567", title: "A Unique Romantic Story", genres: ["Romance"], adult: false };
  assert.equal(acceptRecord(context, "movies", movie, 2024, "releaseDate", "imdbId"), true);
  assert.equal(acceptRecord(context, "movies", movie, 2024, "releaseDate", "imdbId"), false);
  assert.equal(acceptRecord(context, "cartoonMovies", {
    tmdbId: 12345, imdbId: "tt7654321", title: movie.title, genres: ["Animation", "Family"], kidsApproved: true
  }, 2024, "releaseDate", "tmdbId"), false);
});

test("AniList query is balanced and future 2027 anime is marked upcoming", () => {
  assert.equal((ANILIST_QUERY.match(/{/g) || []).length, (ANILIST_QUERY.match(/}/g) || []).length);
  assert.equal(isFutureDate("2027-03-01"), true);
  const mapped = mapAniListAnime({
    id: 101, idMal: 55501,
    title: { romaji: "A Future Romance", english: "A Future Romance", native: "未来" },
    description: "A detailed story about a traveller discovering new worlds and friendships.",
    startDate: { year: 2027, month: 4, day: 1 }, season: "SPRING", seasonYear: 2027,
    episodes: 12, duration: 24, averageScore: 80, popularity: 1000, status: "NOT_YET_RELEASED",
    format: "TV", countryOfOrigin: "JP",
    coverImage: { large: "https://example.com/poster.jpg" },
    bannerImage: "https://example.com/banner.jpg", genres: ["Romance", "Fantasy"],
    tags: [], studios: { nodes: [{ name: "Example Studio" }] }, siteUrl: "https://anilist.co/anime/101"
  });
  assert.equal(mapped.releaseYear, 2027);
  assert.equal(mapped.status, "NOT_YET_RELEASED");
  assert.equal(mapped.malUrl, "https://myanimelist.net/anime/55501");
  assert.equal(mapAniListAnime({ id: 102, idMal: 55502, isAdult: true, countryOfOrigin: "JP" }), null);
});

test("the npm seed command is wired and all database writes are insert-only", async () => {
  const { readFile } = await import("node:fs/promises");
  const script = await readFile(new URL("../scripts/seed-global-catalog.js", import.meta.url), "utf8");
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.scripts["seed:global"], "node scripts/seed-global-catalog.js");
  assert.match(script, /--dry-run/);
  assert.match(script, /--strict/);
  assert.match(script, /--refresh/);
  assert.match(script, /\.global-catalog-seed-cache/);
  assert.match(script, /Continuing with keyless discovery/);
  assert.doesNotMatch(script, /Set TMDB_API_KEY or TMDB_READ_ACCESS_TOKEN in \.env/);
  assert.match(script, /seedMovieAdditions/);
  assert.match(script, /discoverAndStageKeylessTv/);
  assert.match(script, /seedCartoonCatalog/);
  assert.match(script, /prepareOnly: true/);
  assert.match(script, /resolveKeylessTvTmdbIds/);
  assert.match(script, /process\.exitCode = 2/);
  assert.match(script, /Partial seed saved every validated record available/);
  assert.match(script, /Movie, context\.records\.movies\.splice\(0\)/);
  assert.match(script, /TvSeries, context\.records\.tv\.splice\(0\)/);
  assert.match(script, /AnimeSeries, context\.records\.anime\.splice\(0\)/);
  assert.match(script, /CartoonMovie, context\.records\.cartoonMovies\.splice\(0\)/);
  assert.doesNotMatch(script, /\.updateOne\(|findOneAndUpdate|deleteMany|replaceOne/);
});


test("keyless seed discovery covers Movies, TV and Cartoons without a TMDB credential", async () => {
  const { readFile } = await import("node:fs/promises");
  const script = await readFile(new URL("../scripts/seed-global-catalog.js", import.meta.url), "utf8");
  const movieImporter = await readFile(new URL("../scripts/cinemeta-movie-import.js", import.meta.url), "utf8");
  const cartoonImporter = await readFile(new URL("../scripts/seed-cartoons.js", import.meta.url), "utf8");
  assert.match(script, /seedMovieAdditions/);
  assert.match(script, /discoverAndStageKeylessTv/);
  assert.match(script, /seedCartoonCatalog/);
  assert.match(script, /resolveKeylessTvTmdbIds/);
  assert.match(script, /persistMoviePhase\(context, incrementalInserted\)/);
  assert.match(script, /persistTvPhase\(context, incrementalInserted/);
  assert.match(movieImporter, /prepareOnly === true/);
  assert.match(movieImporter, /resolveWikidataIds/);
  assert.match(movieImporter, /resolveStreamxId/);
  assert.match(cartoonImporter, /export async function seedCartoonCatalog\(options = \{\}\)/);
  assert.match(cartoonImporter, /export async function resolveWikidataIds/);
  assert.match(script, /async function insertInBatches/);
  assert.doesNotMatch(script, /\.updateOne\(|findOneAndUpdate|deleteMany|replaceOne/);
});
