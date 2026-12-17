import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Vercel functions are pinned to the Mumbai region", async () => {
  const config = JSON.parse(await read("../vercel.json"));
  assert.deepEqual(config.regions, ["bom1"]);
});

test("the unified /new experience includes responsive navigation and catalogue layout", async () => {
  const [app, css, layout] = await Promise.all([
    read("../app/components/new-cinema-app.jsx"),
    read("../app/new-cinema.css"),
    read("../app/layout.jsx")
  ]);
  assert.match(app, /new-desktop-nav/);
  assert.match(app, /NAV_ITEMS\.map/);
  assert.doesNotMatch(app, /new-mobile-menu|new-menu|<Menu/);
  assert.match(app, /new-bottom-dock/);
  assert.match(app, /new-catalog-grid/);
  assert.match(css, /@media \(max-width: 767px\)/);
  assert.match(css, /@media \(min-width: 768px\)/);
  assert.match(layout, /viewportFit: "cover"/);
  assert.match(layout, /new-cinema\.css/);
});

test("Vercel installs the Tailwind PostCSS build plugin with development dependencies", async () => {
  const [config, pkg] = await Promise.all([
    read("../vercel.json"),
    read("../package.json")
  ]);
  const vercel = JSON.parse(config);
  const manifest = JSON.parse(pkg);
  assert.match(vercel.installCommand, /npm install --include=dev/);
  assert.equal(manifest.devDependencies["@tailwindcss/postcss"], "4.3.5");
  assert.equal(manifest.devDependencies.tailwindcss, "4.3.5");
  assert.ok(manifest.devDependencies.postcss);
});
