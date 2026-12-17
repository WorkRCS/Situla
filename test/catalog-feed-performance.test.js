import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("random catalogue reads use a sample-first pipeline and retain small-catalogue fallbacks", async () => {
  const source = await readFile(new URL("../src/app.js", import.meta.url), "utf8");
  assert.match(source, /async function sampleRandomCatalog/);
  assert.match(source, /\$sample:\s*\{\s*size:\s*sampleSize\s*\}[\s\S]*?\$match:\s*match/);
  assert.match(source, /sampleRandomCatalog\(Movie, randomFilter/);
  assert.match(source, /sampleRandomCatalog\(TvSeries, randomFilter/);
  assert.match(source, /sampleRandomCatalog\(AnimeSeries, randomFilter/);
  assert.match(source, /indexed-filter fallback is reserved for small catalogues/);
    assert.match(source, /MongoDB text search requires its/);
});
