"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  cartoonMoviePlaybackUrl,
  cartoonTvPlaybackUrl,
  normalizeVidlyPlaybackEvent,
  VIDLY_PLAYBACK_ORIGIN
} from "../../src/player-urls.js";
import IframeConnectionHints from "./iframe-connection-hints.jsx";
import { attachFullscreenLandscapeLock } from "../../src/player-fullscreen.js";

function readResume(key) {
  try {
    const entries = JSON.parse(localStorage.getItem("situla:watch-history:v1") || "[]");
    const item = Array.isArray(entries) ? entries.find((entry) => entry?.key === key) : null;
    const watched = Number(item?.watched);
    const duration = Number(item?.duration);
    return Number.isFinite(watched) && watched > 0 && (!duration || watched < duration * 0.96)
      ? Math.floor(watched) : 0;
  } catch {
    return 0;
  }
}

function writeHistory(entry) {
  try {
    const current = JSON.parse(localStorage.getItem("situla:watch-history:v1") || "[]");
    const list = Array.isArray(current) ? current : [];
    const next = [entry, ...list.filter((item) => item?.key !== entry.key)].slice(0, 500);
    localStorage.setItem("situla:watch-history:v1", JSON.stringify(next));
  } catch {}
}

async function stopSession(sessionId) {
  if (!sessionId) return;
  try {
    await fetch("/api/playback/stop", {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId })
    });
  } catch {}
}

