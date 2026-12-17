import { normalizeAnimePlayerRoute } from "./anime-player-route.js";
export { normalizeAnimePlayerRoute };

// All Situla watch routes use the same Vidly Slate embed. Keep legacy origin
// constants exported for old links, but only Vidly is preconnected by new pages.
export const VIDLY_PLAYBACK_ORIGIN = "https://vidly.pro";
export const MOVIE_PLAYBACK_ORIGIN = VIDLY_PLAYBACK_ORIGIN;
export const SERIES_PLAYBACK_ORIGIN = VIDLY_PLAYBACK_ORIGIN;
export const IFRAME_PLAYER_ORIGINS = Object.freeze([VIDLY_PLAYBACK_ORIGIN]);

const TMDB_ID = /^[0-9]{1,12}$/;
const SLATE_THEME = "slate";
const SLATE_ACCENT = "00f5a0";

function positiveTmdbId(value) {
  const id = String(value ?? "").trim();
  if (!TMDB_ID.test(id)) return null;
  const numeric = Number(id);
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : null;
}

function addVidlyOptions(url, startAt = 0, { series = false } = {}) {
  url.searchParams.set("theme", SLATE_THEME);
  url.searchParams.set("color", SLATE_ACCENT);
  url.searchParams.set("autoplay", "0");
  if (series) url.searchParams.set("nextEpisode", "1");

  const resumeAt = Number(startAt);
  if (Number.isFinite(resumeAt) && resumeAt > 0) {
    url.searchParams.set("t", String(Math.floor(resumeAt)));
  }
  return url.toString();
}

/** Normalize TV route params before they are used by Server or Client Components. */
export function normalizeTvPlayerRoute(tmdbId, season, episode) {
  const tmdbNumber = positiveTmdbId(tmdbId);
  const seasonText = String(season ?? "").trim();
  const episodeText = String(episode ?? "").trim();
  const seasonNumber = Number(seasonText);
  const episodeNumber = Number(episodeText);
  if (!tmdbNumber) return null;
  if (!/^[0-9]+$/.test(seasonText) || !Number.isSafeInteger(seasonNumber) || seasonNumber < 0) return null;
  if (!/^[0-9]+$/.test(episodeText) || !Number.isSafeInteger(episodeNumber) || episodeNumber < 1) return null;
  return { tmdbId: tmdbNumber, season: seasonNumber, episode: episodeNumber };
}

export function moviePlaybackUrl(tmdbId, startAt = 0) {
  const id = positiveTmdbId(tmdbId);
  if (!id) return null;
  return addVidlyOptions(new URL("/movie/" + id, VIDLY_PLAYBACK_ORIGIN), startAt);
}

export const vidlyMoviePlaybackUrl = moviePlaybackUrl;

export function tvSeriesPlaybackUrl(tmdbId, season, episode, startAt = 0) {
  const route = normalizeTvPlayerRoute(tmdbId, season, episode);
  if (!route) return null;
  const url = new URL(
    "/tv/" + route.tmdbId + "/" + route.season + "/" + route.episode,
    VIDLY_PLAYBACK_ORIGIN
  );
  return addVidlyOptions(url, startAt, { series: true });
}

export function animeSeriesPlaybackUrl(malId, episode, audio = "sub", startAt = 0) {
  const route = normalizeAnimePlayerRoute(malId, episode, audio);
  if (!route) return null;
  const url = new URL(
    "/anime/mal/" + route.malId + "/" + route.episode,
    VIDLY_PLAYBACK_ORIGIN
  );
  url.searchParams.set("audio", route.audio);
  return addVidlyOptions(url, startAt, { series: true });
}

// Cartoon routes deliberately share the same Vidly movie/TV endpoints and theme.
export function cartoonTvPlaybackUrl(tmdbId, season, episode, startAt = 0) {
  return tvSeriesPlaybackUrl(tmdbId, season, episode, startAt);
}

export function cartoonMoviePlaybackUrl(tmdbId, startAt = 0) {
  return moviePlaybackUrl(tmdbId, startAt);
}

const VIDLY_PLAYER_EVENTS = new Set(["play", "pause", "timeupdate", "ended"]);

/** Normalize Vidly's documented postMessage envelope for every media type. */
export function normalizeVidlyPlaybackEvent(payload) {
  let message = payload;
  if (typeof message === "string") {
    try { message = JSON.parse(message); } catch { return null; }
  }
  if (!message || typeof message !== "object" || Array.isArray(message) ||
      message.type !== "VIDLY_PLAYER_EVENT" ||
      !message.data || typeof message.data !== "object" || Array.isArray(message.data)) {
    return null;
  }

  const data = message.data;
  const event = String(data.event || "").toLowerCase();
  const mediaType = String(data.mediaType || "").toLowerCase();
  if (!VIDLY_PLAYER_EVENTS.has(event) || !["movie", "tv", "anime"].includes(mediaType)) return null;

  const optionalNumber = (value) => {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  };

  const tmdbId = data.tmdbId === null || data.tmdbId === undefined || data.tmdbId === ""
    ? null
    : String(data.tmdbId);

  return {
    event,
    currentTime: Number(data.currentTime),
    duration: Number(data.duration),
    tmdbId,
    mediaType,
    season: optionalNumber(data.season),
    episode: optionalNumber(data.episode)
  };
}
