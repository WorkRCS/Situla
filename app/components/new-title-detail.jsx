"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Play, Star } from "lucide-react";
import { optimizeTmdbImageUrl } from "../../src/media-image.js";

const API_PATH = Object.freeze({
  movie: (id) => "/api/movies/" + encodeURIComponent(id),
  tv: (id) => "/api/tv/" + encodeURIComponent(id),
  anime: (id) => "/api/anime/" + encodeURIComponent(id),
  cartoon_movie: (id) => "/api/cartoons/movies/" + encodeURIComponent(id),
  cartoon_tv: (id) => "/api/cartoons/series/" + encodeURIComponent(id)
});

function routeFor(kind, id, season, episode, audio) {
  if (kind === "movie") return "/new/player/movie/" + encodeURIComponent(id);
  if (kind === "cartoon_movie") return "/new/player/cartoon_movie/" + encodeURIComponent(id);
  if (kind === "tv") return "/new/player/tv/" + encodeURIComponent(id) + "/" + season + "/" + episode;
  if (kind === "anime") return "/new/player/anime/" + encodeURIComponent(id) + "/" + episode + "/" + audio;
  if (kind === "cartoon_tv") return "/new/player/cartoon_tv/" + encodeURIComponent(id) + "/" + season + "/" + episode;
  return "/new";
}

