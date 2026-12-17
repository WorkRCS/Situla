import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the retired Plans URL redirects to the unified /new experience", async () => {
  const config = await read("../next.config.mjs");
  assert.match(config, /source: "\/plans", destination: "\/new"/);
  await assert.rejects(read("../app/plans/page.jsx"));
  await assert.rejects(read("../app/plans/plans-page.jsx"));
});

test("the /new profile and settings expose universal access and Kids Mode", async () => {
  const app = await read("../app/components/new-cinema-app.jsx");
  assert.match(app, /<strong>Unlimited<\/strong>/);
  assert.match(app, /<strong>Kids Mode<\/strong>/);
  assert.match(app, /href="\/new\/settings"/);
});
