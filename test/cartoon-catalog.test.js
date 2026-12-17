import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { shuffleCartoonCatalog } from "../src/cartoon-catalog.js";
import { buildCartoonSearchAlternatives } from "../src/cartoon-search.js";
import { getNewCatalogSources } from "../src/new-catalog-feed.js";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("mixed Cartoon catalogue shuffle is stable for pagination and changes with a new refresh seed", () => {
  const items = [
    { mediaType: "cartoon_movie", tmdbId: 1, title: "Movie 1" },
    { mediaType: "cartoon_tv", tmdbId: 1, title: "Series 1" },
    { mediaType: "cartoon_movie", tmdbId: 2, title: "Movie 2" },
    { mediaType: "cartoon_tv", tmdbId: 2, title: "Series 2" }
  ];
  const first = shuffleCartoonCatalog(items, "refresh-one");
  assert.deepEqual(shuffleCartoonCatalog(items, "refresh-one"), first);
  assert.notDeepEqual(shuffleCartoonCatalog(items, "refresh-two"), first);
  assert.equal(first.length, items.length);
  assert.equal(new Set(first.map((item) => item.mediaType + ":" + item.tmdbId)).size, items.length);
});

test("the active /new feed provides Cartoon Movies and Cartoon TV in normal and Kids modes", () => {
  const normal = getNewCatalogSources("home", false, 1, "normal");
  const kids = getNewCatalogSources("home", true, 1, "kids");
  assert.ok(normal.some((item) => item.kind === "cartoon_movie"));
  assert.ok(normal.some((item) => item.kind === "cartoon_tv"));
  assert.deepEqual(kids.map((item) => item.kind), ["cartoon_movie", "cartoon_tv"]);
  assert.ok(kids.every((item) => item.path.includes("kids")));
});

test("Cartoon TV player requests one endpoint for series, selected season and episode details", async () => {
  const [player, api] = await Promise.all([
    read("../app/components/cartoon-media-player.jsx"),
    read("../src/app.js")
  ]);
  assert.match(player, /\/api\/cartoons\/series\//);
  assert.match(player, /\/seasons\//);
  const start = api.indexOf("app.get('/api/cartoons/series/:tmdbId/seasons/:seasonNumber'");
  const end = api.indexOf("app.get('/api/cartoons/search/filters'", start);
  const route = api.slice(start, end);
  assert.match(route, /Promise\.all\(\[[\s\S]*?CartoonSeries\.findOne[\s\S]*?CartoonEpisode\.find/);
  assert.match(route, /item: cartoonSeriesDto\(series\)/);
});

test("Cartoon search matches partial titles, aliases and small typing mistakes safely", () => {
  const partial = buildCartoonSearchAlternatives("ider", ["title", "aliases"]);
  assert.ok(partial.some((condition) => condition.title?.test("Spider-Man")));
  assert.ok(partial.some((condition) => condition.aliases?.test("The Amazing Spider-Man")));
  const escaped = buildCartoonSearchAlternatives("A.B", ["title"]);
  assert.ok(escaped.some((condition) => condition.title?.test("A.B")));
  assert.equal(escaped.some((condition) => condition.title?.test("AXB")), false);
  assert.ok(buildCartoonSearchAlternatives("Mickdy", ["title"]).some((condition) => condition.title?.test("Mickey Mouse")));
});

test("Kids search API queries only approved Cartoon collections", async () => {
  const backend = await read("../src/app.js");
  const start = backend.indexOf("app.get('/api/cartoons/search'");
  const end = backend.indexOf("app.get('/api/movies/discover'", start);
  const route = backend.slice(start, end);
  assert.match(route, /findMatches\(CartoonMovie/);
  assert.match(route, /findMatches\(CartoonSeries/);
  assert.match(route, /approvedCartoonMovieFilter\(\)/);
  assert.match(route, /approvedCartoonSeriesFilter\(\)/);
  assert.doesNotMatch(route, /findMatches\(Movie|findMatches\(TvSeries/);
});

test("the current Cartoon catalogue uses the shared responsive /new card grid", async () => {
  const [app, css] = await Promise.all([
    read("../app/components/new-cinema-app.jsx"),
    read("../app/new-cinema.css")
  ]);
  assert.match(app, /cartoon_movie/);
  assert.match(app, /cartoon_tv/);
  assert.match(app, /new-catalog-grid/);
  assert.match(css, /\.new-catalog-grid/);
  assert.match(css, /@media \(max-width: 767px\)/);
});
