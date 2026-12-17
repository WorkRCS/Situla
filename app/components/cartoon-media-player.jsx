"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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

export default function CartoonMediaPlayer({ type, tmdbId, seasonNumber, episodeNumber }) {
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
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const isMovie = type === "movie";
  const mediaType = isMovie ? "cartoon_movie" : "cartoon_tv";
  const historyKey = isMovie
    ? "cartoon_movie:" + tmdbId
    : "cartoon_tv:" + tmdbId + ":s" + seasonNumber + ":e" + episodeNumber;

  const detailHref = isMovie
    ? "/new/title/cartoon_movie/" + encodeURIComponent(tmdbId)
    : "/new/title/cartoon_tv/" + encodeURIComponent(tmdbId);

  function returnToDetails(issue) {
    const target = new URL(detailHref, window.location.origin);
    target.searchParams.set("playbackError", issue);
    window.location.replace(target.toString());
  }

  function returnToBrowserCheck() {
    const next = window.location.pathname + window.location.search;
    window.location.replace("/browser-check?next=" + encodeURIComponent(next));
  }

  useEffect(() => {
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 12_000);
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
        if (response.url?.includes("/browser-check")) {
          returnToBrowserCheck();
          return;
        }
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload || typeof payload !== "object" || !payload.item || typeof payload.item !== "object") {
          throw new Error(payload?.error || "Approved cartoon title not found.");
        }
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
        if (!controller.signal.aborted || timedOut) {
          setError(requestError.message || "Cartoon playback metadata could not be loaded.");
          returnToDetails(timedOut ? "service" : "metadata");
        }
      } finally {
        window.clearTimeout(timeout);
        if (!controller.signal.aborted || timedOut) setLoading(false);
      }
    }
    loadMetadata();
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [isMovie, tmdbId, seasonNumber, episodeNumber, historyKey]);

  useEffect(() => {
    if (!playbackReady || !iframeUrl) return undefined;
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 12_000);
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
        if (response.url?.includes("/browser-check")) {
          returnToBrowserCheck();
          return;
        }
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.sessionId) throw new Error(payload?.error || "Watch access could not be verified.");
        if (controller.signal.aborted) {
          void stopSession(payload.sessionId);
          return;
        }
        createdSession = payload.sessionId;
        sessionRef.current = payload.sessionId;
        setSessionId(payload.sessionId);
      } catch (requestError) {
        if (!controller.signal.aborted || timedOut) {
          setError(requestError.message || "Watch access could not be verified.");
          returnToDetails(timedOut ? "service" : "access");
        }
      } finally {
        window.clearTimeout(timeout);
      }
    }
    authorize();
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
      if (createdSession) {
        void stopSession(createdSession);
        if (sessionRef.current === createdSession) sessionRef.current = "";
      }
    };
  }, [playbackReady, iframeUrl, mediaType, isMovie, tmdbId, seasonNumber, episodeNumber]);

  const sendHeartbeat = useCallback(async (isPlaying) => {
    const activeSession = sessionRef.current;
    if (!activeSession) return;
    try {
      await fetch("/api/playback/heartbeat", {
        method: "POST",
        credentials: "same-origin",
        signal: AbortSignal.timeout(8_000),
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
  const playerUrl = iframeUrl && sessionId && !error ? iframeUrl : null;

  useEffect(() => {
    const frame = iframeRef.current;
    if (!frame) return undefined;
    return attachFullscreenLandscapeLock(frame);
  }, [playerUrl]);

  return (
    <main className={"watch-screen" + (isMovie ? "" : " series-watch-screen")}>
      <IframeConnectionHints src={iframeUrl} />
      <iframe
        ref={iframeRef}
        key={playerUrl || "pending"}
        className={"watch-frame" + (isMovie ? "" : " series-watch-frame")}
        src={playerUrl || "about:blank"}
        title={(error || (loading ? "Preparing cartoon playback" : title)) +
          (isMovie ? " cartoon movie player" : " · S" + seasonNumber + " E" + episodeNumber) + " · Vidly Slate"}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </main>
  );
}
