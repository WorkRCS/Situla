import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("opening the search modal closes the account menu without calling an undeclared notifications setter", async () => {
  const app = await read("../app/components/situla-app.jsx");
  assert.match(app, /if \(!searchOpen\) return;\s*setAccountOpen\(false\);/);
  assert.doesNotMatch(app, /setNotificationsOpen/);
});

test("initial catalog, detail, search, upcoming, and playback failures can retry their loaders", async () => {
  const [app, cartoons, upcoming, tv, anime, cartoonSeries, seriesPlayer, cartoonPlayer] = await Promise.all([
    read("../app/components/situla-app.jsx"),
    read("../app/components/cartoons-catalog.jsx"),
    read("../app/components/upcoming-section.jsx"),
    read("../app/tv/[tmdbId]/detail.jsx"),
    read("../app/anime/[malId]/detail.jsx"),
    read("../app/components/cartoon-series-detail.jsx"),
    read("../app/components/media-player.jsx"),
    read("../app/components/cartoon-media-player.jsx")
  ]);
  assert.match(app, /catalogRetryVersion, setCatalogRetryVersion/);
  assert.match(app, /searchRetryVersion, setSearchRetryVersion/);
  assert.match(app, /setSearchRetryVersion\(\(version\) => version \+ 1\)[\s\S]*?Try again/);
  assert.match(app, /catalogRetryVersion\]\)/);
  assert.match(cartoons, /retryVersion\]\)/);
  assert.match(cartoons, /setRetryVersion\(\(version\) => version \+ 1\)/);
  assert.match(upcoming, /loadItems\(controller\.signal\);\s*return \(\) => controller\.abort\(\);\s*\}, \[loadItems, retryVersion\]\)/);
  assert.match(upcoming, /setRetryVersion\(\(version\) => version \+ 1\)/);
  assert.match(upcoming, /document\.addEventListener\("visibilitychange", refreshWhenVisible\)/);
  assert.match(upcoming, /window\.addEventListener\("online", refreshWhenVisible\)/);
  assert.match(tv, /\[tmdbId, retryVersion\]/);
  assert.match(tv, /seasonRetryVersion\]\)/);
  assert.match(anime, /\[malId, retryVersion\]/);
  assert.match(cartoonSeries, /\[tmdbId, retryVersion\]/);
  assert.match(cartoonSeries, /seasonRetryVersion\]\)/);
  assert.match(seriesPlayer, /playbackRetryVersion\]\)/);
  assert.match(cartoonPlayer, /playbackRetryVersion\]\)/);
  assert.match(seriesPlayer, /Try again/);
  assert.match(cartoonPlayer, /Try again/);
});

