import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the unified catalogue feed uses bounded batches, stable seeds and failure isolation", async () => {
  const [app, feed] = await Promise.all([
    read("../app/components/new-cinema-app.jsx"),
    read("../src/new-catalog-feed.js")
  ]);
  assert.match(app, /MAX_CATALOG_PAGES/);
  assert.match(app, /fetchNewCatalogBatch/);
  assert.match(app, /AbortController/);
  assert.match(app, /loadMoreCatalog/);
  assert.match(feed, /Promise\.all\(sources\.map/);
  assert.match(feed, /refreshSeed/);
  assert.match(feed, /failedSources/);
  assert.match(feed, /mergeFreshCatalogItems/);
});

test("the /new catalogue uses optimized lazy poster rendering and stable route skeletons", async () => {
  const [app, css, skeleton] = await Promise.all([
    read("../app/components/new-cinema-app.jsx"),
    read("../app/new-cinema.css"),
    read("../app/components/page-skeletons.jsx")
  ]);
  assert.match(app, /SafeImage/);
  assert.match(app, /loading=\{eager \? "eager" : "lazy"\}/);
  assert.match(app, /decoding="async"/);
  assert.match(app, /posterFallbackUrl/);
  assert.match(skeleton, /NewRouteSkeleton/);
  assert.match(css, /new-route-skeleton/);
});

test("responsive layouts and image shelves support phones, tablets, reduced motion and safe areas", async () => {
  const css = await read("../app/new-cinema.css");
  assert.match(css, /@media \(max-width: 767px\)/);
  assert.ok(css.includes("@media (min-width: 768px) and (max-width: 1100px)"));
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(css, /\.new-shelf-track/);
  assert.match(css, /overflow-x: auto/);
});

test("shared playback routes leave every player control inside the responsive Vidly iframe", async () => {
  const [movie, series, cartoon, navigation, urls] = await Promise.all([
    read("../app/components/movie-media-player.jsx"),
    read("../app/components/media-player.jsx"),
    read("../app/components/cartoon-media-player.jsx"),
    read("../app/components/watch-player-navigation.jsx"),
    read("../src/player-urls.js")
  ]);
  for (const player of [movie, series, cartoon]) {
    assert.match(player, /IframeConnectionHints/);
    assert.match(player, /WatchPlayerNavigation/);
    assert.match(player, /allowFullScreen/);
    assert.doesNotMatch(player, /WatchPlayerChrome|brightness|watch-player-display/);
  }
  assert.match(navigation, /router\.replace/);
  assert.match(navigation, /document\.referrer/);
  assert.match(urls, /SLATE_THEME = "slate"/);
  assert.doesNotMatch(urls, /SLATE_ACCENT|autoplay|nextEpisode|searchParams\.set\("color"/);
});

test("PWA metadata and offline recovery remain connected to the unified app", async () => {
  const [layout, manifestText, network, routeError, register] = await Promise.all([
    read("../app/layout.jsx"),
    read("../public/manifest.webmanifest"),
    read("../app/components/network-status.jsx"),
    read("../app/error.jsx"),
    read("../app/components/pwa-register.jsx")
  ]);
  const manifest = JSON.parse(manifestText);
  assert.match(layout, /manifest:\s*"\/manifest\.webmanifest"/);
  assert.match(layout, /new-cinema\.css/);
  assert.equal(manifest.display, "standalone");
  assert.match(network, /addEventListener\("offline"/);
  assert.match(network, /addEventListener\("online"/);
  assert.match(routeError, /onClick=\{\(\) => reset\(\)\}/);
  assert.match(register, /navigator\.serviceWorker\.register\("\/sw\.js"\)/);
});

test("catalogue API DTOs continue to expose cached badge and pagination metadata", async () => {
  const api = await read("../src/app.js");
  assert.match(api, /catalogBadge: getCatalogBadge/);
  assert.match(api, /pagination/);
  assert.match(api, /randomFilter/);
});
