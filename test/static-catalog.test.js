import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { STATIC_MOVIES } from "../data/movie-catalog.js";
import { STATIC_TV_SERIES } from "../data/tv-catalog.js";
import { MANUAL_ANIME_CATALOG } from "../data/anime-catalog.js";
import { NEW_ANIME_CATALOG } from "../data/anime-additions.js";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("bundled Movie and TV packs contain unique canonical IDs and artwork", () => {
  assert.equal(STATIC_MOVIES.length, 70);
  assert.equal(new Set(STATIC_MOVIES.map((item) => item.imdbId)).size, 70);
  assert.ok(STATIC_MOVIES.every((item) => /^tt\d{5,12}$/.test(item.imdbId) && item.posterUrl && item.title && item.runtime > 0));
  assert.equal(STATIC_TV_SERIES.length, 70);
  assert.equal(new Set(STATIC_TV_SERIES.map((item) => item.tmdbId)).size, 70);
  assert.ok(STATIC_TV_SERIES.every((item) => Number.isSafeInteger(item.tmdbId) && item.tmdbId > 0 && item.posterUrl && item.title));
});

test("the committed Anime packs preserve unique MAL identities and curated episode stills", () => {
  assert.ok(MANUAL_ANIME_CATALOG.length >= 80);
  assert.equal(new Set(MANUAL_ANIME_CATALOG.map((item) => item.malId)).size, MANUAL_ANIME_CATALOG.length);
  assert.ok(MANUAL_ANIME_CATALOG.every((item) => item.posterUrl && item.synopsis?.length > 80));
  assert.equal(NEW_ANIME_CATALOG.length, 201);
  assert.equal(new Set(NEW_ANIME_CATALOG.map((item) => item.malId)).size, 201);
  assert.ok(NEW_ANIME_CATALOG.every((item) => item.posterUrl && item.bannerUrl && item.episodeGuide.length >= 5));
});

test("AniList 178083 has one matching Tokyo Revengers catalogue record", () => {
  const matches = NEW_ANIME_CATALOG.filter((item) => Number(item.anilistId) === 178083);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].malId, 59088);
  assert.equal(matches[0].episodes, 13);
  assert.equal(matches[0].episodeGuide.length, 13);
});

test("Anime artwork cleanup remains dry-run by default", async () => {
  const audit = await read("../scripts/audit-anime-artwork.js");
  assert.match(audit, /process\.argv\.includes\("--apply"\)/);
  assert.match(audit, /if \(!apply\)/);
  assert.match(audit, /AnimeSeries\.deleteMany/);
  assert.doesNotMatch(audit, /Movie\.deleteMany|TvSeries\.deleteMany/);
});

test("the unified seed imports existing Anime packs insert-only and refreshes AniList metadata", async () => {
  const [catalogImport, runner, refresh, pkg] = await Promise.all([
    read("../scripts/catalog-import.js"), read("../scripts/seed.js"),
    read("../scripts/refresh-catalog-market-data.js"), read("../package.json")
  ]);
  const manifest = JSON.parse(pkg);
  assert.equal(manifest.scripts.seed, "node scripts/seed.js");
  assert.match(catalogImport, /NEW_ANIME_CATALOG/);
  assert.match(catalogImport, /MANUAL_ANIME_CATALOG/);
  assert.match(catalogImport, /\.insertMany\(pending/);
  assert.doesNotMatch(catalogImport, /bulkWrite|updateOne|findOneAndUpdate|\$set/);
  assert.match(runner, /seedOfflineCatalog/);
  assert.match(refresh, /graphql\.anilist\.co/);
});

test("Anime list APIs omit episode guides while the detail API can include them", async () => {
  const api = await read("../src/app.js");
  assert.match(api, /export function animeSeriesDto/);
  assert.match(api, /episodeGuide: Array\.isArray\(anime\.episodeGuide\)/);
  assert.match(api, /AnimeSeries\.find\(filter\)\.select\('-episodeGuide -relatedAnime'\)/);
});

test("the unified detail component uses episode guide data for TV, Anime and Cartoon series", async () => {
  const detail = await read("../app/components/new-title-detail.jsx");
  assert.match(detail, /episodeGuide/);
  assert.match(detail, /seasonOptions/);
  assert.match(detail, /selectedSeason/);
  assert.match(detail, /setEpisode/);
  assert.match(detail, /cartoon_tv/);
  assert.match(detail, /\/new\/player\/tv\//);
  assert.match(detail, /\/new\/player\/anime\//);
});

test("the /new application handles every catalogue detail and player route", async () => {
  const route = await read("../app/new/[[...view]]/page.jsx");
  for (const kind of ["movie", "tv", "anime", "cartoon_movie", "cartoon_tv"]) assert.ok(route.includes('"' + kind + '"'));
  assert.match(route, /NewTitleDetail/);
  assert.match(route, /MovieMediaPlayer/);
  assert.match(route, /SeriesMediaPlayer/);
  assert.match(route, /CartoonMediaPlayer/);
});