test("admin catalog managers separate loading errors from mutation errors and can retry", async () => {
  const [announcements, upcomingManager] = await Promise.all([
    read("../app/components/announcement-manager.jsx"),
    read("../app/components/upcoming-manager.jsx")
  ]);
  assert.match(announcements, /setLoadError\(loadError\.message/);
  assert.match(announcements, /loadError &&[\s\S]*?onClick=\{\(\) => load\(true\)\}/);
  assert.match(upcomingManager, /setLoadError\(loadError\.message/);
  assert.match(upcomingManager, /loadError &&[\s\S]*?onClick=\{\(\) => loadItems\(\)\}/);
});

test("Movie discovery falls back when recent exclusions exhaust the catalog and avoids an empty load-more state", async () => {
  const api = await read("../src/app.js");
  const app = await read("../app/components/situla-app.jsx");
  const discoverStart = api.indexOf("app.get('/api/movies/discover'");
  const discoverEnd = api.indexOf("app.get('/api/search'", discoverStart);
  const discover = api.slice(discoverStart, discoverEnd);
  assert.match(discover, /if \(excludedIds\.length && \(!result\.items\?\.length \|\| total === 0\)\)/);
  assert.match(discover, /Movie\.aggregate\(\[\s*\{ \$match: baseFilter \},\s*\{ \$sort: HOME_MOVIE_DISCOVERY_SORT \},\s*\{ \$facet: facets \}\s*\]\)/);
  assert.match(discover, /if \(!result\.items\?\.length && total > 0\)/);
  assert.match(discover, /Movie\.find\(baseFilter\)/);
  assert.match(discover, /featured: result\.featured\?\.length \? result\.featured : \[fallbackItems\[0\]\]/);
  assert.match(app, /if \(isDiscover && !items\.length && \(recentIds\.length > 0 \|\| Number\(payload\.pagination\?\.total\) > 0\)\)/);
  assert.match(app, /fetch\("\/api\/movies\?page=1&limit=10"/);
  assert.match(app, /const hasMoreMovies = movies\.length > 0 && movies\.length < moviesTotal/);
});

test("TV and Anime initial catalog requests rotate to a random first batch", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const api = await read("../src/app.js");
  assert.match(app, /\/api\/tv\?page=1&limit=10&random=true/);
  assert.match(app, /\/api\/anime\?page=1&limit=10&random=true/);
  assert.match(app, /readRecentCatalogIds\(recentKey\)/);
  assert.match(app, /rememberRecentCatalogIds\(recentKey/);
  assert.match(api, /publicFilter\.imdbId = \{ \$nin: excludedIds, \$regex: IMDB_ID \}/);
});

test("TV and Anime load-more requests exclude already visible canonical IDs", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const api = await read("../src/app.js");
  assert.match(app, /exclude: tvShows\.map\(\(item\) => item\.tmdbId\)/);
  assert.match(app, /exclude: animeShows\.map\(\(item\) => item\.malId\)/);
  assert.match(app, /current\.map\(\(item\) => Number\(item\.tmdbId\)\)/);
  assert.match(app, /current\.map\(\(item\) => Number\(item\.malId\)\)/);
  assert.match(app, /rememberRecentCatalogIds\("situla:recent-catalog:tv", nextItems\.map\(\(item\) => item\.tmdbId\)\)/);
  assert.match(app, /rememberRecentCatalogIds\("situla:recent-catalog:anime", nextItems\.map\(\(item\) => item\.malId\)\)/);
  assert.match(app, /rememberRecentCatalogIds\(recentKey, nextItems\.map\(\(item\) => item\.imdbId\)\)/);
  assert.doesNotMatch(app, /current\.map\(\(item\) => item\.imdbId\)/);
  assert.match(api, /randomFilter\.tmdbId = \{ \$nin: excludedIds, \$type: 'number', \$gt: 0 \}/);
  assert.match(api, /randomFilter\.malId = \{ \$nin: excludedIds, \$type: 'number', \$gt: 0 \}/);
  assert.equal((api.match(/\$sample: \{ size: limit \}/g) || []).length, 3);
});

test("global search uses shared type/year filters and direct media navigation", async () => {
  const api = await read("../src/app.js");
  const app = await read("../app/components/situla-app.jsx");
  const css = await read("../app/globals.css");
  assert.match(api, /app\.get\('\/api\/search'/);
  assert.match(api, /buildSearchYearFilter/);
  assert.match(api, /rankSearchResults\(uniqueItems, query\)/);
  assert.match(api, /candidateLimit/);
  assert.match(api, /fuzzyPattern/);
  assert.match(api, /Promise\.allSettled\(\[textTask, partialTask\]\)/);
  assert.match(api, /hasMoreCandidate/);
  assert.match(api, /hasMore/);
  assert.match(app, /className="search-overlay"/);
  assert.match(app, /role="dialog" aria-modal="true"/);
  assert.match(app, /searchRecommendations/);
  assert.match(app, /searchDisplayItems/);
  assert.doesNotMatch(app, /search-type-filters|search-year-filter|search-sort-filter/);
  assert.match(app, /search-filter-toggle/);
  assert.match(app, /search-filter-panel/);
  assert.match(app, /searchGenre/);
  assert.match(app, /searchInput\.trim\(\)\.length < 2/);
  assert.match(app, /setSearchInput\(event\.target\.value\)/);
  assert.match(app, /loadMoreSearch/);
  assert.match(app, /onClick=\{\(\) => openSearchResult\(item\)\}/);
  assert.match(app, /router\.push\("\/watch\/" \+ encodeURIComponent\(imdbId\)\)/);
  assert.match(app, /router\.push\("\/tv\/" \+ tmdbId\)/);
  assert.match(app, /router\.push\("\/anime\/" \+ encodeURIComponent\(malId\)\)/);
  assert.match(css, /\.search-dialog-input \{/);
  assert.match(css, /\.search-recommendation-label/);
  assert.match(css, /\.search-filter-panel \{/);
  assert.match(css, /\.search-filter-toggle \{/);
  assert.doesNotMatch(api, /activeGroups.*Math\.random\(\)/s);
});

test("premium and standard plans share the same horizontal mixed Home discovery shelves", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const homeDiscovery = await read("../src/home-discovery.js");
  const homeStart = app.indexOf('className="home-mode-panel"');
  const homeEnd = app.indexOf('<div className="kids-mode-panel"', homeStart);
  const normalHome = app.slice(homeStart, homeEnd);

  assert.match(homeDiscovery, /const topTvShows = takeUniqueHomeItems\([\s\S]*?premiumCatalog\s*\?\s*\(a, b\) => homeReleaseDate\(b\) - homeReleaseDate\(a\)/);
  assert.match(homeDiscovery, /const topAnimeShows = takeUniqueHomeItems\([\s\S]*?premiumCatalog\s*\?\s*\(a, b\) => homeReleaseDate\(b\) - homeReleaseDate\(a\)/);
  assert.match(normalHome, /homeEditorialShelves\.filter/);
  assert.match(normalHome, /title="Continue watching"/);
  assert.match(app, /title: "Trending now"/);
  assert.doesNotMatch(normalHome, /home-scroll-feed|catalog-grid/);
  assert.doesNotMatch(normalHome, /<SeriesShelf|<MovieShelf|<MixedSeriesShelf|home-mixed-shelf|home-genre-row/);
});

test("catalog loading is bounded and off-screen image/grid work is deferred", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const css = await read("../app/globals.css");
  assert.match(app, /AbortSignal\.timeout\(30_000\)/);
  assert.match(app, /AbortSignal\.timeout\(20_000\)/);
  assert.match(app, /loadMoreLock\.current/);
  assert.match(app, /loading="lazy"/);
  assert.match(app, /decoding="async"/);
  assert.match(css, /\.catalog-grid > \* \{[\s\S]*?content-visibility:auto/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.doesNotMatch(app, /document\.visibilityState !== "visible" \|\| isScrollingRef\.current/);
  assert.doesNotMatch(app, /\}, 10000\)/);
  assert.doesNotMatch(app, /CatalogSpotlight|catalogSpotlight/);
});

test("one seed command runs the full catalogue ingestion and public-signal refresh pipeline", async () => {
  const pkg = JSON.parse(await read("../package.json"));
  const runner = await read("../scripts/seed.js");
  const refresh = await read("../scripts/refresh-catalog-market-data.js");
  assert.equal(pkg.scripts.seed, "node scripts/seed.js");
  assert.equal(pkg.scripts["seed:cartoons"], "node scripts/seed-cartoons.js");
  assert.equal(Object.keys(pkg.scripts).filter((key) => key.startsWith("seed:")).length, 1);
  assert.match(runner, /seedOfflineCatalog/);
  assert.match(runner, /seedMovieAdditions/);
  assert.match(runner, /seedTvSeries/);
  assert.match(runner, /refreshCatalogMarketData/);
  assert.match(refresh, /graphql\.anilist\.co/);
  assert.match(refresh, /v3-cinemeta\.strem\.io/);
  assert.match(refresh, /api\.tvmaze\.com/);
  assert.doesNotMatch(refresh, /api\.jikan\.moe|datasets\.imdbws\.com/);
});

test("search is rendered above the app through a body portal and uses responsive header controls", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const css = await read("../app/globals.css");
  assert.match(app, /import \{ createPortal \} from "react-dom"/);
  assert.ok(app.indexOf("createPortal(") > app.indexOf("</header>"));
  assert.match(app, /createPortal\([\s\S]*document\.body/);
  assert.match(app, /className="header-search search-box header-search-trigger"/);
  assert.match(app, /aria-haspopup="dialog"/);
  assert.doesNotMatch(app, /<label className="header-search search-box"/);
  assert.match(css, /@media \(max-width:1100px\)[\s\S]*?\.header-search-trigger[\s\S]*?header-search-label \{ display:none; \}/);
  assert.match(css, /\.search-overlay \{[\s\S]*?z-index:1200/);
});

test("watch title lockup has compact spacing and a restrained responsive size", async () => {
  const css = await read("../app/globals.css");
  assert.match(css, /\.watch-topbar \.watch-title \{[\s\S]*?gap:2px/);
  assert.match(css, /\.watch-title h1 \{[\s\S]*?margin:0;[\s\S]*?font-size:clamp\(12px,1\.05vw,15px\)/);
  assert.match(css, /@media \(max-width:620px\)[\s\S]*?\.watch-title h1 \{[\s\S]*?font-size:12px/);
});

test("TV and Anime detail pages share the adaptive cinematic detail system", async () => {
  const tv = await read("../app/tv/[tmdbId]/detail.jsx");
  const anime = await read("../app/anime/[malId]/detail.jsx");
  const css = await read("../app/globals.css");
  for (const source of [tv, anime]) {
    assert.match(source, /series-detail-page/);
    assert.match(source, /series-detail-hero/);
    assert.match(source, /series-detail-layout/);
    assert.match(source, /series-detail-poster/);
    assert.match(source, /series-detail-description/);
    assert.match(source, /series-detail-panel/);
  }
  assert.match(css, /@media \(max-width:767px\)[\s\S]*?\.series-detail-layout \{ grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css, /@media \(min-width:1500px\)/);
  assert.match(css, /@media \(orientation:landscape\) and \(max-height:560px\)/);
});

test("TV and Anime catalogue cards keep metadata but hide synopsis outside detail pages", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const tvDetail = await read("../app/tv/[tmdbId]/detail.jsx");
  const animeDetail = await read("../app/anime/[malId]/detail.jsx");
  const css = await read("../app/globals.css");
  assert.match(app, /className=\{"movie-card series-card series-card-" \+ kind \+ \(cardClassName \? " " \+ cardClassName : ""\)\}/);
  assert.match(app, /series-card-category/);
  assert.doesNotMatch(app, /series-card-description|const synopsis = isTv/);
  assert.doesNotMatch(css, /series-card-description/);
  assert.match(tvDetail, /series-detail-description/);
  assert.match(animeDetail, /series-detail-description/);
  assert.match(app, /catalog-page-layout/);
});

test("movie, TV, and Anime cards have direct routes and preserve click metadata without double navigation", async () => {
  const app = await read("../app/components/situla-app.jsx");
  assert.match(app, /function movieCardHref\(movie\)/);
  assert.match(app, /"\/watch\/" \+ encodeURIComponent\(imdbId\)/);
  assert.match(app, /function seriesCardHref\(item, kind\)/);
  assert.match(app, /"\/tv\/" \+ tmdbId/);
  assert.match(app, /"\/anime\/" \+ encodeURIComponent\(malId\)/);
  assert.match(app, /className="media-open-button block w-full text-left"/);
  assert.match(app, /onOpen\?\.\(movie\);/);
  assert.match(app, /onOpen\?\.\(item, kind\);/);
  assert.doesNotMatch(app, /onOpen\?\.\(movie, \{ navigate: false \}\)/);
  assert.doesNotMatch(app, /onOpen\?\.\(item, kind, \{ navigate: false \}\)/);
  assert.match(app, /const openMovie = useCallback\(\(movie, \{ navigate = true \} = \{\}\) =>/);
  assert.match(app, /const openTvSeries = useCallback\(\(series, \{ navigate = true \} = \{\}\) =>/);
  assert.match(app, /const openAnimeSeries = useCallback\(\(series, \{ navigate = true \} = \{\}\) =>/);
});


test("TV and Anime series cards both share their poster, title, and canonical detail link", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const css = await read("../app/globals.css");
  const seriesCard = app.slice(app.indexOf("function SeriesCard"), app.indexOf("function SeriesShelf"));
  assert.match(seriesCard, /const isAnime = kind === "anime"/);
  assert.match(seriesCard, /if \(!href \|\| \(!isTv && !isAnime\) \|\| sharePreparing\) return/);
  assert.match(seriesCard, /const shareTitle = title \|\| \(isTv \? "TV series" : "Anime"\)/);
  assert.match(seriesCard, /const posterUrl = item\.posterUrl \|\| item\.posterFallbackUrl/);
  assert.match(seriesCard, /\{\(isTv \|\| isAnime\) && href &&/);
  assert.match(seriesCard, /title=\{"Share poster and " \+ \(isTv \? "TV series" : "Anime"\) \+ " link"\}/);
  assert.match(app, /navigator\.canShare\(data\)/);
  assert.match(app, /new File\(\[blob\]/);
  assert.match(app, /navigator\.share\(data\)/);
  assert.match(app, /navigator\.clipboard\.writeText\(url\)/);
  assert.match(app, /"\/anime\/" \+ encodeURIComponent\(malId\)/);
  assert.match(css, /\.series-card-tv \.save-button\{top:8px\}/);
  assert.match(css, /\.series-card-tv \.share-button\{top:47px\}/);
  assert.match(css, /\.series-card-tv \.share-feedback\{top:85px\}/);
});

test("Movie, TV and Anime shares attach poster files and keep exact detail links separate", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const api = await read("../src/app.js");
  const share = app.slice(app.indexOf("const SHARE_POSTER_CACHE_LIMIT"), app.indexOf("const MovieCard"));
  const movie = app.slice(app.indexOf("const MovieCard"), app.indexOf("function SeriesPosterImage"));
  const series = app.slice(app.indexOf("const SeriesCard"), app.indexOf("function SeriesShelf"));
  const proxy = api.slice(api.indexOf("async function readSharePosterBytes"), api.indexOf("app.route("));
  assert.match(share, /const data = \{ files: \[file\], title, text: title, url \}/);
  assert.match(share, /navigator\.canShare\(data\)/);
  assert.match(share, /navigator\.share\(data\)/);
  assert.doesNotMatch(share, /Poster:/);
  assert.match(share, /\/api\/share-poster\?url=/);
  assert.match(share, /new File\(\[blob\]/);
  assert.match(movie, /shareMediaCard\(\{ title, href, posterUrl \}\)/);
  assert.match(movie, /onPointerEnter=\{prepareSharePoster\}/);
  assert.match(series, /shareMediaCard\(\{ title: shareTitle, href, posterUrl \}\)/);
  assert.match(series, /item\.posterUrl \|\| item\.posterFallbackUrl/);
  assert.match(series, /onPointerEnter=\{prepareSharePoster\}/);
  assert.match(proxy, /normalizeSharePosterUrl/);
  assert.match(proxy, /detectSharePosterMimeType/);
  assert.match(proxy, /redirect: 'manual'/);
  assert.match(proxy, /SHARE_POSTER_MAX_BYTES/);
  assert.match(proxy, /Content-Type/);
});
 
test("mobile and tablet Movie, TV and Anime cards have room for titles, tags and controls", async () => {
  const css = await read("../app/globals.css");
  const responsiveCards = css.slice(css.lastIndexOf("/* Roomier touch catalog cards:"));
  assert.match(responsiveCards, /@media \(max-width:599px\)[\s\S]*?\.catalog-grid,[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(responsiveCards, /\.media-row > \.movie-card[\s\S]*?width:clamp\(140px,40vw,172px\)/);
  assert.match(responsiveCards, /@media \(min-width:600px\) and \(max-width:899px\)[\s\S]*?grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(responsiveCards, /width:clamp\(156px,20vw,190px\)/);
  assert.match(responsiveCards, /@media \(min-width:900px\) and \(max-width:1100px\)[\s\S]*?grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
});

test("Movie, TV and Anime catalogue cards use the same polished card and badge system", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const css = await read("../app/globals.css");
  const movieCard = app.slice(app.indexOf("const MovieCard"), app.indexOf("function SeriesPosterImage"));
  const seriesCard = app.slice(app.indexOf("const SeriesCard"), app.indexOf("function SeriesShelf"));
  const cardStyles = css.slice(css.indexOf("/* Premium catalogue polish:"));
  assert.match(movieCard, /className="movie-card"/);
  assert.match(seriesCard, /className=\{"movie-card series-card series-card-" \+ kind \+ \(cardClassName \? " " \+ cardClassName : ""\)\}/);
  assert.match(movieCard, /catalog-badge catalog-badge-/);
  assert.match(seriesCard, /catalog-badge catalog-badge-/);
  assert.match(cardStyles, /\.movie-card \{[\s\S]*?background:transparent/);
  assert.match(cardStyles, /\.movie-card \.movie-poster \{[\s\S]*?inset 0 1px 0/);
  assert.match(cardStyles, /\.movie-card \.catalog-badge::before \{[\s\S]*?display:none;[\s\S]*?content:none/);
  assert.match(cardStyles, /\.movie-card \.catalog-badge-hot/);
  assert.match(cardStyles, /\.movie-card \.catalog-badge-popular/);
  assert.match(cardStyles, /\.movie-card \.catalog-badge-featured/);
  assert.match(cardStyles, /\.movie-card \.series-card-meta \{[\s\S]*?border:0;[\s\S]*?background:transparent/);
  assert.match(cardStyles, /\.movie-card \.series-card-category/);
  assert.match(cardStyles, /\.movie-card:focus-within/);
  const baseMovieCard = cardStyles.slice(cardStyles.indexOf(".movie-card {"), cardStyles.indexOf(".movie-card > .media-open-button"));
  assert.doesNotMatch(baseMovieCard, /backdrop-filter:blur|background:linear-gradient\(155deg/);
  assert.match(css, /prefers-reduced-motion:reduce[\s\S]*?\.movie-card \.movie-poster img/);
});

test("mobile/tablet navigation uses a proportionate glass dock with seven default items and five Kids items", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const sidebar = await read("../app/components/site-sidebar.jsx");
  const css = await read("../app/globals.css");
  const bottomNav = app.slice(app.indexOf('<nav className={"bottom-nav"'));
  const workspaceNav = sidebar.slice(sidebar.indexOf('className={"bottom-nav site-workspace-mobile-nav"'));

  assert.ok(app.includes("SITE_KIDS_MOBILE_NAV_ITEMS, SITE_MOBILE_NAV_ITEMS, SiteSidebar"));
  assert.ok(bottomNav.includes("(kidsMode ? SITE_KIDS_MOBILE_NAV_ITEMS : SITE_MOBILE_NAV_ITEMS).map"));
  assert.ok(workspaceNav.includes("(activeKidsMode ? SITE_KIDS_MOBILE_NAV_ITEMS : SITE_MOBILE_NAV_ITEMS).map"));
  assert.ok(workspaceNav.includes('className={"nav-button site-workspace-mobile-link"'));
  assert.doesNotMatch(bottomNav, /navigateBack|setSearchOpen|>Search</);
  assert.ok(css.includes("grid-template-columns:repeat(7,minmax(0,1fr)) !important;"));
  assert.ok(css.includes(".bottom-nav.is-kids-nav { grid-template-columns:repeat(5,minmax(0,1fr)) !important; }"));

  const finalDock = css.slice(css.lastIndexOf("/* Situla navigation glass system:"));
  assert.ok(finalDock.includes("left:50% !important;"));
  assert.ok(finalDock.includes("transform:translateX(-50%) !important;"));
  assert.ok(finalDock.includes("width:min(940px,calc(100% - 44px)) !important;"));
  assert.ok(finalDock.includes("backdrop-filter:blur(14px) saturate(148%) !important;"));
  assert.match(finalDock, /\.bottom-nav \.nav-button\.active::before/);
});

test("page text remains selectable while controls prevent accidental selection", async () => {
  const css = await read("../app/globals.css");
  assert.match(css, /body\s*\{[^}]*user-select:\s*text/s);
  assert.match(css, /button\s*\{[^}]*user-select:\s*none/s);
  assert.doesNotMatch(css, /\*,\s*\*::before,\s*\*::after\s*\{[^}]*user-select:\s*none\s*!important/s);
});

test("Settings history cards resume the exact saved movie, TV, or Anime route", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const utility = await read("../src/watch-history.js");
  assert.match(app, /createHistoryResumeTarget\(item\)/);
  assert.match(app, /className="history-resume"/);
  assert.match(app, /onClick=\{\(\) => resumeHistoryItem\(item\)\}/);
  assert.match(app, /localStorage\.setItem\(target\.storageKey/);
  assert.match(app, /router\.push\(target\.href\)/);
  assert.match(utility, /"\/watch\/" \+ encodeURIComponent\(imdbId\)/);
  assert.match(utility, /"\/watch\/tv\/" \+ tmdbId \+ "\/" \+ season \+ "\/" \+ episode/);
  assert.match(utility, /"\/watch\/anime\/" \+ malId \+ "\/" \+ episode \+ "\/" \+ audio/);
});

test("Settings About credits media identifier sources and links the Premium entry to plans", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const css = await read("../app/globals.css");
  const about = app.slice(app.indexOf('<div className="about-situla-card'), app.indexOf("SITULA · WEB APP"));

  assert.match(about, /POWERED BY/);
  assert.match(about, /IMDb[\s\S]*?Movie identifiers/);
  assert.match(about, /TMDB[\s\S]*?TV series identifiers/);
  assert.match(about, /MyAnimeList[\s\S]*?Anime identifiers/);
  assert.match(about, /src="https:\/\/cdn\.simpleicons\.org\/imdb\/F5C518"/);
  assert.match(about, /src="https:\/\/cdn\.simpleicons\.org\/themoviedatabase\/01B4E4"/);
  assert.match(about, /src="https:\/\/cdn\.simpleicons\.org\/myanimelist\/2E51A2"/);
  assert.match(about, /href="\/plans" className="premium-coming-soon premium-plan-link"/);
  assert.match(about, /MousePointerClick/);
  assert.match(about, /VIEW PLANS/);
  assert.match(about, /premium-status premium-status-available">AVAILABLE/);
  assert.doesNotMatch(about, /TMDB API|COMING SOON/);
  assert.match(css, /@keyframes premium-pointer-tap/);
  assert.match(css, /\.premium-plan-link:active/);
  assert.match(css, /\.premium-plan-pointer \{ animation:none; \}/);
});

test("TV and Anime cards expose the same Save control as Movie cards and feed one My List", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const seriesCard = app.slice(app.indexOf("function SeriesCard"), app.indexOf("function SeriesShelf"));
  assert.match(seriesCard, /onSave\?\.\(item, kind\)/);
  assert.match(seriesCard, /className=\{"save-button" \+ \(saved \? " saved" : ""\)\}/);
  assert.match(seriesCard, /aria-pressed=\{saved\}/);
  assert.match(app, /onSave=\{toggleSaved\} saved=\{savedIds\.has\(savedMediaKey\(item, "tv"\)\)\}/);
  assert.match(app, /onSave=\{toggleSaved\} saved=\{savedIds\.has\(savedMediaKey\(item, "anime"\)\)\}/);
  assert.match(app, /normalizeSavedMediaList\(saved\)/);
  assert.doesNotMatch(app, /savedIds\.has\(featured\.imdbId\)/);
  assert.match(app, /visibleSavedMovies\.map\(\(item\) => \{/);
  assert.match(app, /kind === "tv" \? openTvSeries : openAnimeSeries/);
  assert.match(app, /Tap the bookmark on any movie, TV series, or anime to save it here\./);
});

test("saved-media helpers preserve legacy movie saves and toggle TV and Anime independently", async () => {
  const { normalizeSavedMediaList, savedMediaKey, toggleSavedMedia } = await import("../src/saved-media.js");
  const legacyMovie = { imdbId: "tt1234567", title: "Movie" };
  const tv = { tmdbId: 123, title: "Series" };
  const anime = { malId: 123, title: "Anime" };
  let saved = normalizeSavedMediaList([legacyMovie]);
  saved = toggleSavedMedia(saved, tv, "tv");
  saved = toggleSavedMedia(saved, anime, "anime");
  assert.deepEqual(saved.map((item) => savedMediaKey(item)), ["anime:123", "tv:123", "movie:tt1234567"]);
  saved = toggleSavedMedia(saved, tv, "tv");
  assert.deepEqual(saved.map((item) => savedMediaKey(item)), ["anime:123", "movie:tt1234567"]);
});

test("catalog refresh failures retain previously rendered Movie, TV and Anime items", async () => {
  const app = await read("../app/components/situla-app.jsx");
  assert.match(app, /Keep previously rendered posters available during a weak connection/);
  assert.match(app, /if \(tvResult.status === "fulfilled"\) setHomeTvShows\(tvResult.value\)/);
  assert.match(app, /if \(animeResult.status === "fulfilled"\) setHomeAnimeShows\(animeResult.value\)/);
  assert.doesNotMatch(app, /TV and anime picks are temporarily unavailable/);
  assert.doesNotMatch(app, /if \(tab === "tv"\) setTvShows\(\[\]\)/);
  assert.doesNotMatch(app, /else setAnimeShows\(\[\]\)/);
});

test("load-more failures keep current catalog cards and do not surface raw server or timeout messages", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const loadMore = app.slice(app.indexOf("async function loadMore"), app.indexOf("function removeHistoryItem"));
  assert.match(loadMore, /const hasExistingItems = tab === "tv"/);
  assert.match(loadMore, /Your current titles are still available/);
  assert.match(loadMore, /setLoadMoreError\(statusMessage\)/);
  assert.match(loadMore, /Please try again/);
  assert.doesNotMatch(loadMore, /requestError\.message|setMovies\(\[\]\)|setTvShows\(\[\]\)|setAnimeShows\(\[\]\)/);
});


test("Movies, TV and Anime catalog pages remove the Home-only hero and keep catalog grids", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const movies = app.slice(app.indexOf('{tab === "movies" &&'), app.indexOf('{tab === "tv" &&'));
  const tv = app.slice(app.indexOf('{tab === "tv" &&'), app.indexOf('{tab === "anime" &&'));
  const anime = app.slice(app.indexOf('{tab === "anime" &&'), app.indexOf('{tab === "search" &&'));

  for (const section of [movies, tv, anime]) {
    assert.match(section, /aria-label="(?:Movies|TV series|Anime) catalog"/);
    assert.doesNotMatch(section, /className="section-heading"|EXPLORE THE CATALOG|WATCH BY SEASON & EPISODE|MYANIMELIST · SUB & DUB/);
    assert.doesNotMatch(section, /CatalogSpotlight|hero-card|home-hero-deck/);
  }
  assert.match(app, /tab === "movies" \? "movies-catalog-page"/);
});

test("all horizontal media shelves support mouse drag without blocking touch page scroll", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const css = await read("../app/globals.css");
  const dragHook = app.slice(app.indexOf("function useMediaRowPointerDrag"), app.indexOf("const SeriesCard"));
  const shelves = app.slice(app.indexOf("function SeriesShelf"), app.indexOf("function SkeletonCard"));

  assert.match(dragHook, /event\.pointerType !== "mouse"/);
  assert.match(dragHook, /setPointerCapture/);
  assert.match(dragHook, /suppressClick/);
  assert.equal((shelves.match(/onPointerDown=\{shelfDrag\.onPointerDown\}/g) || []).length, 3);
  assert.match(css, /\.media-row \{[\s\S]*?touch-action:pan-x pan-y pinch-zoom;/);
  assert.match(css, /-webkit-overflow-scrolling:touch/);
  assert.match(css, /\.media-row\.is-pointer-dragging/);
});

test("catalog card titles and TV/Anime metadata wrap cleanly at mobile and tablet widths", async () => {
  const css = await read("../app/globals.css");
  const responsivePolish = css.slice(css.lastIndexOf("/* Professional finish:"));
  assert.match(responsivePolish, /\.catalog-grid \.movie-card h3[\s\S]*?white-space:normal !important/);
  assert.match(responsivePolish, /-webkit-line-clamp:2/);
  assert.match(responsivePolish, /\.catalog-grid \.movie-card \.series-card-meta/);
  assert.match(responsivePolish, /\.movies-catalog-page,[\s\S]*?\.tv-catalog-page,[\s\S]*?\.anime-catalog-page/);
  assert.match(responsivePolish, /:is\(button,a,\[role="button"\]\):focus-visible/);
  assert.match(responsivePolish, /:where\(\.search-dialog,\.history-card,\.about-situla-card/);
});


test("Movie, TV and Anime card badges, ratings and save/share controls scale with card size", async () => {
  const css = await read("../app/globals.css");
  const sizes = css.slice(css.lastIndexOf("/* Balanced media-card controls:"));

  assert.match(sizes, /container-type:inline-size/);
  assert.match(sizes, /\.movie-card \.catalog-badge[\s\S]*?min-height:27px[\s\S]*?font-size:11px/);
  assert.match(sizes, /font-size:clamp\(11px,6cqi,14px\)/);
  assert.match(sizes, /\.movie-card \.rating-pill[\s\S]*?font-size:12px/);
  assert.match(sizes, /font-size:clamp\(12px,6\.2cqi,14px\)/);
  assert.match(sizes, /width:clamp\(37px,20cqi,46px\)/);
  assert.match(sizes, /width:clamp\(19px,9cqi,22px\) !important/);
  assert.match(sizes, /\.movie-card\.series-card-tv > \.share-button/);
});


test("card title-to-metadata spacing stays compact across Movie, TV and Anime cards", async () => {
  const css = await read("../app/globals.css");

  assert.match(css, /\.movie-card h3 \{[\s\S]*?min-height:0 !important;[\s\S]*?margin-bottom:0 !important;/);
  assert.match(css, /\.movie-card \.media-open-button > p:not\(\.series-card-meta\):not\(\.series-card-category\) \{[\s\S]*?margin-top:4px !important;/);
  assert.match(css, /\.movie-card \.series-card-meta \{[\s\S]*?margin-top:4px;/);
  assert.match(css, /\.catalog-grid \.series-card h3 \{[\s\S]*?margin-top:4px;/);
  assert.match(css, /\.movie-card \.series-card-category \{[\s\S]*?margin-top:3px;/);
});
