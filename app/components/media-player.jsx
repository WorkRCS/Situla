"use client";

import { useEffect, useRef, useState } from "react";
import { normalizeAnimePlayerRoute } from "../../src/anime-player-route.js";
import {
  normalizeTvPlayerRoute,
  tvSeriesPlaybackUrl,
  animeSeriesPlaybackUrl,
  normalizeVidlyPlaybackEvent,
  VIDLY_PLAYBACK_ORIGIN
} from "../../src/player-urls.js";
import { attachFullscreenLandscapeLock } from "../../src/player-fullscreen.js";
import IframeConnectionHints from "./iframe-connection-hints.jsx";

export default function SeriesMediaPlayer({ kind, tmdbId, malId, season, episode, audio }) {
  const tvRoute = kind === "tv" ? normalizeTvPlayerRoute(tmdbId, season, episode) : null;
  const animeRoute = kind === "anime" ? normalizeAnimePlayerRoute(malId, episode, audio) : null;
  const [title, setTitle] = useState(kind === "tv" ? "TV series" : "Anime");
  const [posterUrl, setPosterUrl] = useState(null);
  const [seriesInfo, setSeriesInfo] = useState(null);
  const [verifiedMediaKey, setVerifiedMediaKey] = useState("");
  const [metadataError, setMetadataError] = useState("");
  const [startAt, setStartAt] = useState(0);
  const [playbackSessionId, setPlaybackSessionId] = useState(null);
  const [loading, setLoading] = useState(true);
  const iframeRef = useRef(null);
  const lastWrite = useRef(0);
  const lastPlayerDuration = useRef(0);
  const playbackSessionRef = useRef(null);
  const heartbeatQueueRef = useRef(Promise.resolve());
  const playingRef = useRef(false);
  const detailHref = kind === "tv" && tvRoute
    ? "/new/title/tv/" + encodeURIComponent(tvRoute.tmdbId)
    : kind === "anime" && animeRoute
      ? "/new/title/anime/" + encodeURIComponent(animeRoute.malId)
      : "/new";
  function returnToDetails(issue) {
    if (detailHref === "/new") {
      window.location.replace("/new");
      return;
    }
    const target = new URL(detailHref, window.location.origin);
    target.searchParams.set("playbackError", issue);
    window.location.replace(target.toString());
  }
  function returnToBrowserCheck() {
    const next = window.location.pathname + window.location.search;
    window.location.replace("/browser-check?next=" + encodeURIComponent(next));
  }
  const mediaKey = kind === "tv" && tvRoute
    ? "tv:" + tvRoute.tmdbId + ":" + tvRoute.season + ":" + tvRoute.episode
    : kind === "anime" && animeRoute
      ? "anime:" + animeRoute.malId + ":" + animeRoute.episode + ":" + animeRoute.audio
      : "";

  function sendPlaybackHeartbeat(playing, stop = false) {
    const sessionId = playbackSessionRef.current;
    if (!sessionId) return Promise.resolve();
    playingRef.current = Boolean(playing);
    const task = async () => {
      if (playbackSessionRef.current !== sessionId) return;
      try {
        const response = await fetch(stop ? "/api/playback/stop" : "/api/playback/heartbeat", {
          method: "POST",
          credentials: "same-origin",
          keepalive: Boolean(stop),
          signal: stop ? undefined : AbortSignal.timeout(8_000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(stop ? { sessionId } : { sessionId, playing: Boolean(playing) })
        });
        const payload = await response.json().catch(() => ({}));
        if (stop) {
          playbackSessionRef.current = null;
          setPlaybackSessionId(null);
          return;
        }
        if (!response.ok || payload.access?.allowed === false) {
          playbackSessionRef.current = null;
          setPlaybackSessionId(null);
          setMetadataError(payload.error || "Your watch allowance has ended. Playback is locked until cooldown finishes.");
          returnToDetails("access");
        }
      } catch {
        if (!stop) {
          playbackSessionRef.current = null;
          setPlaybackSessionId(null);
          setMetadataError("The playback connection was lost. Reopen the Watch Page to verify access again.");
          returnToDetails("service");
        }
      }
    };
    heartbeatQueueRef.current = heartbeatQueueRef.current.catch(() => {}).then(task);
    return heartbeatQueueRef.current;
  }

  useEffect(() => {
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 12_000);
    setLoading(true);
    setMetadataError("");
    setVerifiedMediaKey("");
    if ((kind === "tv" && !tvRoute) || (kind === "anime" && !animeRoute)) {
      setMetadataError("This episode link is invalid. Return to the series and choose an episode.");
      setLoading(false);
      returnToDetails("metadata");
      return () => controller.abort();
    }

    const endpoint = kind === "tv"
      ? "/api/tv/" + encodeURIComponent(tvRoute.tmdbId)
      : "/api/anime/" + encodeURIComponent(animeRoute.malId);

    fetch(endpoint, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.url?.includes("/browser-check")) {
          returnToBrowserCheck();
          return null;
        }
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload || !payload.item || typeof payload.item !== "object") {
          throw new Error(payload.error || "Series metadata is unavailable.");
        }

        if (!payload || controller.signal.aborted) return;
        const preferredTitle = payload.item.titleEnglish || payload.item.title;
        setTitle(typeof preferredTitle === "string" && preferredTitle.trim()
          ? preferredTitle.trim()
          : kind === "tv" ? "TV series" : "Anime");
        setPosterUrl(typeof payload.item.posterUrl === "string" ? payload.item.posterUrl : null);
        if (kind === "tv") {
          setSeriesInfo({
            seasons: Array.isArray(payload.item.seasons) ? payload.item.seasons : [],
            externalImdbId: payload.item.externalImdbId || null
          });
          try {
            const saved = JSON.parse(localStorage.getItem("situla:tv-progress:v1") || "[]");
            const legacyProgress = Array.isArray(saved) ? saved.find((item) =>
              item && String(item.imdbId || "").toLowerCase() === String(payload.item.externalImdbId || "").toLowerCase() &&
              Number(item.season) === Number(season) && Number(item.episode) === Number(episode)
            ) : null;
            if (legacyProgress && Number.isFinite(Number(legacyProgress.watched))) {
              setStartAt(Math.max(0, Math.floor(Number(legacyProgress.watched))));
            }
          } catch {}
        } else {
          setSeriesInfo({
            episodes: Number(payload.item.episodes) || null,
            episodeGuide: Array.isArray(payload.item.episodeGuide) ? payload.item.episodeGuide : []
          });
        }
        setMetadataError("");
        setVerifiedMediaKey(mediaKey);
      })
      .catch((requestError) => {
        if (!controller.signal.aborted || timedOut) {
          setMetadataError(requestError.message || "Series metadata is unavailable.");
          returnToDetails(timedOut ? "service" : "metadata");
        }
      })
      .finally(() => {
        window.clearTimeout(timeout);
        if (!controller.signal.aborted || timedOut) setLoading(false);
      });

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [kind, tmdbId, malId, season, episode, tvRoute?.tmdbId, animeRoute?.malId, animeRoute?.episode, animeRoute?.audio, mediaKey]);

  useEffect(() => {
    try {
      const key = kind === "tv" ? "situla:tv-progress:v1" : "situla:anime-progress:v1";
      const saved = JSON.parse(localStorage.getItem(key) || "[]");
      const entry = Array.isArray(saved) ? saved.find((item) => item && typeof item === "object" && (kind === "tv"
        ? Number(item.tmdbId) === Number(tmdbId) && Number(item.season) === Number(season) && Number(item.episode) === Number(episode)
        : Number(item.malId) === Number(malId) && Number(item.episode) === Number(episode) && item.audio === (audio || "sub")
      )) : null;
      setStartAt(entry && Number.isFinite(Number(entry.watched)) ? Math.max(0, Math.floor(Number(entry.watched))) : 0);
    } catch {
      setStartAt(0);
    }
  }, [kind, tmdbId, malId, season, episode, audio]);

  useEffect(() => {
    if (!mediaKey || verifiedMediaKey !== mediaKey) return undefined;
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 12_000);
    let createdSessionId = null;
    async function authorizePlayback() {
      setMetadataError("");
      try {
        await heartbeatQueueRef.current.catch(() => {});
        if (controller.signal.aborted) return;
        const media = kind === "tv"
          ? { mediaType: "tv", mediaId: String(tvRoute.tmdbId), season: tvRoute.season, episode: tvRoute.episode }
          : { mediaType: "anime", mediaId: String(animeRoute.malId), episode: animeRoute.episode, audio: animeRoute.audio };
        const response = await fetch("/api/playback/start", {
          method: "POST",
          credentials: "same-origin",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(media)
        });
        if (response.url?.includes("/browser-check")) {
          returnToBrowserCheck();
          return;
        }
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.sessionId) throw new Error(payload?.error || "Watch access could not be verified.");
        createdSessionId = payload.sessionId;
        playbackSessionRef.current = payload.sessionId;
        setPlaybackSessionId(payload.sessionId);
      } catch (error) {
        if (!controller.signal.aborted || timedOut) {
          setMetadataError(error.message || "Watch access could not be verified.");
          returnToDetails(timedOut ? "service" : "access");
        }
      } finally {
        window.clearTimeout(timeout);
      }
    }
    authorizePlayback();
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
      if (createdSessionId && playbackSessionRef.current === createdSessionId) {
        sendPlaybackHeartbeat(false, true);
      }
    };
  }, [mediaKey, verifiedMediaKey, kind, tvRoute?.tmdbId, tvRoute?.season, tvRoute?.episode, animeRoute?.malId, animeRoute?.episode, animeRoute?.audio]);

  useEffect(() => {
    if (!playbackSessionId) return undefined;
    const onPageHide = () => { void sendPlaybackHeartbeat(false, true); };
    const timer = window.setInterval(() => sendPlaybackHeartbeat(playingRef.current), 15000);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [playbackSessionId]);

  useEffect(() => {
    const onPlayerMessage = (event) => {
      if (event.source !== iframeRef.current?.contentWindow || event.origin !== VIDLY_PLAYBACK_ORIGIN) return;

      const data = normalizeVidlyPlaybackEvent(event.data);
      if (!data) return;
      if (kind === "tv") {
        if (data.mediaType !== "tv" || data.tmdbId !== String(tvRoute?.tmdbId || "") ||
            data.season !== tvRoute?.season || data.episode !== tvRoute?.episode) return;
      } else if (data.mediaType !== "anime" || data.tmdbId !== null ||
          data.episode !== animeRoute?.episode) return;
      const eventName = data.event;
      const watchedValue = data.currentTime;
      let durationValue = data.duration;

      if (Number.isFinite(durationValue) && durationValue > 0) {
        lastPlayerDuration.current = durationValue;
      } else if (eventName === "ended" || eventName === "timeupdate" || eventName === "play" || eventName === "pause") {
        durationValue = lastPlayerDuration.current;
      }

      if (!["play", "pause", "ended", "timeupdate"].includes(eventName)) return;
      if (eventName === "play") sendPlaybackHeartbeat(true);
      if (eventName === "pause") sendPlaybackHeartbeat(false);
      if (eventName === "ended") sendPlaybackHeartbeat(false, true);
      if (eventName === "timeupdate" && Date.now() - lastWrite.current < 5000) return;

      try {
        if (!Number.isFinite(durationValue) || durationValue <= 0) return;
        const watched = eventName === "ended" ? durationValue : watchedValue;
        if (!Number.isFinite(watched) || watched < 0) return;
        lastWrite.current = Date.now();
        const updatedAt = Date.now();
        const mediaKey = kind === "tv"
          ? "tv:" + tvRoute.tmdbId + ":s" + tvRoute.season + ":e" + tvRoute.episode
          : "anime:" + malId + ":e" + episode + ":" + (audio || "sub");
        const historyEntry = {
          key: mediaKey,
          mediaType: kind,
          mediaId: kind === "tv" ? String(tvRoute.tmdbId) : String(malId),
          tmdbId: kind === "tv" ? tvRoute.tmdbId : null,
          imdbId: null,
          title,
          posterUrl,
          season: kind === "tv" ? tvRoute.season : null,
          episode: kind === "tv" ? tvRoute.episode : Number(episode),
          audio: kind === "anime" ? (audio || "sub") : null,
          watched: Math.max(0, watched),
          duration: durationValue,
          updatedAt
        };
        const history = JSON.parse(localStorage.getItem("situla:watch-history:v1") || "[]");
        const nextHistory = [historyEntry, ...(Array.isArray(history) ? history.filter((item) => item && item.key !== mediaKey) : [])].slice(0, 500);
        localStorage.setItem("situla:watch-history:v1", JSON.stringify(nextHistory));

        if (kind === "tv") {
          const key = "situla:tv-progress:v1";
          const current = JSON.parse(localStorage.getItem(key) || "[]");
          const legacyImdbId = String(seriesInfo?.externalImdbId || "").toLowerCase();
          const matchesEpisode = (item) =>
            (Number(item?.tmdbId) === tvRoute.tmdbId ||
              (legacyImdbId && String(item?.imdbId || "").toLowerCase() === legacyImdbId)) &&
            Number(item?.season) === tvRoute.season &&
            Number(item?.episode) === tvRoute.episode;
          if (eventName === "ended") {
            localStorage.setItem(key, JSON.stringify((Array.isArray(current) ? current : []).filter((item) => !matchesEpisode(item))));
            return;
          }
          const entry = {
            tmdbId: tvRoute.tmdbId,
            title,
            posterUrl,
            season: tvRoute.season,
            episode: tvRoute.episode,
            watched: Math.max(0, watched),
            duration: durationValue,
            updatedAt
          };
          localStorage.setItem(key, JSON.stringify([
            entry,
            ...(Array.isArray(current) ? current.filter((item) => !matchesEpisode(item)) : [])
          ].slice(0, 100)));
        } else {
          const key = "situla:anime-progress:v1";
          const current = JSON.parse(localStorage.getItem(key) || "[]");
          const matchesEpisode = (item) => Number(item?.malId) === Number(malId) &&
            Number(item?.episode) === Number(episode) && item?.audio === (audio || "sub");
          const entry = {
            malId: Number(malId), title, episode: Number(episode), audio: audio || "sub",
            watched: Math.max(0, watched), duration: durationValue, updatedAt
          };
          const next = eventName === "ended"
            ? (Array.isArray(current) ? current.filter((item) => !matchesEpisode(item)) : [])
            : [entry, ...(Array.isArray(current) ? current.filter((item) => !matchesEpisode(item)) : [])].slice(0, 100);
          localStorage.setItem(key, JSON.stringify(next));
          localStorage.setItem("situla:anime-last-episode:v1", JSON.stringify({ malId: Number(malId), episode: Number(episode), audio: audio || "sub" }));
        }
      } catch {}
    };
    window.addEventListener("message", onPlayerMessage);
    return () => window.removeEventListener("message", onPlayerMessage);
  }, [kind, tmdbId, malId, season, episode, audio, title, posterUrl, tvRoute?.tmdbId, tvRoute?.season, tvRoute?.episode, seriesInfo?.externalImdbId]);

  const connectionHintUrl = (() => {
    if (kind === "tv") {
      if (verifiedMediaKey !== mediaKey || !tvRoute) return null;
      return tvSeriesPlaybackUrl(tvRoute.tmdbId, tvRoute.season, tvRoute.episode, startAt);
    }
    if (verifiedMediaKey !== mediaKey || !animeRoute) return null;
    return animeSeriesPlaybackUrl(animeRoute.malId, animeRoute.episode, animeRoute.audio, startAt);
  })();
  const playerUrl = playbackSessionId ? connectionHintUrl : null;

  useEffect(() => {
    const frame = iframeRef.current;
    if (!frame) return;
    return attachFullscreenLandscapeLock(frame);
  }, [playerUrl]);

  useEffect(() => {
    lastWrite.current = 0;
    lastPlayerDuration.current = 0;
  }, [kind, tmdbId, malId, season, episode, audio]);

  return (
    <main className="watch-screen series-watch-screen">
      <IframeConnectionHints src={connectionHintUrl} />
      <iframe
        id="situla-series-player"
        ref={iframeRef}
        key={playerUrl || "pending"}
        className="watch-frame series-watch-frame"
        src={playerUrl || "about:blank"}
        title={(metadataError || (loading ? "Preparing playback" : title)) +
          (kind === "tv" && tvRoute
            ? " · S" + tvRoute.season + " E" + tvRoute.episode
            : kind === "anime" ? " · Episode " + episode : "") + " · Vidly Slate player"}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </main>
  );
}
