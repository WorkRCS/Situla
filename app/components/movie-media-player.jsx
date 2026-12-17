"use client";

import { useEffect, useRef, useState } from "react";
import { moviePlaybackUrl, normalizeVidlyPlaybackEvent, VIDLY_PLAYBACK_ORIGIN } from "../../src/player-urls.js";
import { attachFullscreenLandscapeLock } from "../../src/player-fullscreen.js";
import IframeConnectionHints from "./iframe-connection-hints.jsx";


export default function MovieMediaPlayer({ imdbId }) {
  const [movie, setMovie] = useState(null);
  const [loading, setLoading] = useState(true);
  const [catalogVerified, setCatalogVerified] = useState(false);
  const [startAt, setStartAt] = useState(0);
  const [playbackSessionId, setPlaybackSessionId] = useState(null);
  const [playbackError, setPlaybackError] = useState("");
  const iframeRef = useRef(null);
  const lastProgressWrite = useRef(0);
  const playbackSessionRef = useRef(null);
  const heartbeatQueueRef = useRef(Promise.resolve());
  const playingRef = useRef(false);
  const detailHref = "/new/title/movie/" + encodeURIComponent(imdbId);
  function returnToDetails(issue) {
    const target = new URL(detailHref, window.location.origin);
    target.searchParams.set("playbackError", issue);
    window.location.replace(target.toString());
  }
  function returnToBrowserCheck() {
    const next = window.location.pathname + window.location.search;
    window.location.replace("/browser-check?next=" + encodeURIComponent(next));
  }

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
          setPlaybackError(payload.error || "Your watch allowance has ended. Playback is locked until cooldown finishes.");
          returnToDetails("access");
        }
      } catch {
        if (!stop) {
          playbackSessionRef.current = null;
          setPlaybackSessionId(null);
          setPlaybackError("The playback connection was lost. Reopen the Watch Page to verify access again.");
          returnToDetails("service");
        }
      }
    };
    heartbeatQueueRef.current = heartbeatQueueRef.current.catch(() => {}).then(task);
    return heartbeatQueueRef.current;
  }

  useEffect(() => {
    // Keep the browser address canonical: IMDb route only, no legacy provider query.
    const canonicalPath = "/new/player/movie/" + encodeURIComponent(imdbId);
    if (window.location.pathname + window.location.search !== canonicalPath) {
      window.history.replaceState(window.history.state, "", canonicalPath);
    }
  }, [imdbId]);

  useEffect(() => {
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 12_000);
    async function loadMovie() {
      try {
        const cached = JSON.parse(localStorage.getItem("situla:movie:" + imdbId) || "null");
        if (cached && cached.imdbId === imdbId) setMovie(cached);
      } catch {}

      try {
        const response = await fetch("/api/movies/" + encodeURIComponent(imdbId), {
          cache: "no-store",
          signal: controller.signal
        });
        if (response.url?.includes("/browser-check")) {
          returnToBrowserCheck();
          return;
        }
        const data = await response.json().catch(() => null);
        if (!response.ok || !data || typeof data !== "object") throw new Error(data?.error || "Movie metadata is unavailable.");
        if (!data.item) throw new Error("Movie metadata was empty.");
        const hasVidlyId = Number(data.item.tmdbId) > 0;
        setMovie({
          ...data.item,
          playerError: hasVidlyId ? "" : "This movie is missing its TMDB playback ID. Refresh the movie metadata before opening Vidly."
        });
        setCatalogVerified(hasVidlyId);
        if (!hasVidlyId) returnToDetails("metadata");
      } catch (error) {
        if (!controller.signal.aborted || timedOut) {
          setMovie((current) => current
            ? { ...current, playerError: error.message || "Unable to load this movie." }
            : { imdbId, playerError: error.message || "Unable to load this movie." });
          returnToDetails(timedOut ? "service" : "metadata");
        }
      } finally {
        window.clearTimeout(timeout);
        if (!controller.signal.aborted || timedOut) setLoading(false);
      }
    }
    loadMovie();
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [imdbId]);

  useEffect(() => {
    if (!catalogVerified) return undefined;
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 12_000);
    let createdSessionId = null;
    async function authorizePlayback() {
      setPlaybackError("");
      try {
        await heartbeatQueueRef.current.catch(() => {});
        if (controller.signal.aborted) return;
        const response = await fetch("/api/playback/start", {
          method: "POST",
          credentials: "same-origin",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mediaType: "movie", mediaId: imdbId })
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
          setPlaybackError(error.message || "Watch access could not be verified.");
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
  }, [catalogVerified, imdbId]);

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
    try {
      const saved = JSON.parse(localStorage.getItem("situla:progress:v1") || "[]");
      const entry = Array.isArray(saved) ? saved.find((item) => item.imdbId === imdbId) : null;
      setStartAt(entry && Number.isFinite(Number(entry.watched)) ? Math.max(0, Math.floor(Number(entry.watched))) : 0);
    } catch {
      setStartAt(0);
    }
  }, [imdbId]);

  useEffect(() => {
    const onPlayerMessage = (event) => {
      if (event.source !== iframeRef.current?.contentWindow || event.origin !== VIDLY_PLAYBACK_ORIGIN) return;
      const data = normalizeVidlyPlaybackEvent(event.data);
      if (!data || data.mediaType !== "movie" ||
          data.tmdbId !== String(movie?.tmdbId || "")) return;
      const eventName = data.event;
      if (!["play", "pause", "ended", "timeupdate"].includes(eventName)) return;
      if (eventName === "play") sendPlaybackHeartbeat(true);
      if (eventName === "pause") sendPlaybackHeartbeat(false);
      if (eventName === "ended") sendPlaybackHeartbeat(false, true);
      if (eventName === "timeupdate" && Date.now() - lastProgressWrite.current < 5000) return;
      lastProgressWrite.current = Date.now();

      try {
        const watchedValue = data.currentTime;
        const duration = data.duration;
        if (!Number.isFinite(duration) || duration <= 0) return;
        const watched = eventName === "ended" ? duration : watchedValue;
        if (!Number.isFinite(watched) || watched < 0) return;

        const updatedAt = Date.now();
        const historyKey = "movie:" + imdbId;
        const historyEntry = {
          key: historyKey,
          mediaType: "movie",
          mediaId: imdbId,
          imdbId,
          title: movie?.title || "Movie",
          posterUrl: movie?.posterUrl || null,
          watched: Math.max(0, watched),
          duration,
          updatedAt
        };
        const currentHistory = JSON.parse(localStorage.getItem("situla:watch-history:v1") || "[]");
        const nextHistory = [historyEntry, ...(Array.isArray(currentHistory) ? currentHistory.filter((item) => item.key !== historyKey) : [])].slice(0, 500);
        localStorage.setItem("situla:watch-history:v1", JSON.stringify(nextHistory));

        const key = "situla:progress:v1";
        const current = JSON.parse(localStorage.getItem(key) || "[]");
        if (eventName === "ended") {
          localStorage.setItem(key, JSON.stringify((Array.isArray(current) ? current : []).filter((item) => item.imdbId !== imdbId)));
          return;
        }
        const entry = {
          imdbId,
          title: movie?.title || "Movie",
          posterUrl: movie?.posterUrl || null,
          backdropUrl: movie?.backdropUrl || null,
          releaseYear: movie?.releaseYear || null,
          voteAverage: movie?.voteAverage || 0,
          genres: movie?.genres || [],
          runtime: movie?.runtime || null,
          watched: Math.max(0, watched),
          duration,
          updatedAt
        };
        const next = [entry, ...(Array.isArray(current) ? current.filter((item) => item.imdbId !== imdbId) : [])].slice(0, 20);
        localStorage.setItem(key, JSON.stringify(next));
      } catch {}
    };
    window.addEventListener("message", onPlayerMessage);
    return () => window.removeEventListener("message", onPlayerMessage);
  }, [movie, imdbId]);

  const connectionHintUrl = catalogVerified && Number(movie?.tmdbId) > 0
    ? moviePlaybackUrl(movie.tmdbId, startAt)
    : null;
  const playerUrl = playbackSessionId ? connectionHintUrl : null;

  useEffect(() => {
    const frame = iframeRef.current;
    if (!frame) return;
    return attachFullscreenLandscapeLock(frame);
  }, [playerUrl]);

  return (
    <main className="watch-screen">
      <IframeConnectionHints src={connectionHintUrl} />
      <iframe
        ref={iframeRef}
        key={playerUrl || "pending"}
        className="watch-frame"
        src={playerUrl || "about:blank"}
        title={(playbackError || movie?.playerError || (loading ? "Preparing movie playback" : movie?.title || "Movie")) + " · Vidly Slate player"}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </main>
  );
}
