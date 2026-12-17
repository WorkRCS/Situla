import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  normalizeAnimePlayerRoute, normalizeTvPlayerRoute, normalizeVidlyPlaybackEvent,
  moviePlaybackUrl, tvSeriesPlaybackUrl, animeSeriesPlaybackUrl,
  cartoonMoviePlaybackUrl, cartoonTvPlaybackUrl, VIDLY_PLAYBACK_ORIGIN
} from "../src/player-urls.js";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Movies, TV, Anime and Cartoons all produce Vidly Slate playback URLs", () => {
  const movie = new URL(moviePlaybackUrl(603, 90));
  assert.equal(movie.origin + movie.pathname, "https://vidly.pro/movie/603");
  assert.equal(movie.searchParams.get("theme"), "slate");
  assert.equal(movie.searchParams.get("exit"), "1");
  assert.equal(movie.searchParams.get("t"), "90");
  assert.equal(movie.searchParams.has("color"), false);
  assert.equal(movie.searchParams.has("autoplay"), false);
  const tv = new URL(tvSeriesPlaybackUrl(1399, 2, 8, 128));
  assert.equal(tv.origin + tv.pathname, "https://vidly.pro/tv/1399/2/8");
  assert.equal(tv.searchParams.get("theme"), "slate");
  assert.equal(tv.searchParams.get("exit"), "1");
  assert.equal(tv.searchParams.has("nextEpisode"), false);
  assert.equal(tv.searchParams.has("color"), false);
  assert.equal(tv.searchParams.has("autoplay"), false);
  assert.equal(tv.searchParams.get("t"), "128");
  const anime = new URL(animeSeriesPlaybackUrl(5114, 64, "dub", 95));
  assert.equal(anime.origin + anime.pathname, "https://vidly.pro/anime/mal/5114/64");
  assert.equal(anime.searchParams.get("audio"), "dub");
  assert.equal(anime.searchParams.get("theme"), "slate");
  assert.equal(anime.searchParams.get("exit"), "1");
  assert.equal(anime.searchParams.has("nextEpisode"), false);
  assert.equal(anime.searchParams.has("color"), false);
  assert.equal(anime.searchParams.has("autoplay"), false);
  const cartoonMovie = new URL(cartoonMoviePlaybackUrl(23456, 12));
  assert.equal(cartoonMovie.origin + cartoonMovie.pathname, "https://vidly.pro/movie/23456");
  assert.equal(cartoonMovie.searchParams.get("theme"), "slate");
  assert.equal(cartoonMovie.searchParams.get("exit"), "1");
  assert.equal(cartoonMovie.searchParams.get("t"), "12");
  const cartoonTv = new URL(cartoonTvPlaybackUrl(23456, 2, 7));
  assert.equal(cartoonTv.origin + cartoonTv.pathname, "https://vidly.pro/tv/23456/2/7");
  assert.equal(cartoonTv.searchParams.get("theme"), "slate");
  assert.equal(cartoonTv.searchParams.get("exit"), "1");
  assert.equal(cartoonTv.searchParams.has("nextEpisode"), false);
  assert.equal(VIDLY_PLAYBACK_ORIGIN, "https://vidly.pro");
});

test("TV and Anime playback routes validate IDs, seasons, episodes and audio", () => {
  assert.deepEqual(normalizeTvPlayerRoute("1399", "2", "8"), { tmdbId: 1399, season: 2, episode: 8 });
  assert.equal(normalizeTvPlayerRoute("tt0133093", "2", "8"), null);
  assert.equal(normalizeTvPlayerRoute("1399", "-1", "8"), null);
  assert.equal(normalizeAnimePlayerRoute("5114", "64", "dub").audio, "dub");
  assert.equal(normalizeAnimePlayerRoute("5114", "0", "dub"), null);
  assert.equal(normalizeAnimePlayerRoute("5114", "1", "unknown"), null);
});

test("Vidly event messages normalize validated player event data", () => {
  const payload = {
    type: "VIDLY_PLAYER_EVENT",
    data: { event: "timeupdate", currentTime: 42.5, duration: 1800, tmdbId: "1399", mediaType: "tv", season: 2, episode: 8 }
  };
  assert.deepEqual(normalizeVidlyPlaybackEvent(payload), {
    event: "timeupdate", currentTime: 42.5, duration: 1800, tmdbId: "1399",
    mediaType: "tv", season: 2, episode: 8
  });
  assert.equal(normalizeVidlyPlaybackEvent(JSON.stringify(payload)).event, "timeupdate");
  assert.equal(normalizeVidlyPlaybackEvent({ type: "PLAYER_EVENT", data: {} }), null);
  assert.equal(normalizeVidlyPlaybackEvent({ type: "VIDLY_PLAYER_EVENT", data: { event: "buffering", mediaType: "movie" } }), null);
});

test("all media players render only Vidly's iframe and keep trusted event handling", async () => {
  const [movie, series, cartoons] = await Promise.all([
    read("../app/components/movie-media-player.jsx"),
    read("../app/components/media-player.jsx"),
    read("../app/components/cartoon-media-player.jsx")
  ]);
  for (const player of [movie, series, cartoons]) {
    assert.match(player, /VIDLY_PLAYBACK_ORIGIN/);
    assert.match(player, /normalizeVidlyPlaybackEvent/);
    assert.match(player, /src=\{playerUrl \|\| "about:blank"\}/);
    assert.match(player, /allowFullScreen/);
    assert.doesNotMatch(player, /WatchPlayerNavigation|WatchPlayerChrome|brightness|watch-player-display|player-message|<nav|<button/);
    assert.match(player, /returnToDetails/);
    assert.match(player, /returnToBrowserCheck/);
    assert.match(player, /playbackError/);
    assert.match(player, /event\.origin !== VIDLY_PLAYBACK_ORIGIN/);
  }
  await assert.rejects(read("../app/components/watch-player-navigation.jsx"));
  await assert.rejects(read("../app/components/watch-player-chrome.jsx"));
});

test("the /new route tree renders all five media player types", async () => {
  const route = await read("../app/new/[[...view]]/page.jsx");
  for (const component of ["MovieMediaPlayer", "SeriesMediaPlayer", "CartoonMediaPlayer"]) assert.ok(route.includes(component));
  for (const kind of ["movie", "tv", "anime", "cartoon_movie", "cartoon_tv"]) assert.ok(route.includes('"' + kind + '"'));
});