export default function CartoonMediaPlayer({ type, tmdbId, seasonNumber, episodeNumber, newExperience = false }) {
  const router = useRouter();
  const iframeRef = useRef(null);
  const sessionRef = useRef("");
  const playingRef = useRef(false);
  const lastWriteRef = useRef(0);
  const [item, setItem] = useState(null);
  const [episode, setEpisode] = useState(null);
  const [iframeUrl, setIframeUrl] = useState("");
  const [startAt, setStartAt] = useState(0);
  const [sessionId, setSessionId] = useState("");
  const [loading, setLoading] = useState(true);
  const [playbackReady, setPlaybackReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const [retryVersion, setRetryVersion] = useState(0);
  const [playbackRetryVersion, setPlaybackRetryVersion] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const isMovie = type === "movie";
  const mediaType = isMovie ? "cartoon_movie" : "cartoon_tv";
  const historyKey = isMovie
    ? "cartoon_movie:" + tmdbId
    : "cartoon_tv:" + tmdbId + ":s" + seasonNumber + ":e" + episodeNumber;

  useEffect(() => {
    const controller = new AbortController();
    async function loadMetadata() {
      setLoading(true);
      setError("");
      setItem(null);
      setEpisode(null);
      setIframeUrl("");
      setPlaybackReady(false);
      try {
        const endpoint = isMovie
          ? "/api/cartoons/movies/" + encodeURIComponent(tmdbId)
          : "/api/cartoons/series/" + encodeURIComponent(tmdbId) + "/seasons/" +
            encodeURIComponent(seasonNumber);
        const response = await fetch(endpoint, {
          cache: "no-store", credentials: "same-origin", signal: controller.signal
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.item) throw new Error(payload.error || "Approved cartoon title not found.");
        if (controller.signal.aborted) return;
        setItem(payload.item);

        if (isMovie) {
          const resume = readResume(historyKey);
          setStartAt(resume);
          const url = cartoonMoviePlaybackUrl(tmdbId, resume);
          if (!url) throw new Error("This cartoon movie has an invalid playback ID.");
          setIframeUrl(url);
        } else {
          const selectedEpisode = (Array.isArray(payload.items) ? payload.items : [])
            .find((entry) => Number(entry.episodeNumber) === Number(episodeNumber));
          if (!selectedEpisode) throw new Error("This episode is not in the approved episode guide.");
          setEpisode(selectedEpisode);
          const resume = readResume(historyKey);
          setStartAt(resume);
          const url = cartoonTvPlaybackUrl(tmdbId, seasonNumber, episodeNumber, resume);
          if (!url) throw new Error("This cartoon episode has an invalid playback route.");
          setIframeUrl(url);
        }
        setPlaybackReady(true);
      } catch (requestError) {
        if (!controller.signal.aborted) setError(requestError.message || "Cartoon playback metadata could not be loaded.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    loadMetadata();
    return () => controller.abort();
  }, [isMovie, tmdbId, seasonNumber, episodeNumber, historyKey, retryVersion]);

  useEffect(() => {
    if (!playbackReady || !iframeUrl) return undefined;
    const controller = new AbortController();
    let createdSession = "";
    async function authorize() {
      try {
        const response = await fetch("/api/playback/start", {
          method: "POST",
          credentials: "same-origin",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(isMovie
            ? { mediaType, mediaId: String(tmdbId) }
            : { mediaType, mediaId: String(tmdbId), season: Number(seasonNumber), episode: Number(episodeNumber) })
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.sessionId) throw new Error(payload.error || "Watch access could not be verified.");
        if (controller.signal.aborted) {
          void stopSession(payload.sessionId);
          return;
        }
        createdSession = payload.sessionId;
        sessionRef.current = payload.sessionId;
        setSessionId(payload.sessionId);
      } catch (requestError) {
        if (!controller.signal.aborted) setError(requestError.message || "Watch access could not be verified.");
      }
    }
    authorize();
    return () => {
      controller.abort();
      if (createdSession) {
        void stopSession(createdSession);
        if (sessionRef.current === createdSession) sessionRef.current = "";
      }
    };
  }, [playbackReady, iframeUrl, mediaType, isMovie, tmdbId, seasonNumber, episodeNumber, playbackRetryVersion]);

  const sendHeartbeat = useCallback(async (isPlaying) => {
    const activeSession = sessionRef.current;
    if (!activeSession) return;
    try {
      await fetch("/api/playback/heartbeat", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: activeSession, playing: Boolean(isPlaying) })
      });
    } catch {}
  }, []);

  useEffect(() => {
    if (!sessionId) return undefined;
    const timer = window.setInterval(() => { void sendHeartbeat(playingRef.current); }, 15000);
    const onPageHide = () => { void stopSession(sessionId); };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [sessionId, sendHeartbeat]);

  useEffect(() => {
    const onMessage = (event) => {
      if (event.source !== iframeRef.current?.contentWindow || event.origin !== VIDLY_PLAYBACK_ORIGIN) return;
      const data = normalizeVidlyPlaybackEvent(event.data);
      if (!data) return;
      const expectedMediaType = isMovie ? "movie" : "tv";
      if (data.mediaType !== expectedMediaType || data.tmdbId !== String(tmdbId)) return;
      if (!isMovie && (data.season !== Number(seasonNumber) || data.episode !== Number(episodeNumber))) return;
      const eventName = data.event;
      const nextDuration = Number(data.duration);
      const nextTime = Number(data.currentTime);
      if (Number.isFinite(nextDuration) && nextDuration > 0) setDuration(nextDuration);
      if (Number.isFinite(nextTime) && nextTime >= 0) setCurrentTime(nextTime);
      if (eventName === "play") {
        playingRef.current = true;
        setPlaying(true);
        void sendHeartbeat(true);
      } else if (eventName === "pause") {
        playingRef.current = false;
        setPlaying(false);
        void sendHeartbeat(false);
      } else if (eventName === "ended") {
        playingRef.current = false;
        setPlaying(false);
        void stopSession(sessionRef.current);
        sessionRef.current = "";
        setSessionId("");
      }

      if (["timeupdate", "pause", "ended"].includes(eventName) && Date.now() - lastWriteRef.current > 4000) {
        const actualDuration = Number.isFinite(nextDuration) && nextDuration > 0 ? nextDuration : duration;
        const actualTime = eventName === "ended" && actualDuration > 0
          ? actualDuration : Number.isFinite(nextTime) && nextTime >= 0 ? nextTime : currentTime;
        if (actualTime >= 0 && actualDuration > 0) {
          lastWriteRef.current = Date.now();
          writeHistory({
            key: historyKey,
            mediaType,
            mediaId: String(tmdbId),
            tmdbId: Number(tmdbId),
            title: item?.title || "Cartoon",
            posterUrl: item?.posterUrl || null,
            season: isMovie ? null : Number(seasonNumber),
            episode: isMovie ? null : Number(episodeNumber),
            watched: actualTime,
            duration: actualDuration,
            updatedAt: Date.now()
          });
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [sendHeartbeat, historyKey, mediaType, tmdbId, item, isMovie, seasonNumber, episodeNumber, duration, currentTime]);

  const title = item?.title || "Cartoon";
  const detailHref = newExperience
    ? isMovie ? "/new/title/cartoon_movie/" + tmdbId : "/new/title/cartoon_tv/" + tmdbId
    : isMovie ? "/cartoons/movies" : "/cartoons/tv/" + tmdbId;
  const episodeLabel = !isMovie && episode
    ? " · S" + seasonNumber + " E" + episodeNumber + " — " + episode.name
    : "";
  const playerUrl = iframeUrl && sessionId && !error ? iframeUrl : null;

  useEffect(() => {
    const frame = iframeRef.current;
    if (!frame) return undefined;
    return attachFullscreenLandscapeLock(frame);
  }, [playerUrl]);

  function backToDetail() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.replace(detailHref);
  }

  return (
    <main className={"watch-screen cartoon-watch-screen" + (isMovie ? "" : " series-watch-screen")}>
      <IframeConnectionHints src={iframeUrl} />
      {playerUrl ? (
        <>
        <iframe
          ref={iframeRef}
          key={playerUrl}
          className={"watch-frame" + (isMovie ? "" : " series-watch-frame")}
          src={playerUrl}
          title={title + (isMovie ? " cartoon movie player" : " · S" + seasonNumber + " E" + episodeNumber)}
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
        </>
      ) : (
        <div className="player-message">
          <div className="player-message-card">
            <div className="player-message-mark cartoon-player-message-brand"><img src="/icon.svg" alt="" width="26" height="26" /><span>SITULA</span></div>
            <h1>{loading ? "Preparing playback" : error ? "Playback unavailable" : "Checking watch access"}</h1>
            <p>{error || (loading
              ? "Loading approved cartoon details…"
              : "Verifying your watch allowance before opening the player…")}</p>
            <div className="player-message-actions">
              <button type="button" className="gold-button" onClick={backToDetail}>Back to Situla</button>
              {error && !loading && (
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => {
                    setError("");
                    if (playbackReady) {
                      setPlaybackRetryVersion((version) => version + 1);
                    } else {
                      setLoading(true);
                      setRetryVersion((version) => version + 1);
                    }
                  }}
                >
                  Try again
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {isMovie ? (
        <header className="watch-topbar cartoon-watch-topbar">
          <button type="button" onClick={backToDetail} className="watch-control" aria-label="Back to Cartoon Movies">
            <i className="bi bi-arrow-left" aria-hidden="true" />
          </button>
          <div className="watch-title">
            <div className="cartoon-player-brand"><img src="/icon.svg" alt="" width="24" height="24" /><p className="cartoon-player-kicker">SITULA PLAYER · CARTOON MOVIE</p></div>
            <h1 className="truncate text-sm font-bold">{title}</h1>
          </div>
        </header>
      ) : (
        <div className="series-watch-context cartoon-watch-context" role="group" aria-label="Cartoon episode player information">
          <button type="button" onClick={backToDetail} className="watch-control" aria-label="Back to Cartoon Series">
            <i className="bi bi-arrow-left" aria-hidden="true" />
          </button>
          <div className="watch-title">
            <div className="cartoon-player-brand"><img src="/icon.svg" alt="" width="24" height="24" /><p className="cartoon-player-kicker">SITULA · CARTOON TV PLAYER</p></div>
            <h1 className="truncate text-sm font-bold">{title}{episodeLabel}</h1>
          </div>
        </div>
      )}
    </main>
  );
}
