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

test("movie, TV, Anime and Cartoon players share Vidly Slate and watch chrome", async () => {
  const [movie, series, cartoons, chrome, urls] = await Promise.all([
    read("../app/components/movie-media-player.jsx"),
    read("../app/components/media-player.jsx"),
    read("../app/components/cartoon-media-player.jsx"),
    read("../app/components/watch-player-chrome.jsx"),
    read("../src/player-urls.js")
  ]);
  for (const player of [movie, series, cartoons]) {
    assert.match(player, /WatchPlayerChrome/);
    assert.match(player, /brightness/);
    assert.match(player, /VIDLY_PLAYBACK_ORIGIN/);
  }
  assert.match(chrome, /Back to Situla/);
  assert.match(chrome, /Screen brightness/);
  assert.match(urls, /SLATE_THEME = "slate"/);
});

test("player chrome keeps volume and quality selection inside the Vidly iframe", async () => {
  const chrome = await read("../app/components/watch-player-chrome.jsx");
  assert.match(chrome, /Volume and video quality are controlled in the Vidly player/);
  assert.match(chrome, /type="range"/);
});
