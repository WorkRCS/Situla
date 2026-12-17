import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the single application header and navigation are rendered by /new", async () => {
  const app = await read("../app/components/new-cinema-app.jsx");
  const css = await read("../app/new-cinema.css");
  assert.match(app, /new-header/);
  assert.match(app, /new-desktop-nav/);
  assert.match(app, /NAV_ITEMS\.map/);
  assert.match(app, /src="\/icon\.svg"/);
  assert.doesNotMatch(app, /new-mobile-menu|new-menu|<Menu/);
  assert.match(app, /new-bottom-dock/);
  assert.match(app, /SITULA/);
  assert.match(css, /\.new-header/);
  assert.match(css, /\.new-bottom-dock/);
});

test("mobile navigation uses the responsive dock and safe-area padding", async () => {
  const css = await read("../app/new-cinema.css");
  assert.match(css, /@media \(max-width: 767px\)/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /new-bottom-dock/);
});
