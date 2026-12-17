import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the /new catalogue has dedicated loading skeletons for route startup", async () => {
  const [loading, skeleton, app] = await Promise.all([
    read("../app/loading.jsx"),
    read("../app/components/page-skeletons.jsx"),
    read("../app/components/new-cinema-app.jsx")
  ]);
  assert.match(loading, /RouteLoadingSkeleton/);
  assert.match(skeleton, /function NewRouteSkeleton/);
  assert.match(skeleton, /new-route-skeleton/);
  assert.match(skeleton, /function WatchPageSkeleton/);\n  assert.match(skeleton, /<iframe[\\s\\S]*?src="about:blank"/);\n  assert.doesNotMatch(skeleton, /watch-topbar|skeleton-watch-back|watch-frame-skeleton/);
  assert.match(app, /new-hero-loading/);
  assert.match(app, /CatalogSkeletonGrid/);
});

test("the retained admin dashboard keeps its page-specific skeleton", async () => {
  const [admin, skeleton] = await Promise.all([
    read("../app/components/admin-dashboard.jsx"),
    read("../app/components/page-skeletons.jsx")
  ]);
  assert.match(admin, /AdminDashboardSkeleton/);
  assert.match(admin, /AdminRecordsSkeleton/);
  assert.match(skeleton, /admin-metric-grid/);
});

test("old catalog, account and playback page components are no longer in the app tree", async () => {
  const { access } = await import("node:fs/promises");
  const removed = [
    "../app/components/situla-app.jsx",
    "../app/components/cartoons-catalog.jsx",
    "../app/watch/[imdbId]/player.jsx",
    "../app/tv/[tmdbId]/detail.jsx",
    "../app/anime/[malId]/detail.jsx"
  ];
  for (const path of removed) await assert.rejects(access(new URL(path, import.meta.url)));
});
