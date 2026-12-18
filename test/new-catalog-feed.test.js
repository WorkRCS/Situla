import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchNewCatalogBatch,
  getNewCatalogSources,
  getSavedKey,
  mergeCatalogItems,
  mergeFreshCatalogItems,
  readNewCatalogItems
} from "../src/new-catalog-feed.js";

test("catalog refresh prepends unseen titles, updates known titles and preserves existing order", () => {
  const existing = [
    { _kind: "movie", imdbId: "tt0000001", title: "First" },
    { _kind: "tv", tmdbId: 2, title: "Series" }
  ];
  const refreshed = mergeFreshCatalogItems(existing, [
    { _kind: "movie", imdbId: "tt0000001", title: "Updated first" },
    { _kind: "movie", imdbId: "tt0000003", title: "New title" }
  ]);
  assert.deepEqual(refreshed.map((item) => item.title), ["New title", "Updated first", "Series"]);
  assert.deepEqual(refreshed.map((item) => item.imdbId || item.tmdbId), ["tt0000003", "tt0000001", 2]);
});

test("catalogue card and saved-list keys are exported for the client UI", () => {
  assert.equal(getSavedKey({ _kind: "movie", imdbId: "tt1234567" }), "movie:tt1234567");
  assert.equal(getSavedKey({ _kind: "tv", tmdbId: 42 }), "tv:42");
  assert.equal(getSavedKey({ _kind: "cartoon_movie", tmdbId: 43 }), "cartoon_movie:43");
  assert.equal(getSavedKey({ _kind: "anime", malId: 44 }), "anime:44");
  assert.equal(getSavedKey({ _kind: "movie" }), "movie:");
});

test("append-only catalogue merging deduplicates known IDs without collapsing keyless records", () => {
  const current = [
    { _kind: "movie", imdbId: "tt0000001", title: "First" },
    { _kind: "movie", imdbId: "tt0000001", title: "Duplicate current" },
    { _kind: "tv", tmdbId: 2, title: "Series" }
  ];
  const merged = mergeCatalogItems(current, [
    { _kind: "movie", imdbId: "tt0000001", title: "Already loaded" },
    { _kind: "cartoon_movie", tmdbId: 3, title: "Cartoon" },
    { _kind: "cartoon_movie", tmdbId: 3, title: "Duplicate cartoon" },
    { _kind: "movie", title: "Missing ID one" },
    { _kind: "movie", title: "Missing ID two" }
  ]);

  assert.deepEqual(merged.map((item) => item.title), [
    "First",
    "Series",
    "Cartoon",
    "Missing ID one",
    "Missing ID two"
  ]);
});

test("fresh catalogue merging keeps the latest version of repeated incoming IDs", () => {
  const existing = [
    { _kind: "movie", imdbId: "tt0000001", title: "Old title" },
    { _kind: "tv", tmdbId: 2, title: "Series" }
  ];
  const refreshed = mergeFreshCatalogItems(existing, [
    { _kind: "movie", imdbId: "tt0000001", title: "Updated title" },
    { _kind: "movie", imdbId: "tt0000003", title: "New title v1" },
    { _kind: "movie", imdbId: "tt0000003", title: "New title v2" },
    { _kind: "movie", title: "No canonical ID" }
  ]);

  assert.deepEqual(refreshed.map((item) => item.title), [
    "New title v2",
    "Updated title",
    "Series"
  ]);
});

test("the home feed requests five titles across five catalogues", () => {
  const sources = getNewCatalogSources("home", false, 1);
  assert.equal(sources.length, 5);
  assert.equal(sources.reduce((sum, item) => sum + item.limit, 0), 5);
  assert.deepEqual(sources.map((item) => item.limit), [1, 1, 1, 1, 1]);
  assert.deepEqual(sources.map((item) => item.kind), ["movie", "tv", "anime", "cartoon_movie", "cartoon_tv"]);
});

