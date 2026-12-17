import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { getNewCatalogSources } from "../src/new-catalog-feed.js";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the active app exposes a Kids Mode toggle backed by the server preference", async () => {
  const app = await read("../app/components/new-cinema-app.jsx");
  const api = await read("../src/app.js");
  assert.match(app, /new-kids-toggle/);
  assert.match(app, /aria-label="Kids Mode"/);
  assert.match(app, /aria-pressed=\{kidsMode\}/);
  assert.match(app, /\/api\/kids-mode/);
  assert.match(app, /toggleKidsMode/);
  assert.match(api, /app\.get\('\/api\/kids-mode'/);
});

test("Kids Mode feeds only Cartoon Movies and TV, never normal Movies, TV or Anime", () => {
  const sources = getNewCatalogSources("home", true, 1, "kids-mode");
  assert.deepEqual(sources.map((source) => source.kind), ["cartoon_movie", "cartoon_tv"]);
  assert.ok(sources.every((source) => source.path.includes("kids-mode")));
});

test("Kids Mode content is enforced at the API boundary for detail, search and catalogue queries", async () => {
  const api = await read("../src/app.js");
  assert.match(api, /approvedCartoonMovieFilter\(\)/);
  assert.match(api, /approvedCartoonSeriesFilter\(\)/);
  assert.match(api, /kidsModeOn/);
  assert.match(api, /findMatches\(CartoonMovie/);
  assert.match(api, /findMatches\(CartoonSeries/);
});

test("the /new application filters history, saved items and mixed feeds while Kids Mode is enabled", async () => {
  const app = await read("../app/components/new-cinema-app.jsx");
  assert.match(app, /visibleCatalogFeed = kidsMode/);
  assert.match(app, /historyItems\.filter\(\(item\) => isCartoonKind/);
  assert.match(app, /!kidsMode \|\| isCartoonKind/);
});
