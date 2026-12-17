import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("shared catalogue skeleton uses the real movie card, poster ratio, overlays and responsive grid", async () => {
  const [skeleton, css, app] = await Promise.all([
    read("../app/components/page-skeletons.jsx"),
    read("../app/globals.css"),
    read("../app/components/situla-app.jsx")
  ]);
  assert.match(skeleton, /className="movie-card skeleton-card"/);
  assert.match(skeleton, /className="movie-poster skeleton-poster"/);
  assert.match(skeleton, /skeleton-card-badge/);
  assert.match(skeleton, /skeleton-card-rating/);
  assert.match(skeleton, /CatalogGridSkeleton/);
  assert.match(css, /\.skeleton-card \.movie-poster[\s\S]*?aspect-ratio:2\/3/);
  assert.match(css, /\.page-skeleton-grid[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(app, /CatalogGridSkeleton/);
  assert.match(app, /CatalogShelfSkeleton/);
});

test("Home and Kids Home skeletons preserve the live three-card hero and mixed feed geometry", async () => {
  const [skeleton, app, cartoons, css] = await Promise.all([
    read("../app/components/page-skeletons.jsx"),
    read("../app/components/situla-app.jsx"),
    read("../app/components/cartoons-catalog.jsx"),
    read("../app/globals.css")
  ]);
  assert.match(skeleton, /home-hero-deck home-hero-deck-skeleton/);
  assert.match(skeleton, /home-hero-deck-track/);
  assert.match(skeleton, /home-hero-deck-slide is-center/);
  assert.match(app, /<HomeHeroSkeleton \/>/);
  assert.match(cartoons, /HomeHeroSkeleton/);
  assert.match(css, /\.home-hero-deck-skeleton/);
});

test("TV, Anime and Cartoon detail loading states retain their actual detail page structure", async () => {
  const [tv, anime, cartoon, skeleton] = await Promise.all([
    read("../app/tv/[tmdbId]/detail.jsx"),
    read("../app/anime/[malId]/detail.jsx"),
    read("../app/components/cartoon-series-detail.jsx"),
    read("../app/components/page-skeletons.jsx")
  ]);
  for (const source of [tv, anime, cartoon]) assert.match(source, /SeriesDetailSkeleton/);
  assert.match(skeleton, /series-detail-hero skeleton-detail-hero/);
  assert.match(skeleton, /series-detail-layout skeleton-detail-layout/);
  assert.match(skeleton, /episode-guide-grid/);
});

test("Profile, Admin and Upcoming use page-specific skeletons rather than unrelated centered spinners", async () => {
  const [profile, admin, upcoming, skeleton] = await Promise.all([
    read("../app/components/account-pages.jsx"),
    read("../app/components/admin-dashboard.jsx"),
    read("../app/components/upcoming-section.jsx"),
    read("../app/components/page-skeletons.jsx")
  ]);
  assert.match(profile, /AccountProfileSkeleton/);
  assert.match(admin, /AdminDashboardSkeleton/);
  assert.match(admin, /AdminRecordsSkeleton/);
  assert.match(upcoming, /UpcomingGridSkeleton/);
  assert.match(skeleton, /profile-membership-card skeleton-profile-card/);
  assert.match(skeleton, /admin-metric-grid admin-metric-grid-three/);
  assert.match(skeleton, /upcoming-grid upcoming-grid-skeleton/);
});

test("Next route fallback selects the matching Watch, Detail, Profile, Admin, Upcoming or catalogue silhouette", async () => {
  const [loading, skeleton] = await Promise.all([
    read("../app/loading.jsx"),
    read("../app/components/page-skeletons.jsx")
  ]);
  assert.match(loading, /RouteLoadingSkeleton/);
  assert.match(skeleton, /function NewRouteSkeleton/);
  assert.match(skeleton, /new-route-skeleton/);
  assert.match(skeleton, /function WatchPageSkeleton/);
  for (const route of ["watch", "admin", "profile", "upcoming", "login", "tv", "anime"]) {
    assert.ok(skeleton.includes(route), "missing route skeleton branch: " + route);
  }
  assert.match(skeleton, /SitePageSkeleton home=\{pathname === "\/"\}/);
});
