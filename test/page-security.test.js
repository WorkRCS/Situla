import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { getPageSecurityPolicy } from "../src/page-security.js";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the unified /new app routes receive catalogue, account, detail and playback policies", () => {
  const routes = [
    ["/admin", "admin"],
    ["/browser-check", "browser-check"],
    ["/copyright", "public"],
    ["/suspended", "account"],
    ["/new", "adult-catalog"],
    ["/new/movies", "adult-catalog"],
    ["/new/tv", "adult-catalog"],
    ["/new/anime", "adult-catalog"],
    ["/new/cartoons", "kids-catalog"],
    ["/new/profile", "account"],
    ["/new/saved", "account"],
    ["/new/settings", "account"],
    ["/new/login", "account"],
    ["/new/title/movie/tt0133093", "catalog-detail"],
    ["/new/title/tv/1399", "catalog-detail"],
    ["/new/title/anime/5114", "catalog-detail"],
    ["/new/title/cartoon_tv/12345", "kids-detail"],
    ["/new/player/movie/tt0133093", "playback"],
    ["/new/player/tv/1399/2/8", "playback"],
    ["/new/player/anime/5114/64/dub", "playback"],
    ["/new/player/cartoon_tv/12345/1/2", "playback"]
  ];
  for (const [path, kind] of routes) assert.equal(getPageSecurityPolicy(path).kind, kind, path);
});

test("personal and playback pages are private, never shared-cached or indexed", () => {
  for (const path of [
    "/admin", "/new/profile", "/new/saved", "/new/settings", "/new/login",
    "/new/player/movie/tt0133093", "/new/player/tv/1399/2/8",
    "/new/player/anime/5114/64/dub"
  ]) {
    const policy = getPageSecurityPolicy(path);
    assert.equal(policy.private, true, path);
    assert.equal(policy.cacheControl, "private, no-store, max-age=0, must-revalidate", path);
    assert.equal(policy.xRobotsTag, "noindex, nofollow, noarchive", path);
  }
  for (const path of ["/new", "/new/movies", "/new/tv", "/new/anime", "/new/cartoons"]) {
    const policy = getPageSecurityPolicy(path);
    assert.equal(policy.private, false, path);
    assert.equal(policy.cacheControl, null, path);
  }
  assert.match(getPageSecurityPolicy("/browser-check").xRobotsTag, /noindex/);
});

test("the Brave browser proxy applies the route security policy without weakening its gate", async () => {
  const proxy = await read("../proxy.js");
  assert.match(proxy, /isAllowedBrowserRequest/);
  assert.match(proxy, /hasVerifiedBraveCookie \|\| allowedByBrowser/);
  assert.match(proxy, /getPageSecurityPolicy\(pathname\)/);
  assert.match(proxy, /response\.headers\.set\("Cache-Control", policy\.cacheControl\)/);
  assert.match(proxy, /response\.headers\.set\("X-Robots-Tag", policy\.xRobotsTag\)/);
});

test("the Admin page verifies the current database session and role before rendering", async () => {
  const page = await read("../app/admin/page.jsx");
  assert.match(page, /await cookies\(\)/);
  assert.match(page, /AuthSession\.findOne/);
  assert.match(page, /revokedAt: null/);
  assert.match(page, /User\.findById/);
  assert.match(page, /user\.role !== "admin"/);
});

test("the retained catalogue UI is the unified /new app, not the retired legacy shell", async () => {
  const app = await read("../app/components/new-cinema-app.jsx");
  assert.match(app, /new-media-card/);
  assert.match(app, /new-media-save/);
  assert.match(app, /new-media-share/);
  assert.match(app, /Kids Mode/);
  assert.doesNotMatch(app, /SitulaApp/);
});
