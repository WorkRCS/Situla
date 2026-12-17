import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the /new visual system is loaded by the root layout without retired stylesheets", async () => {
  const [layout, css, globals] = await Promise.all([
    read("../app/layout.jsx"), read("../app/new-cinema.css"), read("../app/globals.css")
  ]);
  assert.match(layout, /import "\.\/new-cinema\.css"/);
  assert.doesNotMatch(layout, /situla-design-system|situla-layout-system|situla-cinema/);
  assert.match(css, /--new-bg:/);
  assert.match(css, /--new-accent:/);
  assert.match(css, /\.new-header/);
  assert.match(css, /\.new-hero/);
  assert.match(globals, /--background: #07090e/);
});

test("the unified app owns responsive header, shelves and catalogue grid", async () => {
  const [app, css] = await Promise.all([
    read("../app/components/new-cinema-app.jsx"), read("../app/new-cinema.css")
  ]);
  assert.match(app, /new-header/);
  assert.match(app, /new-shelf/);
  assert.match(app, /new-catalog-grid/);
  assert.match(css, /\.new-media-card/);
  assert.match(css, /\.new-shelf-track/);
  assert.match(css, /@media \(max-width: 767px\)/);
  assert.match(css, /@media \\(min-width: 768px\\) and \\(max-width: 1100px\\)/);
});

test("the new design supports reduced motion and safe-area insets", async () => {
  const css = await read("../app/new-cinema.css");
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(css, /safe-area-inset-top/);
});
