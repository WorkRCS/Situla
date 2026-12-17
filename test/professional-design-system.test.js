import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("visual layer does not override the existing page frame, desktop rail or scroll boundaries", async () => {
  const [design, globals] = await Promise.all([
    read("../app/situla-design-system.css"),
    read("../app/globals.css")
  ]);
  for (const selector of [".app-shell", ".home-page-layout", ".app-view-layout", ".home-main-column", ".app-view-main-column", ".bottom-nav"]) {
    assert.ok(!design.includes(selector + " {"), "visual layer must not redefine frame selector " + selector);
  }
  assert.match(globals, /\.site-sidebar\s*\{[\s\S]{0,1800}position:fixed/);
  assert.match(globals, /@media \(min-width:1101px\)[\s\S]{0,12000}\.home-page-layout/);
  assert.match(globals, /@media \(min-width:768px\) and \(max-width:1100px\)/);
  assert.match(globals, /@media \(max-width:767px\)/);
  assert.doesNotMatch(design, /\.site-app-header\s*\{[^}]*width\s*:/);
});

test("desktop header and content align to the same existing sidebar column", async () => {
  const globals = await read("../app/globals.css");
  assert.match(globals, /--site-sidebar-column:72px/);
  assert.match(globals, /width:calc\(100% - var\(--site-sidebar-column\)\)/);
  assert.match(globals, /margin-left:var\(--site-sidebar-column\)/);
  assert.match(globals, /\.home-page-layout\.is-sidebar-collapsed/);
  assert.match(globals, /\.site-sidebar\.home-sidebar\s*\{[\s\S]*?position:fixed/);
});

test("tablet header returns to the viewport edge when the desktop sidebar is hidden", async () => {
  const globals = await read("../app/globals.css");
  assert.match(globals, /@media \(min-width:768px\) and \(max-width:1100px\)[\s\S]{0,7000}\.home-page-layout/);
  assert.match(globals, /\.home-page-layout,\.app-view-layout\s*\{[\s\S]{0,400}display:block/);
  assert.match(globals, /\.home-page-layout\s*>\s*\.site-sidebar[\s\S]{0,100}display:none !important/);
  assert.doesNotMatch(designHeader(globals), /width:\s*calc\(100%\s*-\s*70px\)/);
});

function designHeader(source) {
  const i = source.indexOf("@media (min-width:768px) and (max-width:1100px)");
  return source.slice(i, i + 7000);
}

test("mobile page frame and fixed navigation are owned by the original responsive shell", async () => {
  const globals = await read("../app/globals.css");
  assert.match(globals, /@media \(max-width:767px\)[\s\S]{0,9000}\.home-page-layout/);
  assert.match(globals, /\.app-shell:has\(\.home-page-layout\)[\s\S]{0,1600}height:auto/);
  assert.match(globals, /\.bottom-nav[\s\S]{0,1200}position:fixed/);
  assert.match(globals, /\.bottom-nav\.is-kids-nav[^}]*grid-template-columns:repeat\(5/);
});

test("search popup and its input preserve the original portal and interaction behavior", async () => {
  const [app, design] = await Promise.all([
    read("../app/components/situla-app.jsx"),
    read("../app/situla-design-system.css")
  ]);
  assert.match(app, /createPortal\([\s\S]*className="search-overlay"/);
  assert.match(app, /role="dialog" aria-modal="true"/);
  assert.match(app, /className="header-search-shortcut"/);
  assert.match(app, /className=\{"search-filter-toggle"/);
  assert.match(design, /\.search-dialog/);
  assert.match(design, /\.suggestion-item/);
});

test("all primary pages use a consistent heading hierarchy without changing their content grid", async () => {
  const [app, cartoons, upcoming, design] = await Promise.all([
    read("../app/components/situla-app.jsx"),
    read("../app/components/cartoons-catalog.jsx"),
    read("../app/components/upcoming-section.jsx"),
    read("../app/situla-design-system.css")
  ]);
  assert.match(app, /function CatalogPageHeading/);
  for (const label of ["Movies", "TV Series", "Anime", "My List", "Settings"]) assert.ok(app.includes('title="' + label + '"'));
  assert.match(cartoons, /className="catalog-page-heading cartoon-catalog-page-heading"/);
  assert.match(upcoming, /className="upcoming-page-heading"/);
  assert.match(design, /\.catalog-page-heading/);
  assert.match(design, /\.upcoming-page-heading/);
});

test("public catalog headings hide item counts and the old collection label", async () => {
  const [app, cartoons, upcoming] = await Promise.all([
    read("../app/components/situla-app.jsx"),
    read("../app/components/cartoons-catalog.jsx"),
    read("../app/components/upcoming-section.jsx")
  ]);
  for (const source of [app, cartoons, upcoming]) {
    assert.doesNotMatch(source, /IN COLLECTION|APPROVED TITLES|catalog-page-total|upcoming-page-total/);
  }
  assert.doesNotMatch(upcoming, /items\.length \+ " titles"/);
});

test("streaming theme uses night-friendly obsidian surfaces, emerald-cyan accents, and glass", async () => {
  const [design, globals] = await Promise.all([
    read("../app/situla-design-system.css"),
    read("../app/globals.css")
  ]);
  assert.match(design, /--situla-v2-bg: #07090e/);
  assert.match(design, /--situla-v2-accent: #00f5a0/);
  assert.match(design, /--situla-v2-glass: rgba\(11,15,23,\.75\)/);
  assert.match(design, /\.gold-button,.browser-check-action[\s\S]*?background:#fff/);
  assert.match(design, /\.movie-card\[data-situla-card="true"\]:hover \.movie-poster img[\s\S]*?transform:scale3d\(1\.06,1\.06,1\)/);
  assert.match(globals, /--background: #07090e/);
  assert.match(globals, /--accent: #00f5a0/);
});

test("player, browser verification, suspended and copyright views share the presentation layer", async () => {
  const [browser, player, cartoonPlayer, suspended, copyright, design] = await Promise.all([
    read("../app/browser-check/page.jsx"),
    read("../app/components/media-player.jsx"),
    read("../app/components/cartoon-media-player.jsx"),
    read("../app/components/suspended-page.jsx"),
    read("../app/copyright/page.jsx"),
    read("../app/situla-design-system.css")
  ]);
  assert.match(browser, /className="browser-check-page"/);
  assert.match(browser, /return \(\s*<main className="browser-check-page"/);
  assert.match(player, /WatchPlayerChrome/);
  assert.match(cartoonPlayer, /WatchPlayerChrome/);
  assert.doesNotMatch(player, /className="series-watch-context"/);
  assert.doesNotMatch(cartoonPlayer, /className="watch-topbar"/);
  assert.match(suspended, /className="suspended-page"/);
  assert.match(copyright, /className="copyright-page"/);
  assert.match(design, /\.browser-check-card/);
  assert.match(design, /\.suspended-page/);
  assert.match(design, /\.copyright-policy-card/);
});

test("responsive visual refinements do not introduce alternate grid column counts", async () => {
  const design = await read("../app/situla-design-system.css");
  assert.doesNotMatch(design, /grid-template-columns/);
  assert.doesNotMatch(design, /width:\s*calc\(100%\s*-\s*(?:70px|78px|232px)\)/);
  assert.match(design, /@media \(max-width:767px\)/);
  assert.match(design, /prefers-reduced-motion:reduce/);
});

test("page text and form fields remain selectable while touch controls respond directly", async () => {
  const globals = await read("../app/globals.css");
  assert.doesNotMatch(globals, /\*,\s*\*::before,\s*\*::after\s*\{[^}]*user-select:\s*none\s*!important/s);
  assert.match(globals, /body\s*\{[^}]*user-select:\s*text/s);
  assert.match(globals, /button\s*\{[^}]*user-select:\s*none/s);
  assert.match(globals, /:where\(button,\s*a,\s*\[role="button"\],\s*input,\s*select,\s*textarea\)\s*\{[^}]*touch-action:\s*manipulation/s);
});

test("mobile search respects device safe areas and touch controls meet minimum tap size", async () => {
  const design = await read("../app/situla-design-system.css");
  assert.match(design, /@media \(max-width:767px\)[\s\S]*?env\(safe-area-inset-top\)[\s\S]*?env\(safe-area-inset-bottom\)/);
  assert.match(design, /\.search-dialog-input input \{ font-size:16px; \}/);
  assert.match(design, /\.account-input-wrap input \{ font-size:16px; \}/);
  assert.match(design, /@media \(hover:none\), \(pointer:coarse\)[\s\S]*?\.ui-button-icon-size \{ width:44px; height:44px; min-height:44px; \}/);
  assert.match(design, /\.search-dialog-close \{ width:44px; height:44px; \}/);
  assert.match(design, /\.search-dialog-input button \{ width:44px; height:44px; min-height:44px; \}/);
  assert.match(design, /\.search-dialog-footer \.search-load-more \{ min-height:44px; \}/);
  assert.match(design, /\.account-password-toggle,[\s\S]*?\.watch-control \{ width:44px; height:44px; min-height:44px; \}/);
  assert.match(design, /\.search-dialog-input input,\s*\.account-input-wrap input \{ font-size:16px; \}/);
  assert.match(design, /\.history-remove,[\s\S]*?\.admin-inner-tabs button \{ min-height:44px; \}/);
  assert.match(design, /\.site-app-header \.header-avatar-trigger,[\s\S]*?flex-basis:44px;/);
  assert.match(design, /\.search-overlay,\s*\.ui-card \{ -webkit-backdrop-filter:none; backdrop-filter:none; \}/);
  assert.match(design, /\.catalog-retry-link \{ min-height:44px; padding-inline:8px; \}/);
  assert.match(design, /@media \(prefers-reduced-motion:reduce\)[\s\S]*?animation-duration:\.01ms !important;[\s\S]*?transition-duration:\.01ms !important;/);
});


test("the active layout loads the unified /new visual system without legacy design sheets", async () => {
  const [layout, css] = await Promise.all([
    read("../app/layout.jsx"),
    read("../app/new-cinema.css")
  ]);
  assert.match(layout, /import "\.\/globals\.css";\s*import "\.\/new-cinema\.css";/);
  assert.doesNotMatch(layout, /situla-design-system|situla-layout-system|situla-cinema/);
  assert.match(css, /--new-bg:/);
  assert.match(css, /\.new-header/);
  assert.match(css, /\.new-hero/);
  assert.match(css, /@media \(max-width:\s*767px\)/);
  assert.match(css, /@media \(prefers-reduced-motion:\s*reduce\)/);
});


test("header, sidebar and page content use the same desktop rail width and fixed vertical rhythm", async () => {
  const contract = await read("../app/situla-layout-system.css");
  assert.match(contract, /\.site-app-header\s*\{[\s\S]*?width:\s*calc\(100% - var\(--site-sidebar-column\)\)/);
  assert.match(contract, /\.home-page-layout,\s*\.app-view-layout\s*\{[\s\S]*?margin:\s*0 0 0 var\(--site-sidebar-column\)/);
  assert.match(contract, /\.site-sidebar\.home-sidebar,[\s\S]*?width:\s*var\(--site-sidebar-column\)/);
  assert.match(contract, /height:\s*calc\(var\(--situla-header-desktop\) \+ 1px\)/);
  assert.match(contract, /scrollbar-gutter:\s*stable/);
});

test("tablet and phone use full-width page frames and a safe-area-aware fixed dock", async () => {
  const contract = await read("../app/situla-layout-system.css");
  assert.match(contract, /\.home-page-layout,\s*\.app-view-layout\s*\{[\s\S]*?width:\s*100%[\s\S]*?margin:\s*0/);
  assert.match(contract, /\.site-sidebar\.home-sidebar,[\s\S]*?display:\s*none !important/);
  assert.match(contract, /min-height:\s*calc\(var\(--situla-dock-height\) \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(contract, /\.bottom-nav\.is-kids-nav,[\s\S]*?grid-template-columns:\s*repeat\(5/);
});

test("navigation chrome and home background do not continuously animate or resample blur", async () => {
  const contract = await read("../app/situla-layout-system.css");
  assert.match(contract, /\.site-app-header\s*\{[\s\S]*?backdrop-filter:\s*none !important/);
  assert.match(contract, /\.site-sidebar\.home-sidebar,[\s\S]*?backdrop-filter:\s*none !important/);
  assert.match(contract, /\.home-mode-panel,\s*\.cartoons-home-catalog\s*\{[\s\S]*?transition:\s*none !important/);
});
