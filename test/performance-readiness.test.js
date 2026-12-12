import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("global layout avoids full Bootstrap CSS and repeated whole-DOM extension scans", async () => {
  const layout = await read("../app/layout.jsx");
  assert.match(layout, /bootstrap-icons\/font\/bootstrap-icons\.css/);
  assert.doesNotMatch(layout, /bootstrap\/dist\/css\/bootstrap\.min\.css/);
  assert.doesNotMatch(layout, /MutationObserver|querySelectorAll\("\*"\)|beforeInteractive/);
});

test("avatar menu omits the Plans & pricing redirect", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const menuStart = app.indexOf('<div className="header-account-popover"');
  const menuEnd = app.indexOf('<p className="header-popover-demo-note"', menuStart);
  assert.ok(menuStart >= 0 && menuEnd > menuStart, "account popover should exist");
  const accountMenu = app.slice(menuStart, menuEnd);
  assert.equal(accountMenu.includes("Plans & pricing"), false);
  assert.equal(accountMenu.includes('router.push("/plans")'), false);
  assert.match(accountMenu, /Visit profile/);
});

test("global page scrolling is native and moving chrome avoids live blur filters", async () => {
  const layout = await read("../app/layout.jsx");
  const css = await read("../app/globals.css");
  const app = await read("../app/components/situla-app.jsx");
  assert.doesNotMatch(layout, /data-scroll-behavior="smooth"/);
  assert.ok(css.includes("html { scroll-behavior: auto; }"));
  const performanceStyles = css.slice(css.indexOf("Shared scrolling performance:"));
  assert.ok(performanceStyles.includes(".site-app-header"));
  assert.ok(performanceStyles.includes("backdrop-filter:none !important"));
  assert.ok(performanceStyles.includes(".bottom-nav"));
  assert.match(app, /window\.addEventListener\("scroll", onScroll, \{ passive: true \}\)/);
  assert.equal((app.match(/document\.visibilityState !== "visible" \|\| isScrollingRef\.current/g) || []).length, 0);
  assert.match(app, /window\.removeEventListener\("scroll", onScroll\)/);
});

test("background presence and announcements stop polling hidden tabs", async () => {
  const presence = await read("../app/components/presence-tracker.jsx");
  const announcements = await read("../app/components/announcement-center.jsx");
  assert.match(presence, /initialHeartbeatTimer = window\.setTimeout/);
  assert.match(presence, /}, 1500\)/);
  assert.match(presence, /if \(document\.visibilityState === "visible"\) sendHeartbeat\(false\);/);
  assert.match(presence, /if \(document\.visibilityState === "visible"\) sendHeartbeat\(false\);\s*\}, 60 \* 1000\)/);
  assert.match(announcements, /if \(document\.visibilityState === "visible"\) loadAnnouncements\(\);/);
  assert.match(announcements, /document\.addEventListener\("visibilitychange", onVisibility\)/);
});

test("database connections and API admissions are bounded without cold-start index builds", async () => {
  const db = await read("../src/db.js");
  const api = await read("../src/app.js");
  const connect = db.slice(db.indexOf("export async function connectDatabase"), db.indexOf("export async function initializeDatabaseIndexes"));
  assert.match(connect, /maxPoolSize/);
  assert.match(connect, /maxConnecting: 2/);
  assert.match(connect, /waitQueueTimeoutMS: 2_000/);
  assert.match(connect, /serverSelectionTimeoutMS: 5_000/);
  assert.doesNotMatch(connect, /createIndexes/);
  assert.match(db, /export async function initializeDatabaseIndexes/);
  assert.match(api, /if \(process\.env\.NODE_ENV === 'development'\) app\.use\('\*', logger\(\)\)/);
  assert.match(api, /maxConcurrent: 8/);
  assert.match(api, /maxQueued: 48/);
  assert.match(api, /X-Situla-Request-Id/);
  assert.match(api, /Server-Timing/);
  assert.match(api, /CATALOG_ACCESS_MEMO_TTL_MS = 5_000/);
});

test("catalog search uses existing text indexes rather than collection-wide regex scans", async () => {
  const api = await read("../src/app.js");
  const search = api.slice(api.indexOf("app.get('/api/search'"), api.indexOf("app.get('/api/movies/suggestions'"));
  const suggestions = api.slice(api.indexOf("app.get('/api/movies/suggestions'"), api.indexOf("app.get('/api/movies'"));
  assert.equal(search.split("$text: { $search: query }").length - 1, 1);
  assert.ok(search.includes("const textFilter = { $and: [...scope, { $text: { $search: query } }] }"));
  assert.match(search, /Promise\.allSettled\(\[textTask, partialTask\]\)/);
  assert.match(search, /fuzzyPattern/);
  assert.ok(suggestions.includes("$text: { $search: tokens.join(' ') }"));
  assert.doesNotMatch(search, /activeGroups.*Math\.random\(\)/s);
});

