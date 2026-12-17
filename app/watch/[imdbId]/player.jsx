"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { moviePlaybackUrl, normalizeVidlyPlaybackEvent, VIDLY_PLAYBACK_ORIGIN } from "../../../src/player-urls.js";
import { attachFullscreenLandscapeLock } from "../../../src/player-fullscreen.js";
import IframeConnectionHints from "../../components/iframe-connection-hints.jsx";
import WatchPlayerChrome from "../../components/watch-player-chrome.jsx";


export default function PlayerExperience({ imdbId, newExperience = false }) {
  const [movie, setMovie] = useState(null);
  const [loading, setLoading] = useState(true);
  const [catalogVerified, setCatalogVerified] = useState(false);
  const [startAt, setStartAt] = useState(0);
  const [brightness, setBrightness] = useState(1);
  const [playbackSessionId, setPlaybackSessionId] = useState(null);
  const [playbackError, setPlaybackError] = useState("");
  const router = useRouter();
  const iframeRef = useRef(null);
  const lastProgressWrite = useRef(0);
  const playbackSessionRef = useRef(null);
  const heartbeatQueueRef = useRef(Promise.resolve());
  const playingRef = useRef(false);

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
        }
      } catch {
        if (!stop) {
          playbackSessionRef.current = null;
          setPlaybackSessionId(null);
          setPlaybackError("The playback connection was lost. Reopen the Watch Page to verify access again.");
        }
      }
    };
    heartbeatQueueRef.current = heartbeatQueueRef.current.catch(() => {}).then(task);
    return heartbeatQueueRef.current;
  }

  useEffect(() => {
    // Keep the browser address canonical: IMDb route only, no legacy provider query.
    const canonicalPath = newExperience
      ? "/new/player/movie/" + encodeURIComponent(imdbId)
      : "/watch/" + encodeURIComponent(imdbId);
    if (window.location.pathname + window.location.search !== canonicalPath) {
      window.history.replaceState(window.history.state, "", canonicalPath);
    }
  }, [imdbId]);

  useEffect(() => {
    const controller = new AbortController();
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
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Movie metadata is unavailable.");
        if (!data.item) throw new Error("Movie metadata was empty.");
        const hasVidlyId = Number(data.item.tmdbId) > 0;
        setMovie({
          ...data.item,
          playerError: hasVidlyId ? "" : "This movie is missing its TMDB playback ID. Refresh the movie metadata before opening Vidly."
        });
        setCatalogVerified(hasVidlyId);
      } catch (error) {
        if (!controller.signal.aborted) {
          setMovie((current) => current
            ? { ...current, playerError: error.message || "Unable to load this movie." }
            : { imdbId, playerError: error.message || "Unable to load this movie." });
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    loadMovie();
    return () => controller.abort();
  }, [imdbId]);

  useEffect(() => {
    if (!catalogVerified) return undefined;
    const controller = new AbortController();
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
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.sessionId) throw new Error(payload.error || "Watch access could not be verified.");
        createdSessionId = payload.sessionId;
        playbackSessionRef.current = payload.sessionId;
        setPlaybackSessionId(payload.sessionId);
      } catch (error) {
        if (!controller.signal.aborted) setPlaybackError(error.message || "Watch access could not be verified.");
      }
    }
    authorizePlayback();
    return () => {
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
      {playerUrl ? (
        <>
        <iframe
          ref={iframeRef}
          key={playerUrl}
          className="watch-frame"
          src={playerUrl}
          style={{ filter: "brightness(" + brightness + ")" }}
          title={(movie?.title || "Situla movie") + " · Vidly Slate player"}
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
        <WatchPlayerChrome
          onBack={() => {
            if (window.history.length > 1) router.back();
            else router.replace(newExperience ? "/new" : "/");
          }}
          brightness={brightness}
          onBrightnessChange={setBrightness}
        />
        </>
      ) : (
        <div className="player-message">
          <div className="player-message-card">
            <div className="player-message-mark">SITULA</div>
            <h1>{loading ? "Preparing your movie" : playbackError ? "Playback unavailable" : catalogVerified ? "Checking watch access" : "Playback unavailable"}</h1>
            <p>{playbackError || movie?.playerError || (loading
              ? "Loading saved movie details…"
              : catalogVerified ? "Verifying your watch allowance before loading the player…"
              : "This title is not available in the Situla catalog yet.")}</p>
            <button type="button" className="gold-button" onClick={() => router.back()}>Back to Situla</button>
          </div>
        </div>
      )}

    </main>
  );
}
