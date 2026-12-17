import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the single app owns desktop, mobile and Kids Mode navigation", async () => {
  const [app, css] = await Promise.all([
    read("../app/components/new-cinema-app.jsx"), read("../app/new-cinema.css")
  ]);
  assert.match(app, /new-desktop-nav/);
  assert.match(app, /new-mobile-menu/);
  assert.match(app, /new-bottom-dock/);
  assert.match(app, /new-kids-toggle/);
  assert.match(app, /\/new\/settings/);
  assert.match(css, /\.new-header/);
  assert.match(css, /\.new-bottom-dock/);
});

test("the /new route owns all title details and shared media players", async () => {
  const route = await read("../app/new/[[...view]]/page.jsx");
  assert.match(route, /NewTitleDetail/);
  assert.match(route, /MovieMediaPlayer/);
  assert.match(route, /SeriesMediaPlayer/);
  assert.match(route, /CartoonMediaPlayer/);
});

test("legacy catalogue and watch bookmarks are redirected to /new", async () => {
  const config = await read("../next.config.mjs");
  for (const source of ["/movies", "/tv", "/anime", "/cartoons", "/search", "/saved", "/profile", "/settings", "/login", "/watch/:imdbId"]) {
    assert.ok(config.includes('source: "' + source + '"'), "missing redirect from " + source);
  }
  assert.match(config, /destination: "\/new\/player\/movie\/:imdbId"/);
  assert.match(config, /destination: "\/new\/player\/tv\/:tmdbId\/:season\/:episode"/);
  assert.match(config, /destination: "\/new\/player\/anime\/:malId\/:episode\/:audio"/);
});

test("Movie, series and cartoon players use Vidly native controls with separate Situla navigation", async () => {
  const [movie, series, cartoons, navigation] = await Promise.all([
    read("../app/components/movie-media-player.jsx"), read("../app/components/media-player.jsx"),
    read("../app/components/cartoon-media-player.jsx"), read("../app/components/watch-player-navigation.jsx")
  ]);
  for (const player of [movie, series, cartoons]) {
    assert.match(player, /WatchPlayerNavigation/);
    assert.doesNotMatch(player, /WatchPlayerChrome|brightness/);
    assert.match(player, /allowFullScreen/);
  }
  assert.match(navigation, /Back to Situla/);
  assert.match(navigation, /document\.referrer/);
});