export default function NewTitleDetail({ kind, id }) {
  const router = useRouter();
  const [item, setItem] = useState(null);
  const [episodes, setEpisodes] = useState([]);
  const [season, setSeason] = useState("1");
  const [episode, setEpisode] = useState("1");
  const [audio, setAudio] = useState("sub");
  const [loading, setLoading] = useState(true);
  const [episodeLoading, setEpisodeLoading] = useState(false);
  const [error, setError] = useState("");
  const episodeRef = useRef(episode);
  episodeRef.current = episode;
  const imageCandidates = useMemo(() => Array.from(new Set([
    item?.posterUrl,
    item?.posterFallbackUrl,
    item?.backdropUrl,
    item?.bannerUrl
  ].filter((value) => typeof value === "string" && value.trim()))), [item]);
  const backdropCandidates = useMemo(() => Array.from(new Set([
    item?.backdropUrl,
    item?.bannerUrl,
    item?.posterUrl,
    item?.posterFallbackUrl
  ].filter((value) => typeof value === "string" && value.trim()))), [item]);
  const [posterIndex, setPosterIndex] = useState(0);
  const [backdropIndex, setBackdropIndex] = useState(0);

  useEffect(() => {
    setPosterIndex(0);
    setBackdropIndex(0);
  }, [item]);

  useEffect(() => {
    const controller = new AbortController();
    async function loadTitle() {
      setLoading(true);
      setError("");
      setItem(null);
      try {
        const endpoint = API_PATH[kind]?.(id);
        if (!endpoint) throw new Error("This title type is not supported.");
        const response = await fetch(endpoint, {
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.item) throw new Error(payload.error || "Title details are unavailable.");
        if (controller.signal.aborted) return;
        setItem(payload.item);
        try {
          const saved = JSON.parse(localStorage.getItem(kind === "movie" ? "situla:progress:v1" : kind === "tv" ? "situla:tv-progress:v1" : "situla:anime-progress:v1") || "[]");
          const progress = Array.isArray(saved) ? saved.find((entry) => kind === "movie"
            ? entry.imdbId === id
            : kind === "tv" ? Number(entry.tmdbId) === Number(id) : Number(entry.malId) === Number(id)) : null;
          if (progress?.season != null) setSeason(String(progress.season));
          if (progress?.episode != null) setEpisode(String(progress.episode));
          if (progress?.audio) setAudio(progress.audio);
        } catch {}
      } catch (requestError) {
        if (!controller.signal.aborted) setError(requestError.message || "Title details are unavailable.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    loadTitle();
    return () => controller.abort();
  }, [kind, id]);

  const selectedSeason = Number(season) || 1;
  const episodeGuide = useMemo(() => Array.isArray(item?.episodeGuide) ? item.episodeGuide : [], [item]);
  const seasonOptions = useMemo(() => {
    if (kind === "anime" || kind === "movie" || kind === "cartoon_movie") return [];
    if (kind === "tv") {
      const seasons = Array.isArray(item?.seasons) ? item.seasons : [];
      const available = seasons.filter((entry) => Number(entry.episodeCount) > 0).map((entry) => Number(entry.seasonNumber));
      return available.length ? available : [1];
    }
    const count = Math.max(1, Number(item?.numberOfSeasons) || 1);
    return Array.from({ length: Math.min(count, 40) }, (_, index) => index + 1);
  }, [kind, item]);

  useEffect(() => {
    if (!item || !["tv", "cartoon_tv"].includes(kind)) {
      setEpisodes([]);
      return undefined;
    }
    if (kind === "tv") {
      const inSeason = episodeGuide.filter((entry) => Number(entry.seasonNumber) === selectedSeason);
      if (inSeason.length) {
        setEpisodes(inSeason);
        if (!inSeason.some((entry) => Number(entry.episodeNumber) === Number(episodeRef.current))) setEpisode(String(inSeason[0].episodeNumber));
        return undefined;
      }
    }
    const controller = new AbortController();
    const endpoint = kind === "tv"
      ? "/api/tv/" + encodeURIComponent(id) + "/seasons/" + selectedSeason
      : "/api/cartoons/series/" + encodeURIComponent(id) + "/seasons/" + selectedSeason;
    setEpisodeLoading(true);
    fetch(endpoint, { cache: "no-store", credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || "Episode guide unavailable.");
        const list = kind === "cartoon_tv" ? payload.items : payload.item?.episodes;
        setEpisodes(Array.isArray(list) ? list : []);
        if (Array.isArray(list) && list.length && !list.some((entry) => Number(entry.episodeNumber) === Number(episodeRef.current))) {
          setEpisode(String(list[0].episodeNumber));
        }
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(requestError.message || "Episode guide unavailable.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setEpisodeLoading(false);
      });
    return () => controller.abort();
  }, [item, kind, id, selectedSeason, episodeGuide]);

  const poster = imageCandidates[posterIndex] || "";
  const backdrop = backdropCandidates[backdropIndex] || "";
  const title = kind === "anime" ? item?.titleEnglish || item?.title : item?.title;
  const playerHref = routeFor(kind, id, selectedSeason, Number(episode) || 1, audio);
  const warmPlayer = useCallback(() => router.prefetch(playerHref), [playerHref, router]);

  return (
    <main className="new-detail-page">
      {backdrop && <img className="new-detail-backdrop" src={optimizeTmdbImageUrl(backdrop, "w1280")} alt="" onError={() => setBackdropIndex((index) => index + 1)} />}
      <div className="new-detail-vignette" />
      <div className="new-detail-content">
        <Link href="/new" className="new-detail-back"><ArrowLeft size={17} /> Back to Situla</Link>
        {loading ? (
          <div className="new-detail-loading"><span /><span /><span /></div>
        ) : error && !item ? (
          <section className="new-detail-error" role="alert"><h1>Title unavailable</h1><p>{error}</p><Link href="/new">Return home</Link></section>
        ) : item ? (
          <div className="new-detail-layout">
            {poster && <img className="new-detail-poster" src={optimizeTmdbImageUrl(poster, "w500")} alt={title + " poster"} onError={() => setPosterIndex((index) => index + 1)} />}
            <section className="new-detail-copy">
              <span className="new-account-kicker">{kind.replace("_", " ").toUpperCase()} · SITULA</span>
              <h1>{title || "Untitled"}</h1>
              <div className="new-detail-meta">
                {(item.releaseYear || String(item.releaseDate || item.firstAirDate || item.airedFrom || "").slice(0, 4)) && <span>{item.releaseYear || String(item.releaseDate || item.firstAirDate || item.airedFrom).slice(0, 4)}</span>}
                {Number(item.voteAverage || item.score) > 0 && <span><Star size={14} fill="currentColor" /> {Number(item.voteAverage || item.score).toFixed(1)}</span>}
                {item.genres?.slice(0, 4).map((genreName) => <span key={genreName}>{genreName}</span>)}
              </div>
              <p>{item.overview || item.synopsis || "Discover this title on Situla."}</p>
              {(seasonOptions.length > 0 || kind === "anime") && (
                <div className="new-episode-controls">
                  {seasonOptions.length > 0 && <label>Season<select value={season} onChange={(event) => setSeason(event.target.value)}>{seasonOptions.map((option) => <option key={option} value={option}>Season {option}</option>)}</select></label>}
                  {kind === "anime" ? (
                    <>
                      <label>Episode<input type="number" min="1" max={Number(item.episodes) || undefined} value={episode} onChange={(event) => setEpisode(event.target.value)} /></label>
                      <label>Audio<select value={audio} onChange={(event) => setAudio(event.target.value)}><option value="sub">Sub</option><option value="dub">Dub</option></select></label>
                    </>
                  ) : (
                    <label>Episode<select value={episode} onChange={(event) => setEpisode(event.target.value)} disabled={episodeLoading || !episodes.length}>
                      {episodes.length ? episodes.map((entry) => <option key={entry.episodeNumber} value={entry.episodeNumber}>Episode {entry.episodeNumber}{entry.name ? " · " + entry.name : ""}</option>) : <option value="1">{episodeLoading ? "Loading episodes…" : "Episode 1"}</option>}
                    </select></label>
                  )}
                </div>
              )}
              {error && <p className="new-form-error" role="status">{error}</p>}
              <div className="new-hero-actions">
                <Link href={playerHref} onMouseEnter={warmPlayer} onFocus={warmPlayer} className="new-primary-action"><Play size={18} fill="currentColor" />Play</Link>
                <button type="button" className="new-secondary-action" onClick={() => {
                  try {
                    const key = "situla:saved:v1";
                    const current = JSON.parse(localStorage.getItem(key) || "[]");
                    const mediaType = kind;
                    const idKey = kind === "movie" ? "imdbId" : kind.endsWith("tv") || kind === "cartoon_movie" ? "tmdbId" : "malId";
                    const exists = current.some((entry) => entry.mediaType === mediaType && String(entry[idKey]) === String(item[idKey]));
                    const next = exists ? current.filter((entry) => !(entry.mediaType === mediaType && String(entry[idKey]) === String(item[idKey]))) : [{ ...item, mediaType }, ...current];
                    localStorage.setItem(key, JSON.stringify(next));
                    window.dispatchEvent(new Event("situla:saved-change"));
                  } catch {}
                }}>Add to My List</button>
              </div>
            </section>
          </div>
        ) : null}
      </div>
    </main>
  );
}
