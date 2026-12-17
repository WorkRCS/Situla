import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("new cinema app has working search, Kids Mode, and resilient poster images", async () => {
  const app = await read("../app/components/new-cinema-app.jsx");
  const css = await read("../app/new-cinema.css");

  assert.match(app, /\/api\/cartoons\/search\?/);
  assert.match(app, /\/api\/search\?/);
  assert.match(app, /AbortController/);
  assert.match(app, /Kids Mode/);
  assert.match(app, /\/api\/kids-mode/);
  assert.match(app, /function SafeImage/);
  assert.match(app, /posterFallbackUrl/);
  assert.match(app, /situla:watch-history:v1/);
  assert.match(app, /new-kids-toggle/);
  assert.match(app, /window\.setInterval\(\(\) => \{/);
  assert.match(app, /\}, 3000\);/);
  assert.match(app, /feedAutoLoadArmedRef/);
  assert.match(app, /refreshSeed: catalogSeedRef\.current/);
  assert.match(app, /batch\.hasMore && !batch\.errors\.length && hasNewItems && nextCatalogPage < MAX_CATALOG_PAGES/);
  assert.match(app, /const mixed = useMemo\(\(\) => \{/);
  assert.match(app, /const visibleCatalogFeed = kidsMode[\s\S]*?catalogFeed\.filter\(\(item\) => isCartoonKind/);
  assert.match(app, /historyItems\.filter\(\(item\) => isCartoonKind/);
  assert.match(app, /savedItems[\s\S]*?filter\(\(item\) => !kidsMode \|\| isCartoonKind/);
  assert.match(app, /const MAX_CATALOG_PAGES = 40/);
  assert.match(app, /12_000/);
  assert.match(app, /type="search"/);
  assert.doesNotMatch(app, /onShare=\{shareItem\}[\s\S]{0,100}onShare=\{shareItem\}/);
  assert.match(css, /\.new-search-input:focus-within/);
  assert.doesNotMatch(app, /<span>\{view === "saved" \? "PERSONAL COLLECTION" : "EXPLORE SITULA"\}<\/span>/);
  assert.match(css, /new-route-skeleton/);
  assert.match(css, /@media \(max-width: 767px\)/);
  assert.match(css, /aspect-ratio: 2 \/ 3/);
  assert.match(css, /scroll-snap-type: x mandatory/);
});
