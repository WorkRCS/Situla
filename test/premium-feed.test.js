import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("catalogue API no longer branches on membership tiers", async () => {
  const api = await readFile(new URL("../src/app.js", import.meta.url), "utf8");
  assert.doesNotMatch(api, /getPremiumCatalogAccess|findNewestFeedPage|personalizedFeed/);
  assert.doesNotMatch(api, /buildNewestFirstSort|PREMIUM_FEED_LIMIT/);
  for (const route of ["/api/movies", "/api/tv", "/api/anime"]) {
    const start = api.indexOf("app.get('" + route + "'");
    const end = api.indexOf("\napp.get(", start + 1);
    const block = api.slice(start, end < 0 ? api.length : end);
    assert.notEqual(start, -1, route + " route exists");
    assert.doesNotMatch(block, /premiumAccess|planId|membership/);
    assert.match(block, /const \[items, total\] = await Promise\.all/);
  }
});

test("movie discovery uses one public catalogue order for every account", async () => {
  const api = await readFile(new URL("../src/app.js", import.meta.url), "utf8");
  const start = api.indexOf("app.get('/api/movies/discover'");
  const end = api.indexOf("app.get('/api/search'", start);
  const route = api.slice(start, end);
  assert.doesNotMatch(route, /premiumAccess|personalizedFeed|newest_first/);
  assert.match(route, /HOME_MOVIE_DISCOVERY_SORT/);
});

test("movie, TV and Anime page sizes are not capped by plan tier", async () => {
  const api = await readFile(new URL("../src/app.js", import.meta.url), "utf8");
  assert.match(api, /const \{ page, limit \} = pageOptions\(c, 16, 60\)/);
  assert.equal((api.match(/const \{ page, limit \} = pageOptions\(c, 10, 60\)/g) || []).length >= 2, true);
});