test("Kids Mode limits every feed to approved cartoon catalogues", () => {
  const sources = getNewCatalogSources("home", true, 2);
  assert.deepEqual(sources.map((item) => item.kind), ["cartoon_movie", "cartoon_tv"]);
  assert.equal(sources.reduce((sum, item) => sum + item.limit, 0), 5);
  assert.ok(sources.every((item) => item.path.includes("page=2")));
});

test("single-category pages request five titles at a time", () => {
  for (const view of ["movies", "tv", "anime"]) {
    const [catalogSource] = getNewCatalogSources(view, false, 1);
    assert.equal(catalogSource.limit, 5);
  }
});

test("the first homepage batch contains five titles when all sources respond", async () => {
  const batch = await fetchNewCatalogBatch({
    view: "home",
    kidsMode: false,
    page: 1,
    fetchImpl: async (path) => {
      const requestUrl = new URL(path, "http://localhost");
      const limit = Number(requestUrl.searchParams.get("limit"));
      return new Response(JSON.stringify({
        items: Array.from({ length: limit }, (_, index) => ({ title: index })),
        pagination: { page: 1, totalPages: 1 }
      }));
    }
  });
  assert.equal(batch.items.length, 5);
  assert.equal(batch.failedSources, 0);
  assert.equal(batch.hasMore, false);
});

test("catalogue response parsing accepts the existing and enveloped API shapes", () => {
  const items = [{ title: "Test" }];
  assert.equal(readNewCatalogItems({ items }), items);
  assert.equal(readNewCatalogItems({ success: true, data: items }), items);
  assert.equal(readNewCatalogItems({ success: true, data: { items } }), items);
  assert.equal(readNewCatalogItems({ data: {} }), null);
});

test("one unavailable category does not hide successful catalogue results", async () => {
  const batch = await fetchNewCatalogBatch({
    view: "home",
    kidsMode: false,
    page: 1,
    fetchImpl: async (path) => {
      if (path.startsWith("/api/anime")) {
        return new Response(JSON.stringify({ error: "Anime is temporarily unavailable." }), { status: 503 });
      }
      const requestUrl = new URL(path, "http://localhost");
      const kind = requestUrl.pathname.split("/")[2];
      const limit = Number(requestUrl.searchParams.get("limit"));
      return new Response(JSON.stringify({
        items: Array.from({ length: limit }, (_, index) => ({
          imdbId: "tt12345" + String(67 + index),
          tmdbId: 123 + index,
          malId: 123 + index,
          title: kind + index
        })),
        pagination: { page: 1, totalPages: 2 }
      }));
    }
  });
  assert.equal(batch.items.length, 4);
  assert.equal(batch.failedSources, 1);
  assert.equal(batch.hasMore, true);
  assert.ok(batch.errors[0].includes("Anime is temporarily unavailable."));
});

test("the feed reports Kids Mode access boundaries so the UI can safely use cartoons", async () => {
  const batch = await fetchNewCatalogBatch({
    view: "movies",
    kidsMode: false,
    page: 1,
    fetchImpl: async () => new Response(JSON.stringify({
      code: "KIDS_MODE_ACTIVE",
      error: "Kids Mode is active."
    }), { status: 403 })
  });
  assert.equal(batch.blockedByKidsMode, true);
  assert.equal(batch.items.length, 0);
});

test("a browser verification redirect is surfaced instead of parsed as an empty catalogue", async () => {
  const batch = await fetchNewCatalogBatch({
    view: "movies",
    kidsMode: false,
    page: 1,
    fetchImpl: async () => ({
      url: "https://situla.example/browser-check?next=%2Fapi%2Fmovies",
      ok: true,
      json: async () => { throw new Error("HTML is not JSON"); }
    })
  });
  assert.equal(batch.blockedByBrowser, true);
  assert.match(batch.errors[0], /Browser verification is required/);
});


