import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("design system is loaded after legacy styles and uses a local font stack without a remote font swap", async () => {
  const [layout, design] = await Promise.all([
    read("../app/layout.jsx"),
    read("../app/situla-design-system.css")
  ]);
  assert.ok(layout.indexOf('import "./globals.css"') < layout.indexOf('import "./situla-design-system.css"'));
  assert.match(design, /--situla-content-width/);
  assert.match(design, /Inter, ui-sans-serif, -apple-system/);
  assert.doesNotMatch(design, /@import\s+url\(|fonts\.googleapis\.com/);
});

test("the responsive frame keeps the workspace and content centered across desktop, tablet and mobile", async () => {
  const design = await read("../app/situla-design-system.css");
  assert.match(design, /width:min\(100%,1740px\)/);
  assert.match(design, /@media \(min-width:1101px\)/);
  assert.match(design, /@media \(min-width:768px\) and \(max-width:1100px\)/);
  assert.match(design, /@media \(max-width:767px\)/);
  assert.match(design, /margin-inline:auto/);
});

test("header search, keyboard shortcut and command palette retain accessible interactive controls", async () => {
  const [app, design] = await Promise.all([
    read("../app/components/situla-app.jsx"),
    read("../app/situla-design-system.css")
  ]);
  assert.match(app, /header-search-shortcut/);
  assert.match(app, /aria-haspopup="dialog"/);
  assert.match(app, /search-dialog-heading-copy/);
  assert.match(app, /search-dialog-input/);
  assert.match(app, /search-filter-toggle/);
  assert.match(design, /\.header-search-shortcut/);
  assert.match(design, /\.search-dialog/);
  assert.match(design, /\.suggestion-item/);
});

test("Movies, TV, Anime and Cartoon catalogues show the same structured page heading", async () => {
  const [app, cartoons, design] = await Promise.all([
    read("../app/components/situla-app.jsx"),
    read("../app/components/cartoons-catalog.jsx"),
    read("../app/situla-design-system.css")
  ]);
  assert.match(app, /function CatalogPageHeading/);
  for (const label of ["Movies","TV Series","Anime"]) assert.ok(app.includes('title="' + label + '"'));
  assert.match(cartoons, /className="catalog-page-heading cartoon-catalog-page-heading"/);
  assert.match(design, /\.catalog-page-heading/);
});

test("shared responsive card, hero, upcoming, profile, plans and admin primitives are defined", async () => {
  const design = await read("../app/situla-design-system.css");
  for (const selector of [
    '.movie-card[data-situla-card="true"]', ".home-hero-deck",
    ".upcoming-page", ".profile-content", ".plans-cards", ".admin-page"
  ]) assert.ok(design.includes(selector), "missing design surface " + selector);
  assert.match(design, /prefers-reduced-motion:reduce/);
});

test("the design layer restores text selection without interfering with form entry", async () => {
  const design = await read("../app/situla-design-system.css");
  assert.match(design, /\*,\*::before,\*::after\s*\{[\s\S]*?user-select:\s*auto !important/);
  assert.match(design, /input,textarea,\[contenteditable="true"\][\s\S]*?user-select:\s*text !important/);
});

test("skeleton cards and loading grids follow the new real-card geometry", async () => {
  const design = await read("../app/situla-design-system.css");
  assert.match(design, /\.skeleton-card \.movie-poster[\s\S]*?aspect-ratio:2\/3/);
  assert.match(design, /\.page-skeleton-grid[\s\S]*?repeat\(6,minmax\(0,1fr\)\)/);
  assert.match(design, /\.home-hero-deck-skeleton[\s\S]*?height:clamp\(335px/);
});


test("Saved, Settings and Upcoming pages have dedicated page identity and content counts", async () => {
  const [app, upcoming, design] = await Promise.all([
    read("../app/components/situla-app.jsx"),
    read("../app/components/upcoming-section.jsx"),
    read("../app/situla-design-system.css")
  ]);
  assert.match(app, /Everything you have saved, together in one place/);
  assert.match(app, /Your watch history, app information and viewing preferences/);
  assert.match(upcoming, /className="upcoming-page-heading"/);
  assert.match(upcoming, /className="upcoming-page-total"/);
  assert.match(design, /\.upcoming-page-heading/);
  assert.match(design, /\.history-card/);
});

test("series and anime cards have subtle category accents while sharing consistent media geometry", async () => {
  const design = await read("../app/situla-design-system.css");
  assert.match(design, /\.movie-card\.series-card-tv \.movie-poster/);
  assert.match(design, /\.movie-card\.series-card-anime \.movie-poster/);
  assert.match(design, /\.movie-card\[data-situla-card="true"\] \.movie-poster/);
  assert.match(design, /aspect-ratio:2\/3/);
});


test("standalone browser verification, player, suspended and copyright pages share the new app surface", async () => {
  const [browser, seriesPlayer, cartoonPlayer, suspended, copyright, design] = await Promise.all([
    read("../app/browser-check/page.jsx"),
    read("../app/components/media-player.jsx"),
    read("../app/components/cartoon-media-player.jsx"),
    read("../app/components/suspended-page.jsx"),
    read("../app/copyright/page.jsx"),
    read("../app/situla-design-system.css")
  ]);
  assert.match(browser, /className="browser-check-page"/);
  assert.match(browser, /className="browser-check-card"/);
  assert.match(seriesPlayer, /series-watch-context/);
  assert.match(cartoonPlayer, /watch-topbar/);
  assert.match(suspended, /className="suspended-page"/);
  assert.match(copyright, /className="copyright-page"/);
  assert.match(design, /\.watch-topbar/);
  assert.match(design, /\.browser-check-card/);
  assert.match(design, /\.suspended-page/);
  assert.match(design, /\.copyright-policy-card/);
});