test("API requests expose request IDs, timing and structured error diagnostics", async () => {
  const api = await read("../src/app.js");
  assert.match(api, /X-Situla-Request-Id/);
  assert.match(api, /Server-Timing/);
  assert.match(api, /api_unhandled_error/);
  assert.match(api, /requestId/);
});

test("home series shelves are chunked and memoized cards receive stable callbacks", async () => {
  const app = await read("../app/components/situla-app.jsx");
  assert.match(app, /const MovieCard = memo\(function MovieCard/);
  assert.match(app, /const SeriesCard = memo\(function SeriesCard/);
  assert.match(app, /const toggleSaved = useCallback/);
  assert.match(app, /const openHomeSeries = useCallback/);
  assert.match(app, /items\.slice\(0, 10\)\.map\(\(item, index\)/);
  assert.doesNotMatch(app, /items\.slice\(0, (?:16|20)\)\.map\(\(item\)/);
});


test("catalog cache runs after Kids Mode and account access boundaries", async () => {
  const api = await read("../src/app.js");
  const boundaryRegistration = api.indexOf("]) app.use(path, enforceAdultCatalogBoundary);");
  const cacheRegistration = api.indexOf("app.use('/api/*', catalogResponseCache);");
  const guardRegistration = api.indexOf("app.use('/api/*', createRequestConcurrencyGuard(");
  assert.ok(boundaryRegistration >= 0 && cacheRegistration > boundaryRegistration);
  assert.ok(guardRegistration > cacheRegistration, "cache hits should bypass database admission");
  const premiumAccess = api.slice(api.indexOf("async function getPremiumCatalogAccess"), api.indexOf("async function findNewestFeedPage"));
  assert.match(premiumAccess, /c\.get\('situlaPrincipal'\)/);
  assert.match(premiumAccess, /getWatchPolicy\(principal\.user \|\| null\)/);
});

test("cartoon public catalogue reads and search metadata are cached instead of repeatedly rescanned", async () => {
  const cache = await read("../src/redis-cache.js");
  const api = await read("../src/app.js");
  for (const path of [
    "/api/cartoons/home", "/api/cartoons/catalog", "/api/cartoons/movies",
    "/api/cartoons/series", "/api/cartoons/search"
  ]) assert.ok(cache.includes(path), path);
  assert.match(cache, /cartoon-movie-detail/);
  assert.match(cache, /cartoon-season-detail/);
  assert.match(cache, /cartoon-series-detail/);
  const badgeCache = api.slice(api.indexOf("async function getCartoonPublicBadgeIndex"), api.indexOf("function applyCartoonPublicBadges"));
  assert.match(badgeCache, /movieDates/);
  assert.match(badgeCache, /seriesDates/);
  const cartoonSearch = api.slice(api.indexOf("app.get('/api/cartoons/search'"), api.indexOf("app.get('/api/movies/discover'"));
  assert.equal(cartoonSearch.includes("CartoonMovie.find(approvedCartoonMovieFilter()).select('releaseYear releaseDate')"), false);
  assert.equal(cartoonSearch.includes("CartoonSeries.find(approvedCartoonSeriesFilter()).select('releaseYear firstAirDate')"), false);
});


test("database models include indexes for frequently sorted admin and upcoming reads", async () => {
  const models = await read("../src/models.js");
  assert.match(models, /guestAccessSchema\.index\(\{ lastSeenAt: -1, _id: -1 \}\)/);
  assert.match(models, /authSessionSchema\.index\(\{ userId: 1, createdAt: -1 \}\)/);
  assert.match(models, /paymentTransactionSchema\.index\(\{ userId: 1, createdAt: -1 \}\)/);
  assert.match(models, /upcomingItemSchema\.index\(\{ status: 1, releaseAt: 1, _id: 1 \}\)/);
  const db = await read("../src/db.js");
  assert.match(db, /Model\.createIndexes\(\)/);
  assert.match(db, /autoIndex: false/);
});

test("catalogue cards defer off-screen rendering and avoid expensive scroll-time effects", async () => {
  const css = await read("../app/globals.css");
  const app = await read("../app/components/situla-app.jsx");
  const cartoons = await read("../app/components/cartoons-catalog.jsx");
  const finalPass = css.slice(css.lastIndexOf("/* Low-memory catalogue rendering"));
  assert.match(finalPass, /\.catalog-grid > \.movie-card\s*\{[\s\S]*?content-visibility:auto/);
  assert.match(finalPass, /\.media-row > \.movie-card\s*\{[\s\S]*?content-visibility:auto/);
  assert.match(finalPass, /\.site-app-header,[\s\S]*?backdrop-filter:none !important/);
  assert.match(finalPass, /\.movie-card:hover \.movie-poster\s*\{[\s\S]*?box-shadow:none !important/);
  assert.match(app, /loading="lazy"[\s\S]*?decoding="async"/);
  assert.match(cartoons, /loading="lazy" decoding="async"/);
  assert.match(finalPass, /@media \(hover:none\), \(pointer:coarse\)/);
});



test("sidebar status polling pauses in hidden tabs and resumes when visible", async () => {
  const sidebar = await read("../app/components/site-sidebar.jsx");
  assert.match(sidebar, /document\.visibilityState !== "visible"/);
  assert.match(sidebar, /document\.addEventListener\("visibilitychange", onVisibilityChange\)/);
  assert.match(sidebar, /document\.removeEventListener\("visibilitychange", onVisibilityChange\)/);
  assert.match(sidebar, /function stopPolling\(\)/);
  assert.match(sidebar, /requestController\?\.abort\(\)/);
});

test("shared workspace controls use consistent accessible interaction styling", async () => {
  const css = await read("../app/globals.css");
  const refinement = css.slice(css.lastIndexOf("/* Shared workspace refinement:"));
  assert.ok(refinement.includes(".site-app-header"));
  assert.ok(refinement.includes(".site-sidebar-footer"));
  assert.ok(refinement.includes(".home-side-link.active"));
  assert.ok(refinement.includes(".header-account-popover"));
  assert.ok(refinement.includes(".site-footer-links a"));
  assert.match(refinement, /:focus-visible/);
  assert.match(refinement, /prefers-reduced-motion:\s*reduce/);
});

test("PWA metadata, offline feedback, and recovery routes are wired", async () => {
  const layout = await read("../app/layout.jsx");
  const manifest = JSON.parse(await read("../public/manifest.webmanifest"));
  const networkStatus = await read("../app/components/network-status.jsx");
  const routeError = await read("../app/error.jsx");
  const notFound = await read("../app/not-found.jsx");
  const pwaRegister = await read("../app/components/pwa-register.jsx");

  assert.match(layout, /manifest:\s*"\/manifest\.webmanifest"/);
  assert.match(layout, /<NetworkStatus\s*\/>/);
  assert.match(layout, /<PwaRegister\s*\/>/);
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.background_color, "#07090E");
  assert.equal(manifest.theme_color, "#0B0F17");
  assert.match(networkStatus, /addEventListener\("offline"/);
  assert.match(networkStatus, /addEventListener\("online"/);
  assert.match(routeError, /onClick=\{\(\) => reset\(\)\}/);
  assert.match(notFound, /href="\/search"/);
  assert.match(notFound, /href="\/"/);
  assert.match(pwaRegister, /navigator\.serviceWorker\.register\("\/sw\.js"\)/);
});

test("progress, skeleton shimmer, and transitions stay on composited properties", async () => {
  const css = (await read("../app/globals.css")) + await read("../app/situla-design-system.css") +
    await read("../app/situla-layout-system.css");
  const progress = await read("../app/components/ui/progress.jsx");
  const routeProgress = await read("../app/components/route-progress.jsx");
  const sidebar = await read("../app/components/site-sidebar.jsx");
  const account = await read("../app/components/account-pages.jsx");
  const upcoming = await read("../app/components/upcoming-section.jsx");

  assert.match(progress, /scaleX\(/);
  assert.match(routeProgress, /scaleX\(/);
  assert.match(sidebar, /scaleX\(/);
  assert.match(account, /scaleX\(/);
  assert.match(css, /@keyframes situla-shimmer[\s\S]*?transform:translate3d/);
  assert.doesNotMatch(css, /background-position\s*:/);
  const pulse = css.slice(css.indexOf("@keyframes upcoming-nav-live-pulse"), css.indexOf(".upcoming-page {"));
  assert.doesNotMatch(pulse, /box-shadow\s*:/);
  assert.match(upcoming, /useSyncExternalStore\(subscribeCountdownClock/);
  assert.match(upcoming, /getCountdownServerSnapshot/);

  const transitions = [...css.matchAll(/\btransition\s*:\s*([^;]+);/g)].map((match) => match[1].trim());
  for (const transition of transitions) {
    if (/^none(?:\s*!important)?$/.test(transition)) continue;
    const groups = transition.replace(/cubic-bezier\([^)]*\)|steps\([^)]*\)/g, "timing").split(",");
    for (const group of groups) assert.match(group.trim(), /^(transform|opacity)(?:\s|$)/);
  }
});

test("catalog DTO enrichment preserves fields and adds cinematic metadata", async () => {
  const api = await read("../src/app.js");
  assert.match(api, /heroBillboardData/);
  assert.match(api, /watchProgress/);
  assert.match(api, /trendingScore/);
  assert.match(api, /shimmerSkeletonState/);
  assert.match(api, /success:\s*true/);
  assert.match(api, /data:\s*items/);
  assert.match(api, /pagination/);
});
