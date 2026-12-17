import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the legacy Plans URL returns visitors to the unified app", async () => {
  const [route, layout] = await Promise.all([read("../app/plans/page.jsx"), read("../app/layout.jsx")]);
  assert.match(route, /redirect\("\/new"\)/);
  assert.doesNotMatch(route, /PlansPage/);
  assert.doesNotMatch(layout, /site-footer|situla-design-system|situla-layout-system|situla-cinema/);
});

test("the /new profile and settings expose universal access and Kids Mode", async () => {
  const app = await read("../app/components/new-cinema-app.jsx");
  assert.ok(app.includes("<strong>Unlimited</strong>"));
  assert.ok(app.includes("<strong>Kids Mode</strong>"));
  assert.ok(app.includes('href="/new/settings"'));
});
