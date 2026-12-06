import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { getPageSecurityPolicy } from "../src/page-security.js";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("every application page group receives its route-specific security policy", () => {
  const routes = [
    ["/admin", "admin"],
    ["/anime", "adult-catalog"],
    ["/anime/5114", "catalog-detail"],
    ["/browser-check", "browser-check"],
    ["/cartoons", "kids-catalog"],
    ["/cartoons/movies", "kids-catalog"],
    ["/cartoons/tv", "kids-catalog"],
    ["/cartoons/tv/123", "kids-detail"],
    ["/cartoons/watch/movie/123", "playback"],
    ["/cartoons/watch/tv/123/1/2", "playback"],
    ["/copyright", "public"],
    ["/login", "account"],
    ["/movies", "adult-catalog"],
    ["/plans", "public"],
    ["/profile", "account"],
    ["/saved", "account"],
    ["/search", "adult-catalog"],
    ["/settings", "account"],
    ["/suspended", "account"],
    ["/tv", "adult-catalog"],
    ["/tv/1399", "catalog-detail"],
    ["/upcoming", "account-activity"],
    ["/watch/tt0133093", "playback"],
    ["/watch/anime/5114/1/sub", "playback"],
    ["/watch/tv/1399/1/1", "playback"]
  ];

  for (const [path, expectedKind] of routes) {
    assert.equal(getPageSecurityPolicy(path).kind, expectedKind, path);
  }
});

test("personal and playback pages are never shared-cached or indexed", () => {
  for (const path of [
    "/admin", "/profile", "/saved", "/settings", "/upcoming",
    "/login", "/suspended", "/watch/tt0133093", "/cartoons/watch/movie/123"
  ]) {
    const policy = getPageSecurityPolicy(path);
    assert.equal(policy.private, true, path);
    assert.equal(policy.cacheControl, "private, no-store, max-age=0, must-revalidate", path);
    assert.equal(policy.xRobotsTag, "noindex, nofollow, noarchive", path);
  }

  for (const path of ["/anime/5114", "/tv/1399", "/cartoons/tv/123", "/browser-check"]) {
    assert.match(getPageSecurityPolicy(path).xRobotsTag, /noindex/);
  }
  assert.equal(getPageSecurityPolicy("/movies").cacheControl, null);
  assert.equal(getPageSecurityPolicy("/plans").xRobotsTag, null);
});

test("browser proxy applies the page policy without weakening the Brave gate", async () => {
  const proxy = await read("../proxy.js");
  assert.match(proxy, /isAllowedBrowserRequest/);
  assert.match(proxy, /hasVerifiedBraveCookie \|\| allowedByBrowser/);
  assert.match(proxy, /getPageSecurityPolicy\(pathname\)/);
  assert.match(proxy, /response\.headers\.set\("Cache-Control", policy\.cacheControl\)/);
  assert.match(proxy, /response\.headers\.set\("X-Robots-Tag", policy\.xRobotsTag\)/);
});

test("admin page checks the current database session and admin role before rendering", async () => {
  const page = await read("../app/admin/page.jsx");
  assert.match(page, /await cookies\(\)/);
  assert.match(page, /AuthSession\.findOne/);
  assert.match(page, /revokedAt: null/);
  assert.match(page, /User\.findById/);
  assert.match(page, /user\.role !== "admin"/);
  assert.match(page, /user\.status !== "active"/);
  assert.match(page, /force-dynamic/);
});

test("Normal and Kids cards share readable badge, action and rating dimensions", async () => {
  const app = await read("../app/components/situla-app.jsx");
  const cartoons = await read("../app/components/cartoons-catalog.jsx");
  const css = await read("../app/globals.css");
  assert.match(app, /className="movie-card" data-situla-card="true"/);
  assert.match(app, /className=\{"movie-card series-card series-card-"/);
  assert.match(cartoons, /className=\{"movie-card series-card series-card-tv"/);
  assert.match(css, /\.movie-card\[data-situla-card="true"\] > \.save-button[\s\S]*?width: 42px !important/);
  assert.match(css, /\.movie-card\[data-situla-card="true"\] > \.share-button[\s\S]*?height: 42px !important/);
  assert.match(css, /\.movie-card\[data-situla-card="true"\] \.catalog-badge[\s\S]*?font-size: 12px !important/);
  assert.match(css, /\.movie-card\[data-situla-card="true"\] \.rating-pill[\s\S]*?font-size: 12\.5px !important/);
  assert.match(app, /aria-pressed=\{Boolean\(saved\)\}/);
});
