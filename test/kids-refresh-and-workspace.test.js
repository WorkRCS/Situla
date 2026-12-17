import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { getNewCatalogSources } from "../src/new-catalog-feed.js";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Kids Home and Cartoon listings use seeded, stable shuffle sources", () => {
  const home = getNewCatalogSources("home", true, 1, "kids-a");
  const cartoons = getNewCatalogSources("cartoons", false, 1, "kids-b");
  assert.deepEqual(home.map((source) => source.kind), ["cartoon_movie", "cartoon_tv"]);
  assert.deepEqual(cartoons.map((source) => source.kind), ["cartoon_movie", "cartoon_tv"]);
  assert.ok(home.every((source) => source.path.includes("kids-a")));
  assert.ok(cartoons.every((source) => source.path.includes("kids-b") && source.path.includes("sort=random")));
});

test("all media player routes are served inside the /new route tree", async () => {
  const route = await read("../app/new/[[...view]]/page.jsx");
  for (const kind of ["movie", "tv", "anime", "cartoon_movie", "cartoon_tv"]) assert.ok(route.includes('"' + kind + '"'));
  for (const player of ["MovieMediaPlayer", "SeriesMediaPlayer", "CartoonMediaPlayer"]) assert.ok(route.includes(player));
  const config = await read("../next.config.mjs");
  assert.match(config, /destination: "\/new\/player\/movie\/:imdbId"/);
  assert.match(config, /destination: "\/new\/player\/tv\/:tmdbId\/:season\/:episode"/);
  assert.match(config, /destination: "\/new\/player\/anime\/:malId\/:episode\/:audio"/);
});

test("the unified title detail preserves season, episode guide and next-episode navigation", async () => {
  const detail = await read("../app/components/new-title-detail.jsx");
  assert.match(detail, /episodeGuide/);
  assert.match(detail, /seasonOptions/);
  assert.match(detail, /setSeason/);
  assert.match(detail, /setEpisode/);
  assert.match(detail, /\/new\/player\/tv\//);
  assert.match(detail, /\/new\/player\/anime\//);
  assert.match(detail, /\/new\/player\/cartoon_tv\//);
});

test("the retired sidebar and standalone Normal app are absent", async () => {
  const { access } = await import("node:fs/promises");
  await assert.rejects(access(new URL("../app/components/site-sidebar.jsx", import.meta.url)));
  await assert.rejects(access(new URL("../app/components/situla-app.jsx", import.meta.url)));
});