test("every fresh page-one request uses an unpredictable seed and random ordering", async () => {
  for (const view of ["home", "movies", "tv", "anime"]) {
    const batchUrls = [];
    await fetchNewCatalogBatch({
      view,
      kidsMode: false,
      page: 1,
      fetchImpl: async (path) => {
        batchUrls.push(new URL(path, "http://localhost"));
        return new Response(JSON.stringify({ items: [], pagination: { page: 1, totalPages: 1 } }));
      }
    });
    assert.ok(batchUrls.length > 0);
    for (const url of batchUrls) {
      assert.ok(url.searchParams.get("seed"), view + " refresh should have a unique cache seed");
      if (url.pathname.includes("/api/cartoons/")) {
        assert.equal(url.searchParams.get("sort"), "random");
      } else {
        assert.equal(url.searchParams.get("random"), "true");
      }
    }
  }
});

test("page-one and later pages keep one caller-provided shuffle seed for stable pagination", async () => {
  const seen = [];
  for (const page of [1, 2, 3]) {
    await fetchNewCatalogBatch({
      view: "home",
      kidsMode: false,
      page,
      refreshSeed: "same-feed-session",
      fetchImpl: async (path) => {
        seen.push(new URL(path, "http://localhost"));
        return new Response(JSON.stringify({ items: [], pagination: { page, totalPages: 3 } }));
      }
    });
  }
  assert.ok(seen.length > 0);
  assert.ok(seen.every((url) => url.searchParams.get("seed") === "same-feed-session"));
  assert.ok(seen.some((url) => url.searchParams.get("page") === "1"));
  assert.ok(seen.some((url) => url.searchParams.get("page") === "2"));
  assert.ok(seen.some((url) => url.searchParams.get("page") === "3"));
});

test("Kids Mode home and cartoons routes get a new random seed on each refresh", async () => {
  for (const view of ["home", "cartoons"]) {
    const urls = [];
    await fetchNewCatalogBatch({
      view,
      kidsMode: true,
      page: 1,
      fetchImpl: async (path) => {
        urls.push(new URL(path, "http://localhost"));
        return new Response(JSON.stringify({ items: [], pagination: { page: 1, totalPages: 1 } }));
      }
    });
    assert.ok(urls.length > 0);
    assert.ok(urls.every((url) => url.searchParams.get("sort") === "random"));
    assert.ok(urls.every((url) => url.searchParams.get("seed")));
  }
});


test("catalogue sources publish partial results as each API request finishes", async () => {
  const published = [];
  const batch = await fetchNewCatalogBatch({
    view: "home",
    kidsMode: false,
    page: 1,
    onSourceResult: (result) => published.push(result),
    fetchImpl: async (path) => {
      if (path.startsWith("/api/movies")) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      const url = new URL(path, "http://localhost");
      const kind = url.pathname.split("/")[2];
      const limit = Number(url.searchParams.get("limit"));
      return new Response(JSON.stringify({
        items: Array.from({ length: limit }, (_, index) => ({
          title: kind + "-" + index,
          imdbId: kind === "movies" ? "tt1234567" : undefined,
          tmdbId: 1000 + index,
          malId: 2000 + index
        })),
        pagination: { page: 1, totalPages: 2 }
      }));
    }
  });
  assert.equal(published.length, 5);
  assert.ok(published[0].sourceIndex > 0, "fast category responses should publish before the delayed Movie API");
  assert.equal(batch.items.length, 5);
  assert.equal(batch.hasMore, true);
});





test("every catalogue view loads exactly five records per page in both normal and Kids Mode", () => {
  const views = ["home", "movies", "tv", "anime", "cartoons"];
  for (const kidsMode of [false, true]) {
    for (const view of views) {
      for (const page of [1, 2]) {
        const sources = getNewCatalogSources(view, kidsMode, page, "five-at-a-time");
        assert.equal(
          sources.reduce((sum, item) => sum + item.limit, 0),
          5,
          view + " page " + page + " (Kids Mode " + kidsMode + ") should request five records"
        );
      }
    }
  }
});
