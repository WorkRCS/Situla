import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the /new experience is the only active catalogue shell and legacy pages redirect to it", async () => {
  const layout = await read("../app/layout.jsx");
  const wrapper = await read("../app/components/persistent-situla-app.jsx");
  const rootPage = await read("../app/page.jsx");
  const oldRoute = await read("../app/old/[[...view]]/page.jsx");

  assert.match(rootPage, /redirect\("\/new"\)/);
  assert.doesNotMatch(layout, /PersistentSitulaApp|situla-app\.jsx/);
  assert.match(layout, /\{children\}/);
  assert.doesNotMatch(wrapper, /SitulaApp|usePathname|useSearchParams/);
  assert.match(wrapper, /return children/);
  assert.match(oldRoute, /redirect\("\/new/);

  const routes = [
    ["../app/movies/page.jsx", "/new/movies"],
    ["../app/tv/page.jsx", "/new/tv"],
    ["../app/anime/page.jsx", "/new/anime"],
    ["../app/cartoons/page.jsx", "/new/cartoons"],
    ["../app/saved/page.jsx", "/new/saved"],
    ["../app/settings/page.jsx", "/new/settings"],
    ["../app/login/page.jsx", "/new/login"],
    ["../app/profile/page.jsx", "/new/profile"]
  ];
  for (const [path, destination] of routes) {
    const source = await read(path);
    assert.ok(source.includes('redirect("' + destination + '")'), path + " must use the new route");
  }
  const search = await read("../app/search/page.jsx");
  assert.match(search, /\/new\/search\?q=/);
  assert.match(search, /encodeURIComponent\(query\)/);
});
