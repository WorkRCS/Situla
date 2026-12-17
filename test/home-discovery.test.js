import test from "node:test";
import assert from "node:assert/strict";
import {
  getNewCatalogSources,
  mergeFreshCatalogItems,
  readNewCatalogItems
} from "../src/new-catalog-feed.js";

test("the unified Home feed discovers all five media collections", () => {
  const sources = getNewCatalogSources("home", false, 1, "stable-session");
  assert.deepEqual(sources.map((item) => item.kind), [
    "movie", "tv", "anime", "cartoon_movie", "cartoon_tv"
  ]);
  assert.ok(sources.every((item) => item.path.includes("stable-session")));
});

test("Kids mode restricts Home discovery to approved Cartoon Movies and TV", () => {
  const sources = getNewCatalogSources("home", true, 1, "kids-session");
  assert.deepEqual(sources.map((item) => item.kind), ["cartoon_movie", "cartoon_tv"]);
  assert.ok(sources.every((item) => item.path.includes("kids-session")));
});

test("catalogue item merging keeps new records first and avoids duplicate provider IDs", () => {
  const current = [{ mediaType: "movie", imdbId: "tt1234567", title: "Old title" }];
  const incoming = [
    { mediaType: "movie", imdbId: "tt1234567", title: "Updated title" },
    { mediaType: "tv", tmdbId: 42, title: "New series" }
  ];
  const merged = mergeFreshCatalogItems(current, incoming);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].tmdbId, 42);
  assert.equal(merged[1].title, "Updated title");
});

test("catalogue payload parsing accepts the supported API response envelopes", () => {
  assert.deepEqual(readNewCatalogItems({ items: [1] }), [1]);
  assert.deepEqual(readNewCatalogItems({ data: [2] }), [2]);
  assert.deepEqual(readNewCatalogItems({ data: { items: [3] } }), [3]);
  assert.equal(readNewCatalogItems({}), null);
});
