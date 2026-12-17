import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the active /new sign-in keeps email, Google and password visibility controls", async () => {
  const [app, route] = await Promise.all([read("../app/components/new-cinema-app.jsx"), read("../app/login/page.jsx")]);
  assert.match(route, /redirect\("\/new\/login"\)/);
  assert.ok(app.includes('className="new-login-form"'));
  assert.ok(app.includes('type="email"'));
  assert.ok(app.includes('autoComplete="current-password"'));
  assert.ok(app.includes("Continue with email"));
  assert.ok(app.includes("Continue with Google"));
  assert.ok(app.includes("loginPasswordVisible"));
  assert.ok(app.includes("/api/auth/email"));
  assert.ok(app.includes("/api/auth/logout"));
});

test("the active /new profile shows unlimited access and local account controls", async () => {
  const [app, route] = await Promise.all([read("../app/components/new-cinema-app.jsx"), read("../app/profile/page.jsx")]);
  assert.match(route, /redirect\("\/new\/profile"\)/);
  assert.ok(app.includes("<strong>Unlimited</strong>"));
  assert.ok(app.includes("Watch history"));
  assert.ok(app.includes("My List"));
  assert.ok(app.includes("async function logout()"));
  assert.ok(app.includes("Sign out"));
  assert.doesNotMatch(app, /PremiumUpgradeModal|PREMIUM_BILLING|planId/);
});

test("legacy account and catalogue URLs redirect into the unified /new experience", async () => {
  const routes = [
    ["../app/login/page.jsx", "/new/login"], ["../app/profile/page.jsx", "/new/profile"],
    ["../app/movies/page.jsx", "/new/movies"], ["../app/tv/page.jsx", "/new/tv"],
    ["../app/anime/page.jsx", "/new/anime"], ["../app/saved/page.jsx", "/new/saved"],
    ["../app/settings/page.jsx", "/new/settings"]
  ];
  for (const [path, destination] of routes) {
    const source = await read(path);
    assert.ok(source.includes('redirect("' + destination + '")'), path + " should redirect");
  }
});

test("the active header exposes search, account navigation and Kids Mode on mobile and desktop", async () => {
  const [app, css, layout] = await Promise.all([
    read("../app/components/new-cinema-app.jsx"), read("../app/new-cinema.css"), read("../app/layout.jsx")
  ]);
  assert.ok(app.includes('className="new-search-trigger"'));
  assert.ok(app.includes('className={"new-kids-toggle"'));
  assert.ok(app.includes('aria-label="Kids Mode"'));
  assert.ok(app.includes('className="new-account-link"'));
  assert.ok(css.includes(".new-header .new-kids-toggle"));
  assert.ok(css.includes(".new-search-input:focus-within"));
  assert.ok(layout.includes("./new-cinema.css"));
  assert.doesNotMatch(layout, /situla-design-system|situla-layout-system|situla-cinema/);
});
