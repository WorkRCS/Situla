import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the single /new experience provides sign-in, profile and local account controls", async () => {
  const app = await read("../app/components/new-cinema-app.jsx");
  assert.match(app, /new-login-form/);
  assert.match(app, /type="email"/);
  assert.match(app, /autoComplete="current-password"/);
  assert.match(app, /Continue with email/);
  assert.match(app, /Continue with Google/);
  assert.match(app, /loginPasswordVisible/);
  assert.match(app, /\/api\/auth\/email/);
  assert.match(app, /\/api\/auth\/logout/);
  assert.match(app, /YOUR SITULA ACCOUNT/);
  assert.match(app, /Watch history/);
  assert.match(app, /My List/);
  assert.match(app, /async function logout\(\)/);
  assert.match(app, /\/new\/settings/);
});

test("the single app exposes responsive navigation, search, Kids Mode and account entry points", async () => {
  const [app, css, route] = await Promise.all([
    read("../app/components/new-cinema-app.jsx"),
    read("../app/new-cinema.css"),
    read("../app/new/[[...view]]/page.jsx")
  ]);
  for (const view of ["/new", "/new/movies", "/new/tv", "/new/anime", "/new/cartoons", "/new/saved"]) {
    assert.ok(app.includes(view), "missing active route " + view);
  }
  assert.match(app, /new-search-trigger/);
  assert.match(app, /new-kids-toggle/);
  assert.match(app, /aria-label="Kids Mode"/);
  assert.match(app, /new-account-link/);
  assert.match(app, /new-bottom-dock/);
  assert.match(app, /NAV_ITEMS\.map/);
  assert.doesNotMatch(app, /new-mobile-menu|new-menu|<Menu/);
  assert.match(css, /\.new-header \.new-kids-toggle/);
  assert.match(css, /\.new-search-input:focus-within/);
  assert.match(route, /NewCinemaApp/);
  assert.doesNotMatch(route, /SitulaApp/);
});
