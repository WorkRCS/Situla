import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import NativeDOMException from "node-domexception";
import { getIframePreconnectTarget } from "../src/iframe-preconnect.js";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the root document preconnects the configured Vidly playback origin", async () => {
  const [layout, urls] = await Promise.all([read("../app/layout.jsx"), read("../src/player-urls.js")]);
  assert.match(urls, /IFRAME_PLAYER_ORIGINS = Object\.freeze\(\[VIDLY_PLAYBACK_ORIGIN\]\)/);
  assert.match(urls, /VIDLY_PLAYBACK_ORIGIN = "https:\/\/vidly\.pro"/);
  assert.match(layout, /rel="dns-prefetch"/);
  assert.match(layout, /rel="preconnect"/);
  assert.match(layout, /IFRAME_PLAYER_ORIGINS\.map/);
});

test("the current Movie, Series and Cartoon players include origin hints", async () => {
  const paths = [
    "../app/components/movie-media-player.jsx", "../app/components/media-player.jsx",
    "../app/components/cartoon-media-player.jsx", "../app/components/upcoming-manager.jsx"
  ];
  const sources = await Promise.all(paths.map(read));
  for (const [index, source] of sources.entries()) assert.match(source, /IframeConnectionHints/, paths[index]);
  const helper = await read("../app/components/iframe-connection-hints.jsx");
  assert.match(helper, /rel="dns-prefetch"/);
  assert.match(helper, /rel="preconnect"/);
});

test("dynamic iframe hints only warm external HTTP(S) origins", () => {
  assert.deepEqual(getIframePreconnectTarget("https://player.example/watch/123"), {
    origin: "https://player.example", hostname: "player.example"
  });
  assert.deepEqual(getIframePreconnectTarget("//embed.example/poster"), {
    origin: "https://embed.example", hostname: "embed.example"
  });
  assert.equal(getIframePreconnectTarget("/internal/embed"), null);
  assert.equal(getIframePreconnectTarget("javascript:alert(1)"), null);
  assert.equal(getIframePreconnectTarget("not a url"), null);
});

test("the node-domexception compatibility override exports native Node's implementation", async () => {
  const pkg = JSON.parse(await read("../package.json"));
  const shim = JSON.parse(await read("../vendor/native-domexception/package.json"));
  assert.equal(pkg.dependencies["node-domexception"], "file:./vendor/native-domexception");
  assert.equal(shim.name, "node-domexception");
  assert.equal(NativeDOMException, globalThis.DOMException);
});

test("Vercel build pins Node 22 and includes development build tooling", async () => {
  const pkg = JSON.parse(await read("../package.json"));
  const vercel = JSON.parse(await read("../vercel.json"));
  assert.equal(pkg.engines.node, "22.x");
  assert.match(vercel.installCommand, /npm install --include=dev$/);
  assert.match(vercel.buildCommand, /npm run build$/);
});

test("the retired legacy sidebar and normal app shell are absent", async () => {
  const { access } = await import("node:fs/promises");
  await assert.rejects(access(new URL("../app/components/site-sidebar.jsx", import.meta.url)));
  await assert.rejects(access(new URL("../app/components/situla-app.jsx", import.meta.url)));
});
