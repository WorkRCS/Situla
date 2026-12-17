import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the root URL redirects to the single /new customer experience", async () => {
  const [root, route, layout] = await Promise.all([
    read("../app/page.jsx"), read("../app/new/[[...view]]/page.jsx"), read("../app/layout.jsx")
  ]);
  assert.match(root, /redirect\("\/new"\)/);
  assert.match(route, /NewCinemaApp/);
  assert.match(route, /NewTitleDetail/);
  assert.match(layout, /new-cinema\.css/);
  assert.doesNotMatch(layout, /situla-app\.jsx|PersistentSitulaApp/);
});

test("the /new route tree supports every catalogue category and shared player", async () => {
  const route = await read("../app/new/[[...view]]/page.jsx");
  for (const component of ["MovieMediaPlayer", "SeriesMediaPlayer", "CartoonMediaPlayer"]) assert.ok(route.includes(component));
  for (const kind of ["movie", "tv", "anime", "cartoon_movie", "cartoon_tv"]) assert.ok(route.includes('"' + kind + '"'));
});

test("legacy UI source files are absent from the application source tree", async () => {
  const { access } = await import("node:fs/promises");
  for (const path of [
    "../app/components/situla-app.jsx", "../app/components/cartoons-catalog.jsx",
    "../app/components/site-sidebar.jsx", "../app/components/three-card-hero.jsx",
    "../app/old/[[...view]]/page.jsx", "../app/watch/[imdbId]/player.jsx"
  ]) await assert.rejects(access(new URL(path, import.meta.url)));
});

test("legacy routes redirect to the matching /new views", async () => {
  const config = await read("../next.config.mjs");
  for (const source of ["/movies", "/tv", "/anime", "/cartoons", "/search", "/saved", "/profile", "/settings", "/login", "/plans", "/upcoming"]) {
    assert.ok(config.includes('source: "' + source + '"'), "missing alias " + source);
  }
  assert.match(config, /destination: "\/new\/movies"/);
  assert.match(config, /destination: "\/new\/tv"/);
  assert.match(config, /destination: "\/new\/anime"/);
  assert.match(config, /destination: "\/new\/cartoons"/);
});
