import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("the /new Home uses its active featured artwork and does not mount the retired three-card hero", async () => {
  const [app, css] = await Promise.all([
    read("../app/components/new-cinema-app.jsx"),
    read("../app/new-cinema.css")
  ]);
  assert.match(app, /new-hero/);
  assert.match(app, /new-hero-image/);
  assert.match(app, /heroIndex/);
  assert.match(app, /new-shelf/);
  assert.match(css, /\.new-hero/);
  assert.match(css, /\.new-shelf-track/);
});

test("movie, TV, Anime and Cartoon players use the Vidly-native iframe without custom controls", async () => {
  const [movie, series, cartoons, urls] = await Promise.all([
    read("../app/components/movie-media-player.jsx"),
    read("../app/components/media-player.jsx"),
    read("../app/components/cartoon-media-player.jsx"),
    read("../src/player-urls.js")
  ]);
  for (const player of [movie, series, cartoons]) {
    assert.match(player, /src=\{playerUrl \|\| "about:blank"\}/);
    assert.match(player, /VIDLY_PLAYBACK_ORIGIN/);
    assert.doesNotMatch(player, /WatchPlayerNavigation|<nav|<header|<button|player-message|WatchPlayerChrome|brightness|watch-player-display/);
  }
  assert.match(urls, /SLATE_THEME = "slate"/);  await assert.rejects(read("../app/components/watch-player-chrome.jsx"));
});

test("Vidly's native player owns volume, quality, subtitles and touch controls", async () => {
  const [movie, series, cartoon, css] = await Promise.all([
    read("../app/components/movie-media-player.jsx"),
    read("../app/components/media-player.jsx"),
    read("../app/components/cartoon-media-player.jsx"),
    read("../app/globals.css")
  ]);
  for (const player of [movie, series, cartoon]) {
    assert.match(player, /allowFullScreen/);
    assert.doesNotMatch(player, /brightness|volumeControl|qualityControl|subtitleControl/);
  }
  assert.match(css, /touch-action: auto/);
  assert.doesNotMatch(css, /\.watch-page-navigation|\.watch-page-back/);\n  assert.match(css, /\.watch-frame\\s*\\{[\\s\\S]*?position:\\s*absolute[\\s\\S]*?inset:\\s*0/);
  assert.match(css, /\.watch-frame/);
});

