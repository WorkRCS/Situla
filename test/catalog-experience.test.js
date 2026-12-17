import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the unified catalogue loads source batches with retryable, abortable requests", async () => {
  const [app, feed] = await Promise.all([
    read("../app/components/new-cinema-app.jsx"),
    read("../src/new-catalog-feed.js")
  ]);
  assert.match(app, /fetchNewCatalogBatch/);
  assert.match(app, /AbortController/);
  assert.match(app, /catalogRetry/);
  assert.match(app, /loadMoreCatalog/);
  assert.match(feed, /Promise\.all\(sources\.map/);
  assert.match(feed, /signal/);
  assert.match(feed, /failedSources/);
});

test("the unified title detail handles all five media types and episode selection", async () => {
  const [detail, route] = await Promise.all([
    read("../app/components/new-title-detail.jsx"),
    read("../app/new/[[...view]]/page.jsx")
  ]);
  for (const kind of ["movie", "tv", "anime", "cartoon_movie", "cartoon_tv"]) {
    assert.ok(detail.includes(kind), "missing detail support: " + kind);
    assert.ok(route.includes('"' + kind + '"'), "missing /new route support: " + kind);
  }
  assert.match(detail, /episodeGuide/);
  assert.match(detail, /season/);
  assert.match(detail, /episode/);
  assert.match(detail, /next/i);
  assert.match(detail, /\/new\/player\//);
});

test("shared series and cartoon players retain access checks without custom player UI", async () => {
  const [series, cartoons] = await Promise.all([
    read("../app/components/media-player.jsx"),
    read("../app/components/cartoon-media-player.jsx")
  ]);
  for (const player of [series, cartoons]) {
    assert.match(player, /AbortController/);
    assert.match(player, /VIDLY_PLAYBACK_ORIGIN/);
    assert.match(player, /src=\{playerUrl \|\| "about:blank"\}/);
    assert.doesNotMatch(player, /Try again|<button|player-message|WatchPlayerNavigation/);
  }
});

test("admin announcement and upcoming managers keep retryable loading errors", async () => {
  const [announcements, upcoming] = await Promise.all([
    read("../app/components/announcement-manager.jsx"),
    read("../app/components/upcoming-manager.jsx")
  ]);
  assert.match(announcements, /setLoadError/);
  assert.match(announcements, /loadError &&/);
  assert.match(upcoming, /setLoadError/);
  assert.match(upcoming, /loadError &&/);
});
