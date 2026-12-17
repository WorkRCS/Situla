"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Film,
  Home,
  Info,
  LoaderCircle,
  LogIn,
  LogOut,
  LockKeyhole,
  Mail,
  Play,
  Search,
  Settings,
  Sparkles,
  RefreshCw,
  Share2,
  Tv,
  ToggleLeft,
  ToggleRight,
  UserRound,
  X
} from "lucide-react";
import { optimizeTmdbImageUrl } from "../../src/media-image";
import { fetchNewCatalogBatch, mergeFreshCatalogItems } from "../../src/new-catalog-feed.js";

const SHARE_POSTER_CACHE_LIMIT = 8;
const SHARE_POSTER_MAX_BYTES = 8 * 1024 * 1024;
const MAX_CATALOG_PAGES = 40;
const sharePosterBlobs = new Map();
const sharePosterRequests = new Map();

async function prepareSharePosterBlob(posterUrl) {
  const key = String(posterUrl || "");
  if (!key) return null;
  if (sharePosterBlobs.has(key)) {
    const cached = sharePosterBlobs.get(key);
    sharePosterBlobs.delete(key);
    sharePosterBlobs.set(key, cached);
    return cached;
  }
  if (sharePosterRequests.has(key)) return sharePosterRequests.get(key);

  const request = (async () => {
    const response = await fetch("/api/share-poster?url=" + encodeURIComponent(key), {
      cache: "force-cache",
      credentials: "same-origin",
      signal: AbortSignal.timeout(15_000)
    });
    if (!response.ok) throw new Error("Poster could not be prepared for sharing.");
    const blob = await response.blob();
    if (!["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"].includes(blob.type) ||
        !blob.size || blob.size > SHARE_POSTER_MAX_BYTES) {
      throw new Error("The poster is not a supported share image.");
    }
    return blob;
  })();

  sharePosterRequests.set(key, request);
  try {
    const blob = await request;
    sharePosterBlobs.set(key, blob);
    while (sharePosterBlobs.size > SHARE_POSTER_CACHE_LIMIT) {
      const oldestKey = sharePosterBlobs.keys().next().value;
      if (oldestKey === undefined) break;
      sharePosterBlobs.delete(oldestKey);
    }
    return blob;
  } finally {
    sharePosterRequests.delete(key);
  }
}

function createSharePosterFile(title, blob) {
  const extensions = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/avif": "avif",
    "image/gif": "gif"
  };
  const slug = String(title || "situla-poster")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48)
    .toLowerCase() || "situla-poster";
  return new File([blob], slug + "." + extensions[blob.type], {
    type: blob.type,
    lastModified: Date.now()
  });
}

const NAV_ITEMS = [
  { id: "home", label: "Home", icon: Home, href: "/new" },
  { id: "movies", label: "Movies", icon: Film, href: "/new/movies" },
  { id: "tv", label: "TV Shows", icon: Tv, href: "/new/tv" },
  { id: "anime", label: "Anime", icon: Sparkles, href: "/new/anime" },
  { id: "cartoons", label: "Cartoons", icon: Film, href: "/new/cartoons" },
  { id: "saved", label: "My List", icon: Bookmark, href: "/new/saved" }
];

function isCartoonKind(kind) {
  return String(kind || "").startsWith("cartoon_");
}

function mediaTitle(item, kind) {
  if (kind === "anime") return item.titleEnglish || item.title || "Untitled";
  return item.title || item.name || "Untitled";
}

function mediaPoster(item) {
  return item.posterUrl || item.posterFallbackUrl || item.backdropUrl || item.bannerUrl || "";
}

function mediaBackdrop(item) {
  return item.backdropUrl || item.bannerUrl || item.posterUrl || item.posterFallbackUrl || "";
}

function mediaMeta(item, kind) {
  const year = item.releaseYear || String(item.releaseDate || item.firstAirDate || item.airedFrom || "").slice(0, 4);
  const rating = kind === "anime" ? item.score : item.voteAverage;
  const genres = Array.isArray(item.genres) ? item.genres.slice(0, 2) : [];
  return [year, rating > 0 ? Number(rating).toFixed(1) + " match" : "", ...genres].filter(Boolean);
}

function mediaRoute(item, kind) {
  const titlePath = (type, id) => "/new/title/" + type + "/" + encodeURIComponent(String(id));
  if (kind === "movie") {
    const id = String(item.imdbId || "").trim();
    return /^tt\d{5,12}$/.test(id) ? titlePath("movie", id) : null;
  }
  if (kind === "tv") {
    const id = Number(item.tmdbId);
    return Number.isSafeInteger(id) && id > 0 ? titlePath("tv", id) : null;
  }
  if (kind === "anime") {
    const id = Number(item.malId);
    return Number.isSafeInteger(id) && id > 0 ? titlePath("anime", id) : null;
  }
  if (kind === "cartoon_movie") {
    const id = Number(item.tmdbId);
    return Number.isSafeInteger(id) && id > 0 ? titlePath("cartoon_movie", id) : null;
  }
  if (kind === "cartoon_tv") {
    const id = Number(item.tmdbId);
    return Number.isSafeInteger(id) && id > 0 ? titlePath("cartoon_tv", id) : null;
  }
  return null;
}

function playerRoute(item, kind) {
  if (kind === "movie") {
    const id = String(item.imdbId || item.mediaId || "").trim();
    return /^tt\d{5,12}$/.test(id) ? "/new/player/movie/" + encodeURIComponent(id) : mediaRoute(item, kind);
  }
  if (kind === "tv") {
    const id = Number(item.tmdbId || item.mediaId);
    const season = Math.max(0, Number(item.season) || 0);
    const episode = Math.max(1, Number(item.episode) || 1);
    return Number.isSafeInteger(id) && id > 0
      ? "/new/player/tv/" + id + "/" + season + "/" + episode
      : mediaRoute(item, kind);
  }
  if (kind === "anime") {
    const id = Number(item.malId || item.mediaId);
    const episode = Math.max(1, Number(item.episode) || 1);
    const audio = item.audio === "dub" ? "dub" : "sub";
    return Number.isSafeInteger(id) && id > 0
      ? "/new/player/anime/" + id + "/" + episode + "/" + audio
      : mediaRoute(item, kind);
  }
  if (kind === "cartoon_movie") {
    const id = Number(item.tmdbId || item.mediaId);
    return Number.isSafeInteger(id) && id > 0 ? "/new/player/cartoon_movie/" + id : mediaRoute(item, kind);
  }
  if (kind === "cartoon_tv") {
    const id = Number(item.tmdbId || item.mediaId);
    const season = Math.max(0, Number(item.season) || 1);
    const episode = Math.max(1, Number(item.episode) || 1);
    return Number.isSafeInteger(id) && id > 0
      ? "/new/player/cartoon_tv/" + id + "/" + season + "/" + episode
      : mediaRoute(item, kind);
  }
  return null;
}

function getSavedKey(item, kind) {
  const id = kind === "movie" ? item.imdbId : kind === "tv" || kind === "cartoon_tv" || kind === "cartoon_movie" ? item.tmdbId : item.malId;
  return kind + ":" + String(id || "");
}

function mergeCatalogItems(current, incoming) {
  const seen = new Set(current.map((item) => getSavedKey(item, item._kind || item.mediaType || "movie")));
  const next = current.slice();
  incoming.forEach((item) => {
    const key = getSavedKey(item, item._kind || item.mediaType || "movie");
    if (!seen.has(key)) {
      seen.add(key);
      next.push(item);
    }
  });
  return next;
}

function imageCandidates(item) {
  return [
    item.posterUrl,
    item.posterFallbackUrl,
    item.backdropUrl,
    item.bannerUrl
  ].filter((value, index, values) => typeof value === "string" && value.trim() && values.indexOf(value) === index);
}

function SafeImage({ item, size = "w342", className = "", alt = "", eager = false, preferred = "poster" }) {
  const candidates = preferred === "backdrop"
    ? [item.backdropUrl, item.bannerUrl, item.posterUrl, item.posterFallbackUrl].filter((value, index, values) =>
        typeof value === "string" && value.trim() && values.indexOf(value) === index)
    : imageCandidates(item);
  const [candidateIndex, setCandidateIndex] = useState(0);
  const src = candidates[candidateIndex] ? optimizeTmdbImageUrl(candidates[candidateIndex], size) : "";

  useEffect(() => setCandidateIndex(0), [candidates.join("|")]);
  if (!src) return <span className="new-media-fallback"><Film size={22} /></span>;
  return (
    <img
      className={className}
      src={src}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : "auto"}
      decoding="async"
      onError={() => setCandidateIndex((index) => index >= 0 && index + 1 < candidates.length ? index + 1 : -1)}
    />
  );
}

function Shelf({ title, eyebrow, items, kind, onOpen, saved, onToggleSaved, onShare, onPrepareShare, variant = "poster" }) {
  const trackRef = useRef(null);
  const scroll = useCallback((direction) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollBy({ left: direction * Math.max(320, track.clientWidth * 0.78), behavior: "smooth" });
  }, []);

  if (!items.length) return null;

  return (
    <section className={"new-shelf new-shelf-" + variant} aria-label={title}>
      <header className="new-shelf-heading">
        <div>
          {eyebrow && <span>{eyebrow}</span>}
          <h2>{title}</h2>
        </div>
        {variant !== "grid" && <div className="new-shelf-arrows">
          <button type="button" onClick={() => scroll(-1)} aria-label={"Scroll " + title + " left"}><ChevronLeft size={18} /></button>
          <button type="button" onClick={() => scroll(1)} aria-label={"Scroll " + title + " right"}><ChevronRight size={18} /></button>
        </div>}
      </header>
      <div className={variant === "grid" ? "new-catalog-grid" : "new-shelf-track"} ref={trackRef}>
        {items.map((item, index) => {
          const itemKind = item._kind || item.mediaType || kind;
          const key = getSavedKey(item, itemKind);
          const poster = mediaPoster(item);
          const hasBackdrop = Boolean(item.backdropUrl || item.bannerUrl);
          const artShape = hasBackdrop && index % 4 === 0 ? "landscape" : index % 5 === 0 ? "square" : "portrait";
          const route = variant === "continue" ? playerRoute(item, itemKind) : mediaRoute(item, itemKind);
          return (
            <article className={"new-media-card" + (variant === "ranked" ? " is-ranked" : "")} key={key + ":" + index}>
              {variant === "ranked" && <span className="new-media-rank" aria-hidden="true">{index + 1}</span>}
              {route ? (
                <Link className="new-media-open" href={route} prefetch={false} onClick={() => onOpen?.(item, itemKind)}>
                  <span className={"new-media-art is-" + artShape}>
                    {poster ? <SafeImage item={item} size={artShape === "landscape" ? "w780" : "w342"} preferred={artShape === "landscape" ? "backdrop" : "poster"} /> : <span className="new-media-fallback"><Film size={22} /></span>}
                    <span className="new-media-play"><Play size={16} fill="currentColor" /></span>
                  </span>
                  <strong>{mediaTitle(item, itemKind)}</strong>
                  <small>{mediaMeta(item, itemKind).slice(0, 3).join(" · ")}</small>
                </Link>
              ) : (
                <span className="new-media-open">
                  <span className="new-media-art"><span className="new-media-fallback"><Film size={22} /></span></span>
                  <strong>{mediaTitle(item, itemKind)}</strong>
                </span>
              )}
              <button
                type="button"
                className={"new-media-save" + (saved.has(key) ? " is-saved" : "")}
                onClick={() => onToggleSaved(item, itemKind)}
                aria-label={(saved.has(key) ? "Remove " : "Add ") + mediaTitle(item, itemKind) + (saved.has(key) ? " from My List" : " to My List")}
                aria-pressed={saved.has(key)}
              >
                {saved.has(key) ? <Check size={19} /> : <Bookmark size={19} />}
              </button>
              <button
                type="button"
                className="new-media-share"
                onClick={() => onShare?.(item, itemKind)}
                onPointerEnter={() => onPrepareShare?.(item)}
                onFocus={() => onPrepareShare?.(item)}
                aria-label={"Share " + mediaTitle(item, itemKind)}
                title="Share title, poster and direct link"
              >
                <Share2 size={19} />
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function CatalogSkeletonGrid() {
  return <div className="new-catalog-grid" aria-hidden="true">{Array.from({ length: 5 }, (_, index) => <div className="new-card-skeleton" key={index} />)}</div>;
}

function CatalogNotice({ message, onRetry }) {
  if (!message) return null;
  return (
    <div className="new-error new-catalog-notice" role="status">
      <span>{message}</span>
      <button type="button" onClick={onRetry}><RefreshCw size={15} />Retry</button>
    </div>
  );
}

function loadSaved() {
  if (typeof window === "undefined") return [];
  try {
    const value = JSON.parse(localStorage.getItem("situla:saved:v1") || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function loadHistory() {
  if (typeof window === "undefined") return [];
  try {
    const value = JSON.parse(localStorage.getItem("situla:watch-history:v1") || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function navigateToBrowserVerification() {
  const next = window.location.pathname + window.location.search;
  window.location.assign("/browser-check?next=" + encodeURIComponent(next));
}

function createCatalogSeed() {
  return globalThis.crypto?.randomUUID?.() ||
    (Date.now().toString(36) + "-" + Math.random().toString(36).slice(2));
}

export default function NewCinemaApp({ view = "home", initialQuery = "", children }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [movies, setMovies] = useState([]);
  const [tv, setTv] = useState([]);
  const [anime, setAnime] = useState([]);
  const [cartoons, setCartoons] = useState([]);
  const [catalogFeed, setCatalogFeed] = useState([]);
  const [nextCatalogPage, setNextCatalogPage] = useState(2);
  const [catalogHasMore, setCatalogHasMore] = useState(false);
  const [catalogLoadingMore, setCatalogLoadingMore] = useState(false);
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [catalogRefreshError, setCatalogRefreshError] = useState("");
  const [heroIndex, setHeroIndex] = useState(0);
  const [searchOpen, setSearchOpen] = useState(view === "search" || Boolean(initialQuery));
  const [search, setSearch] = useState(initialQuery);
  const [searchItems, setSearchItems] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [savedItems, setSavedItems] = useState(() => loadSaved());
  const [historyItems, setHistoryItems] = useState(() => loadHistory());
  const feedSentinelRef = useRef(null);
  const feedAutoLoadArmedRef = useRef(true);
  const loadingMoreRef = useRef(false);
  const catalogSeedRef = useRef("");
  const catalogControllerRef = useRef(null);
  const partialCatalogSourcesRef = useRef(new Map());
  const catalogRefreshControllerRef = useRef(null);
  const catalogRefreshInFlightRef = useRef(false);
  const [kidsMode, setKidsMode] = useState(false);
  const [kidsModeReady, setKidsModeReady] = useState(false);
  const [kidsModeBusy, setKidsModeBusy] = useState(false);
  const [kidsModeError, setKidsModeError] = useState("");
  const [kidsModeRetry, setKidsModeRetry] = useState(0);
  const [accountUser, setAccountUser] = useState(null);
  const [accountReady, setAccountReady] = useState(false);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginPasswordVisible, setLoginPasswordVisible] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [accountError, setAccountError] = useState("");

  useEffect(() => {
    if (view === "search") {
      setSearch(initialQuery);
      setSearchOpen(true);
    } else if (initialQuery) {
      setSearch(initialQuery);
    }
  }, [initialQuery, view]);

  useEffect(() => {
    let active = true;
    let timedOut = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 8000);
    async function loadKidsMode() {
      try {
        const response = await fetch("/api/kids-mode", { cache: "no-store", credentials: "same-origin", signal: controller.signal });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || typeof payload.enabled !== "boolean") {
          if (active) setKidsModeError(payload.error || "Kids Mode access could not be verified.");
          return;
        }
        if (active) {
          setKidsMode(payload.enabled);
          setKidsModeError("");
        }
      } catch (requestError) {
        if (active && (!controller.signal.aborted || timedOut)) {
          setKidsModeError(timedOut ? "Kids Mode access check timed out." : requestError.message || "Kids Mode access could not be verified.");
        }
      } finally {
        window.clearTimeout(timeout);
        if (active) setKidsModeReady(true);
      }
    }
    loadKidsMode();
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [kidsModeRetry]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    async function loadAccount() {
      try {
        const response = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store", signal: controller.signal });
        const payload = await response.json().catch(() => ({}));
        if (active && response.ok && payload.user) setAccountUser(payload.user);
        else if (active && response.status === 401) setAccountUser(null);
      } catch {
        if (active && !controller.signal.aborted) setAccountError("Account status is unavailable.");
      } finally {
        if (active) setAccountReady(true);
      }
    }
    loadAccount();
    const refresh = () => loadAccount();
    window.addEventListener("situla:auth-change", refresh);
    return () => {
      active = false;
      controller.abort();
      window.removeEventListener("situla:auth-change", refresh);
    };
  }, []);

  const toggleKidsMode = useCallback(async () => {
    if (!kidsModeReady || kidsModeBusy) return;
    const nextMode = !kidsMode;
    setKidsMode(nextMode);
    setKidsModeBusy(true);
    setKidsModeError("");
    try {
      const response = await fetch("/api/kids-mode", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextMode })
      });
      const payload = await response.json().catch(() => ({}));
      if (response.ok && typeof payload.enabled === "boolean") setKidsMode(payload.enabled);
      else {
        setKidsMode(!nextMode);
        setKidsModeError(payload.error || "Kids Mode could not be updated.");
      }
    } catch (requestError) {
      setKidsMode(!nextMode);
      setKidsModeError(requestError.message || "Kids Mode could not be updated.");
    } finally {
      setKidsModeBusy(false);
    }
  }, [kidsMode, kidsModeReady, kidsModeBusy]);

  const retryCatalogues = useCallback(() => {
    setKidsModeReady(false);
    setKidsModeRetry((retry) => retry + 1);
    setCatalogRetry((retry) => retry + 1);
  }, []);

  useEffect(() => {
    try { localStorage.setItem("situla:saved:v1", JSON.stringify(savedItems)); } catch {}
  }, [savedItems]);

  useEffect(() => {
    const syncSaved = () => setSavedItems(loadSaved());
    const syncHistory = () => setHistoryItems(loadHistory());
    window.addEventListener("situla:saved-change", syncSaved);
    window.addEventListener("situla:history-change", syncHistory);
    return () => {
      window.removeEventListener("situla:saved-change", syncSaved);
      window.removeEventListener("situla:history-change", syncHistory);
    };
  }, []);

  const saved = useMemo(() => {
    const set = new Set();
    savedItems.forEach((item) => {
      const kind = item.mediaType || item._kind || "movie";
      set.add(getSavedKey(item, kind));
    });
    return set;
  }, [savedItems]);

  const toggleSaved = useCallback((item, kind) => {
    const key = getSavedKey(item, kind);
    setSavedItems((current) => {
      const exists = current.some((entry) => getSavedKey(entry, entry.mediaType || entry._kind || kind) === key);
      if (exists) return current.filter((entry) => getSavedKey(entry, entry.mediaType || entry._kind || kind) !== key);
      return [{ ...item, mediaType: kind, _kind: kind }, ...current];
    });
  }, []);

  const prepareShareItem = useCallback((item) => {
    const poster = mediaPoster(item);
    if (poster) void prepareSharePosterBlob(poster).catch(() => {});
  }, []);

  const shareItem = useCallback((item, kind) => {
    const route = mediaRoute(item, kind);
    if (!route || typeof window === "undefined") return;
    const id = kind === "movie" ? item.imdbId
      : ["tv", "cartoon_movie", "cartoon_tv"].includes(kind) ? item.tmdbId
        : item.malId;
    const title = mediaTitle(item, kind);
    const url = new URL(route, window.location.origin).toString();
    const poster = mediaPoster(item);
    const shareText = [
      title,
      kind.replaceAll("_", " ").toUpperCase() + " · ID: " + String(id || ""),
      poster ? "Poster: " + poster : ""
    ].filter(Boolean).join("\\n");
    const blob = sharePosterBlobs.get(String(poster || ""));
    let data = { title, text: shareText, url };

    if (blob && typeof File === "function" && typeof navigator.canShare === "function") {
      const file = createSharePosterFile(title, blob);
      const fileData = { files: [file], title, text: shareText, url };
      if (navigator.canShare(fileData)) data = fileData;
    }

    if (typeof navigator.share === "function") {
      // Invoke the native share sheet in this click turn, before any awaits.
      try {
        const sharing = navigator.share(data);
        void Promise.resolve(sharing).catch((error) => {
          if (error?.name !== "AbortError" && navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(url + "\\n" + shareText).catch(() => {});
          }
        });
        return;
      } catch {}
    }
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url + "\\n" + shareText).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!["home", "movies", "tv", "anime", "cartoons"].includes(view)) {
      setLoading(false);
      return undefined;
    }
    if (!kidsModeReady) return undefined;
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 12_000);

    async function load() {
      let waitingForKidsMode = false;
      const refreshSeed = createCatalogSeed();
      catalogSeedRef.current = refreshSeed;
      feedAutoLoadArmedRef.current = true;
      setLoading(true);
      setError("");
      setCatalogRefreshError("");
      partialCatalogSourcesRef.current.clear();
      setMovies([]);
      setTv([]);
      setAnime([]);
      setCartoons([]);
      setCatalogFeed([]);
      setCatalogHasMore(false);
      setNextCatalogPage(2);
      loadingMoreRef.current = false;
      setCatalogLoadingMore(false);
      try {
        const batch = await fetchNewCatalogBatch({
          view,
          kidsMode,
          page: 1,
          refreshSeed,
          signal: controller.signal,
          onSourceResult: (result) => {
            if (controller.signal.aborted || result.blockedByBrowser || result.blockedByKidsMode) return;
            partialCatalogSourcesRef.current.set(result.sourceIndex, { items: result.items, hasMore: result.hasMore });
            const partialEntries = [...partialCatalogSourcesRef.current.entries()].sort(([left], [right]) => left - right);
            const partialItems = mergeCatalogItems([], partialEntries.flatMap(([, entry]) => entry.items));
            if (!partialItems.length) return;
            setCatalogFeed(partialItems);
            setMovies(partialItems.filter((item) => ["movie", "cartoon_movie"].includes(item._kind)));
            setTv(partialItems.filter((item) => ["tv", "cartoon_tv"].includes(item._kind)));
            setAnime(partialItems.filter((item) => item._kind === "anime"));
            setCartoons(partialItems.filter((item) => item._kind.startsWith("cartoon_")));
            setCatalogHasMore(partialEntries.some(([, entry]) => entry.hasMore));
            setLoading(false);
          }
        });
        if (controller.signal.aborted) return;
        if (batch.blockedByBrowser) {
          navigateToBrowserVerification();
          return;
        }
        if (batch.blockedByKidsMode && !kidsMode) {
          waitingForKidsMode = true;
          setKidsMode(true);
          return;
        }
        setCatalogFeed((current) => mergeCatalogItems(current, batch.items));
        setMovies((current) => mergeCatalogItems(current, batch.items.filter((item) => ["movie", "cartoon_movie"].includes(item._kind))));
        setTv((current) => mergeCatalogItems(current, batch.items.filter((item) => ["tv", "cartoon_tv"].includes(item._kind))));
        setAnime((current) => mergeCatalogItems(current, batch.items.filter((item) => item._kind === "anime")));
        setCartoons((current) => mergeCatalogItems(current, batch.items.filter((item) => item._kind.startsWith("cartoon_"))));
        setCatalogHasMore((current) => current || Boolean(batch.hasMore));
        if (batch.errors.length) {
          if (batch.items.length) {
            setCatalogRefreshError("Some catalogues are unavailable; showing the titles that loaded. " + batch.errors.join(" · "));
          } else {
            setError("The catalogue is temporarily unavailable. " + batch.errors.join(" · "));
          }
        }
      } catch (loadError) {
        if (!controller.signal.aborted || timedOut) {
          const partialEntries = [...partialCatalogSourcesRef.current.entries()].sort(([left], [right]) => left - right);
          const partialItems = mergeCatalogItems([], partialEntries.flatMap(([, entry]) => entry.items));
          if (partialItems.length) {
            setCatalogFeed(partialItems);
            setCatalogHasMore(partialEntries.some(([, entry]) => entry.hasMore));
            setCatalogRefreshError(timedOut
              ? "Some catalogues are taking longer; the loaded titles are ready."
              : "Some catalogues could not be reached; the loaded titles are ready.");
          } else {
            setCatalogHasMore(false);
            setError(timedOut
              ? "The catalogue request timed out. Retry to load titles."
              : "The catalogue could not be reached. Check your connection and try again.");
          }
        }
      } finally {
        window.clearTimeout(timeout);
        if (!controller.signal.aborted || timedOut) {
          if (!waitingForKidsMode) setLoading(false);
        }
      }
    }
    void load();
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
      catalogControllerRef.current?.abort();
      catalogRefreshControllerRef.current?.abort();
      catalogRefreshInFlightRef.current = false;
      loadingMoreRef.current = false;
    };
  }, [catalogRetry, kidsMode, kidsModeReady, view]);

  const refreshCatalog = useCallback(async () => {
    if (!["home", "movies", "tv", "anime", "cartoons"].includes(view) ||
        !kidsModeReady || loading || loadingMoreRef.current || catalogRefreshInFlightRef.current) {
      return;
    }

    catalogRefreshInFlightRef.current = true;
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 12_000);
    catalogRefreshControllerRef.current = controller;
    const refreshSeed = createCatalogSeed();
    catalogSeedRef.current = refreshSeed;
    feedAutoLoadArmedRef.current = true;
    try {
      const batch = await fetchNewCatalogBatch({
        view,
        kidsMode,
        page: 1,
        refreshSeed,
        signal: controller.signal,
        onSourceResult: (result) => {
          if (controller.signal.aborted || result.blockedByBrowser || result.blockedByKidsMode || !result.items.length) return;
          setCatalogFeed((current) => mergeFreshCatalogItems(current, result.items));
          setMovies((current) => mergeFreshCatalogItems(
            current,
            result.items.filter((item) => ["movie", "cartoon_movie"].includes(item._kind))
          ));
          setTv((current) => mergeFreshCatalogItems(
            current,
            result.items.filter((item) => ["tv", "cartoon_tv"].includes(item._kind))
          ));
          setAnime((current) => mergeFreshCatalogItems(
            current,
            result.items.filter((item) => item._kind === "anime")
          ));
          setCartoons((current) => mergeFreshCatalogItems(
            current,
            result.items.filter((item) => item._kind.startsWith("cartoon_"))
          ));
        }
      });
      if (controller.signal.aborted) return;
      if (batch.blockedByBrowser) {
        navigateToBrowserVerification();
        return;
      }
      if (batch.blockedByKidsMode && !kidsMode) {
        setKidsMode(true);
        return;
      }

      setCatalogFeed((current) => mergeFreshCatalogItems(current, batch.items));
      setMovies((current) => mergeFreshCatalogItems(
        current,
        batch.items.filter((item) => ["movie", "cartoon_movie"].includes(item._kind))
      ));
      setTv((current) => mergeFreshCatalogItems(
        current,
        batch.items.filter((item) => ["tv", "cartoon_tv"].includes(item._kind))
      ));
      setAnime((current) => mergeFreshCatalogItems(
        current,
        batch.items.filter((item) => item._kind === "anime")
      ));
      setCartoons((current) => mergeFreshCatalogItems(
        current,
        batch.items.filter((item) => item._kind.startsWith("cartoon_"))
      ));
      setNextCatalogPage(2);
      setCatalogHasMore(Boolean(batch.hasMore && !batch.errors.length));
      setCatalogRefreshError(batch.errors.length
        ? "New titles could not be checked in every catalogue. " + batch.errors.join(" · ")
        : "");
    } catch (refreshError) {
      if (!controller.signal.aborted || timedOut) {
        setCatalogHasMore(false);
        setCatalogRefreshError(timedOut
          ? "Checking for new titles timed out. Your current catalogue is still available."
          : "New titles could not be checked. " +
            (refreshError?.message || "Please check your connection and try again."));
      }
    } finally {
      window.clearTimeout(timeout);
      if (catalogRefreshControllerRef.current === controller) {
        catalogRefreshControllerRef.current = null;
        catalogRefreshInFlightRef.current = false;
      }
    }
  }, [kidsMode, kidsModeReady, loading, view]);

  useEffect(() => {
    if (!["home", "movies", "tv", "anime", "cartoons"].includes(view)) return undefined;
    const checkForFreshCatalog = () => {
      if (document.visibilityState === "visible") void refreshCatalog();
    };
    window.addEventListener("focus", checkForFreshCatalog);
    window.addEventListener("pageshow", checkForFreshCatalog);
    document.addEventListener("visibilitychange", checkForFreshCatalog);
    return () => {
      window.removeEventListener("focus", checkForFreshCatalog);
      window.removeEventListener("pageshow", checkForFreshCatalog);
      document.removeEventListener("visibilitychange", checkForFreshCatalog);
      catalogRefreshControllerRef.current?.abort();
    };
  }, [refreshCatalog, view]);

  const loadMoreCatalog = useCallback(async () => {
    if (!catalogHasMore || error || loading || !kidsModeReady || loadingMoreRef.current) return;
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 12_000);
    catalogControllerRef.current = controller;
    loadingMoreRef.current = true;
    feedAutoLoadArmedRef.current = false;
    setCatalogLoadingMore(true);
    try {
      const batch = await fetchNewCatalogBatch({
        view,
        kidsMode,
        page: nextCatalogPage,
        refreshSeed: catalogSeedRef.current,
        signal: controller.signal,
        onSourceResult: (result) => {
          if (controller.signal.aborted || result.blockedByBrowser || result.blockedByKidsMode || !result.items.length) return;
          setCatalogFeed((current) => mergeCatalogItems(current, result.items));
          setMovies((current) => mergeCatalogItems(current, result.items.filter((item) => ["movie", "cartoon_movie"].includes(item._kind))));
          setTv((current) => mergeCatalogItems(current, result.items.filter((item) => ["tv", "cartoon_tv"].includes(item._kind))));
          setAnime((current) => mergeCatalogItems(current, result.items.filter((item) => item._kind === "anime")));
          setCartoons((current) => mergeCatalogItems(current, result.items.filter((item) => item._kind.startsWith("cartoon_"))));
        }
      });
      if (controller.signal.aborted) return;
      if (batch.blockedByBrowser) {
        navigateToBrowserVerification();
        return;
      }
      if (batch.blockedByKidsMode && !kidsMode) {
        setKidsMode(true);
        return;
      }

      const knownKeys = new Set(catalogFeed.map((item) =>
        getSavedKey(item, item._kind || item.mediaType || "movie")
      ).filter((key) => key && !key.endsWith(":")));
      const hasNewItems = batch.items.some((item) => {
        const key = getSavedKey(item, item._kind || item.mediaType || "movie");
        return key && !key.endsWith(":") && !knownKeys.has(key);
      });

      setCatalogFeed((current) => mergeCatalogItems(current, batch.items));
      setMovies((current) => mergeCatalogItems(current, batch.items.filter((item) => ["movie", "cartoon_movie"].includes(item._kind))));
      setTv((current) => mergeCatalogItems(current, batch.items.filter((item) => ["tv", "cartoon_tv"].includes(item._kind))));
      setAnime((current) => mergeCatalogItems(current, batch.items.filter((item) => item._kind === "anime")));
      setCartoons((current) => mergeCatalogItems(current, batch.items.filter((item) => item._kind.startsWith("cartoon_"))));

      if (hasNewItems) setNextCatalogPage((page) => page + 1);
      setCatalogHasMore(Boolean(batch.hasMore && hasNewItems && nextCatalogPage < MAX_CATALOG_PAGES));
      if (batch.errors.length) {
        if (batch.items.length) {
          setCatalogRefreshError("Some catalogues could not load this page; available titles were kept. " + batch.errors.join(" · "));
        } else {
          setError("More titles could not be checked in any catalogue. " + batch.errors.join(" · "));
        }
      }
    } catch {
      if (!controller.signal.aborted || timedOut) {
        setCatalogHasMore(false);
        setError(timedOut
          ? "Loading more titles timed out. Your current titles are still available."
          : "More titles could not be loaded. Check your connection and try again.");
      }
    } finally {
      window.clearTimeout(timeout);
      if (catalogControllerRef.current === controller) catalogControllerRef.current = null;
      loadingMoreRef.current = false;
      if (!controller.signal.aborted || timedOut) setCatalogLoadingMore(false);
    }
  }, [catalogFeed, catalogHasMore, error, kidsMode, kidsModeReady, loading, nextCatalogPage, view]);

  useEffect(() => {
    if (!catalogHasMore || error || loading || !["home", "movies", "tv", "anime", "cartoons"].includes(view)) return undefined;
    const sentinel = feedSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) {
          feedAutoLoadArmedRef.current = true;
          continue;
        }
        if (feedAutoLoadArmedRef.current) {
          feedAutoLoadArmedRef.current = false;
          void loadMoreCatalog();
          break;
        }
      }
    }, { rootMargin: "100px 0px" });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [catalogHasMore, error, loadMoreCatalog, loading, view]);

  useEffect(() => {
    if (!searchOpen || !search.trim()) {
      setSearchItems([]);
      setSearchLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    let timedOut = false;
    const debounce = window.setTimeout(() => {
      setSearchLoading(true);
      const timeout = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 10_000);
      async function runSearch() {
        try {
          const endpoint = kidsMode
            ? "/api/cartoons/search?q=" + encodeURIComponent(search.trim()) + "&limit=5"
            : "/api/search?q=" + encodeURIComponent(search.trim()) + "&limit=16";
          const response = await fetch(endpoint, {
            signal: controller.signal,
            cache: "no-store",
            credentials: "same-origin"
          });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(payload.error || "Search is temporarily unavailable.");
          setSearchItems(Array.from(payload.items || []));
        } catch {
          if (!controller.signal.aborted || timedOut) setSearchItems([]);
        } finally {
          window.clearTimeout(timeout);
          if (!controller.signal.aborted || timedOut) setSearchLoading(false);
        }
      }
      void runSearch();
    }, 180);
    return () => {
      window.clearTimeout(debounce);
      controller.abort();
    };
  }, [search, searchOpen, kidsMode]);

  useEffect(() => {
    function onKeyDown(event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
      if (event.key === "Escape") {
        setSearchOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const mixed = useMemo(() => {
    const candidates = kidsMode
      ? cartoons
      : [...movies.slice(0, 8), ...tv.slice(0, 6), ...anime.slice(0, 6), ...cartoons.slice(0, 8)];
    const items = mergeCatalogItems([], candidates);
    return items.sort((a, b) => (Number(b.popularity || b.rank || 0) - Number(a.popularity || a.rank || 0)));
  }, [movies, tv, anime, cartoons, kidsMode]);

  const heroes = useMemo(() => mixed.slice(0, 8), [mixed]);
  const hero = heroes[heroIndex % Math.max(1, heroes.length)];
  const heroKind = hero?._kind || "movie";
  const heroRoute = hero ? mediaRoute(hero, heroKind) : null;

  useEffect(() => {
    setHeroIndex(0);
  }, [kidsMode, view]);

  useEffect(() => {
    if (view !== "home" || loading || heroes.length < 2 || searchOpen) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setHeroIndex((index) => (index + 1) % heroes.length);
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [heroes.length, loading, searchOpen, view]);

  const visibleCatalogFeed = kidsMode
    ? catalogFeed.filter((item) => isCartoonKind(item._kind || item.mediaType))
    : catalogFeed;
  const catalogPageItems = view === "saved"
    ? savedItems
        .filter((item) => !kidsMode || isCartoonKind(item._kind || item.mediaType))
        .map((item) => ({ ...item, _kind: item._kind || item.mediaType || "movie" }))
    : view === "movies"
      ? catalogFeed.filter((item) => ["movie", "cartoon_movie"].includes(item._kind))
      : view === "tv"
        ? catalogFeed.filter((item) => ["tv", "cartoon_tv"].includes(item._kind))
        : view === "anime"
          ? catalogFeed.filter((item) => item._kind === "anime" || (kidsMode && item._kind.startsWith("cartoon_")))
          : view === "cartoons"
            ? catalogFeed.filter((item) => item._kind.startsWith("cartoon_"))
            : catalogFeed;
  const continueItems = useMemo(() => (kidsMode
    ? historyItems.filter((item) => isCartoonKind(item.mediaType || item._kind))
    : historyItems).slice(0, 10).map((item) => {
    const mediaType = String(item.mediaType || "").toLowerCase();
    const kind = mediaType === "cartoon_tv"
      ? "cartoon_tv"
      : mediaType === "cartoon_movie"
        ? "cartoon_movie"
        : mediaType === "tv"
          ? "tv"
          : mediaType === "anime"
            ? "anime"
            : "movie";
    return { ...item, _kind: kind };
  }), [historyItems, kidsMode]);
  const pageTitle = kidsMode && view !== "saved"
    ? "Kids & Family"
    : view === "movies" ? "Movies" : view === "tv" ? "TV Shows" : view === "anime" ? "Anime" : view === "cartoons" ? "Cartoons" : view === "saved" ? "My List" : view === "search" ? "Search" : "Discover";
  const catalogueNotice = [kidsModeError, error, catalogRefreshError].filter(Boolean).join(" · ");

  async function submitLogin(event) {
    event.preventDefault();
    if (loginBusy) return;
    const email = loginEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setLoginError("Enter a valid email address.");
      return;
    }
    if (new TextEncoder().encode(loginPassword).length < 10) {
      setLoginError("Use a password with at least 10 characters.");
      return;
    }
    setLoginBusy(true);
    setLoginError("");
    try {
      const response = await fetch("/api/auth/email", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: loginPassword })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Sign-in failed. Try again.");
      window.dispatchEvent(new Event("situla:auth-change"));
      router.replace("/new/profile");
    } catch (error) {
      setLoginError(error.message || "Sign-in is temporarily unavailable.");
    } finally {
      setLoginBusy(false);
    }
  }

  async function logout() {
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: "{}"
      });
      if (!response.ok) throw new Error("Could not sign out. Please try again.");
      setAccountUser(null);
      window.dispatchEvent(new Event("situla:auth-change"));
      router.replace("/new");
    } catch (error) {
      setAccountError(error.message || "Could not sign out.");
    }
  }

  return (
    <main className="new-app-shell">
      <header className="new-header">
        <div className="new-header-inner">
          <Link href="/new" className="new-brand" aria-label="Situla home">
            <img className="new-brand-mark" src="/icon.svg" width="28" height="28" alt="" aria-hidden="true" />
            <span className="new-brand-wordmark">SITULA</span>
          </Link>
          <nav className="new-desktop-nav" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => (
              <Link key={item.id} href={item.href} className={((view === "home" && item.id === "home") || view === item.id) ? "is-active" : ""}>
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="new-header-actions">
            <button type="button" className="new-search-trigger" onClick={() => setSearchOpen(true)} aria-label="Search Situla" title="Search">
              <Search size={20} />
            </button>
            <button
              type="button"
              className={"new-kids-toggle" + (kidsMode ? " is-active" : "")}
              onClick={toggleKidsMode}
              disabled={!kidsModeReady || kidsModeBusy}
              aria-pressed={kidsMode}
              aria-label={kidsMode ? "Turn Kids Mode off" : "Turn Kids Mode on"}
              title={kidsMode ? "Kids Mode on" : "Kids Mode off"}
              aria-busy={kidsModeBusy}
            >
              {kidsMode
                ? <ToggleRight size={24} strokeWidth={2.2} aria-hidden="true" />
                : <ToggleLeft size={24} strokeWidth={2.2} aria-hidden="true" />}
            </button>
            <Link href={accountUser ? "/new/profile" : "/new/login"} className="new-account-link" aria-label={accountUser ? "Open your account" : "Sign in"} title={accountUser ? "Account" : "Sign in"}>
              <UserRound size={20} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      {searchOpen && (
        <div className="new-search-overlay" role="dialog" aria-modal="true" aria-label="Search Situla" onMouseDown={(event) => event.target === event.currentTarget && setSearchOpen(false)}>
          <div className="new-search-panel">
            <header>
              <div><h2>Search</h2></div>
              <button type="button" onClick={() => setSearchOpen(false)} aria-label="Close search"><X size={20} /></button>
            </header>
            <label className="new-search-input">
              <Search size={19} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search movies, TV shows, anime and cartoons"
                autoFocus
                autoComplete="off"
                enterKeyHint="search"
                spellCheck={false}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search movies, shows, anime..."
              />
            </label>
            <div className="new-search-results" aria-live="polite">
              {searchLoading ? <div className="new-search-state">Searching…</div> : searchItems.length ? (
                searchItems.map((item, index) => {
                  const kind = item.mediaType === "cartoon_movie"
                    ? "cartoon_movie"
                    : item.mediaType === "cartoon_tv"
                      ? "cartoon_tv"
                      : item.mediaType === "tv" || (!item.imdbId && !item.malId && item.tmdbId)
                        ? "tv"
                        : item.mediaType === "anime" || item.malId
                          ? "anime"
                          : "movie";
                  const route = mediaRoute(item, kind);
                  return route ? (
                    <Link key={kind + ":" + index} href={route} onClick={() => setSearchOpen(false)}>
                      {mediaPoster(item) ? <SafeImage item={item} size="w92" /> : <span><Film size={16} /></span>}
                      <strong>{mediaTitle(item, kind)}</strong><small>{kind === "movie" ? "Movie" : kind === "cartoon_movie" ? "Cartoon Movie" : kind === "cartoon_tv" ? "Cartoon Series" : kind === "tv" ? "TV Series" : "Anime"}</small>
                    </Link>
                  ) : null;
                })
              ) : search.trim() ? <div className="new-search-state">No results for "{search}"</div> : <div className="new-search-state">Start typing to search the catalogue.</div>}
            </div>
          </div>
        </div>
      )}

      {view === "home" && (
        <>
          {hero ? (
            <section className="new-hero" aria-label={mediaTitle(hero, heroKind)}>
              {mediaBackdrop(hero) && (
                <SafeImage item={hero} size="w1280" className="new-hero-image" eager preferred="backdrop" />
              )}
              <div className="new-hero-vignette" />
              <div className="new-hero-copy">
                <span className="new-hero-eyebrow"><i /> SITULA PREMIERE</span>
                <h1>{mediaTitle(hero, heroKind)}</h1>
                <div className="new-hero-meta">{mediaMeta(hero, heroKind).slice(0, 5).map((meta) => <span key={meta}>{meta}</span>)}</div>
                <p>{hero.overview || hero.synopsis || "Discover a world of stories, hand-picked for your next watch."}</p>
                <div className="new-hero-actions">
                  <Link className="new-primary-action" href={playerRoute(hero, heroKind) || heroRoute || "/new"}><Play size={18} fill="currentColor" />Play</Link>
                  {heroRoute && <Link className="new-secondary-action" href={heroRoute}><Info size={18} />More Info</Link>}
                </div>
              </div>
              {heroes.length > 1 && (
                <>
                  <button type="button" className="new-hero-arrow left" onClick={() => setHeroIndex((index) => (index - 1 + heroes.length) % heroes.length)} aria-label="Previous featured title"><ChevronLeft size={24} /></button>
                  <button type="button" className="new-hero-arrow right" onClick={() => setHeroIndex((index) => (index + 1) % heroes.length)} aria-label="Next featured title"><ChevronRight size={24} /></button>
                </>
              )}
            </section>
          ) : loading ? (
            <section className="new-hero new-hero-loading" aria-label="Loading featured title">
              <div className="new-hero-copy"><span className="new-skeleton-line short" /><span className="new-skeleton-title" /><span className="new-skeleton-line" /></div>
            </section>
          ) : (
            <section className="new-hero new-hero-empty" aria-label="Discover Situla">
              <div className="new-hero-copy">
                <span className="new-hero-eyebrow"><i /> YOUR NEXT STORY STARTS HERE</span>
                <h1>Find your next favorite.</h1>
                <p>{catalogueNotice ? "We couldn't reach every catalogue just now. Retry below or explore titles that are available." : "Browse movies, TV, anime and family-approved cartoons in one place."}</p>
                <div className="new-hero-actions">
                  <Link className="new-primary-action" href="/new/movies"><Film size={18} />Explore movies</Link>
                  <Link className="new-secondary-action" href="/new/cartoons"><Sparkles size={18} />Cartoons</Link>
                </div>
              </div>
            </section>
          )}

          <div className="new-content">
            <CatalogNotice message={catalogueNotice} onRetry={retryCatalogues} />
            {continueItems.length > 0 && (
              <Shelf title="Continue watching" eyebrow="YOUR HISTORY" items={continueItems} kind="movie" saved={saved} onToggleSaved={toggleSaved}
                onShare={shareItem}
              onPrepareShare={prepareShareItem}
              variant="continue" />
            )}
            {loading ? <CatalogSkeletonGrid /> : visibleCatalogFeed.length ? (
              <Shelf
                title={kidsMode ? "Family picks" : "Discover all"}
                eyebrow={kidsMode ? "APPROVED FOR KIDS" : "MOVIES · SERIES · ANIME · CARTOONS"}
                items={visibleCatalogFeed}
                kind="movie"
                saved={saved}
                onToggleSaved={toggleSaved}
                onShare={shareItem}
                onPrepareShare={prepareShareItem}
                variant="grid"
              />
            ) : !error ? (
              <div className="new-empty"><Film size={30} /><h2>No titles available yet</h2><p>There are no titles to show in this catalogue right now.</p></div>
            ) : null}
            <div className="new-feed-footer" ref={feedSentinelRef}>
              {catalogLoadingMore ? <span><LoaderCircle size={18} />Loading more titles…</span> : error ? <button type="button" onClick={retryCatalogues}><RefreshCw size={15} />Retry titles</button> : catalogHasMore ? <button type="button" onClick={loadMoreCatalog}>Load more</button> : visibleCatalogFeed.length > 0 && <span>You're all caught up.</span>}
            </div>
          </div>
        </>
      )}

      {view === "login" && (
        <section className="new-account-page">
          <div className="new-account-card">
            <span className="new-account-kicker">WELCOME TO SITULA</span>
            <h1>Sign in</h1>
            <p>Continue your watch history and keep your favourites together.</p>
            <form onSubmit={submitLogin} className="new-login-form">
              <label>
                <span>Email address</span>
                <span className="new-login-input"><Mail size={17} aria-hidden="true" /><input type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} placeholder="you@example.com" required /></span>
              </label>
              <label>
                <span>Password</span>
                <span className="new-login-input">
                  <LockKeyhole size={18} aria-hidden="true" />
                  <input type={loginPasswordVisible ? "text" : "password"} autoComplete="current-password" minLength={10} maxLength={128} value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} required />
                  <button type="button" className="new-password-toggle" onClick={() => setLoginPasswordVisible((visible) => !visible)} aria-label={loginPasswordVisible ? "Hide password" : "Show password"} aria-pressed={loginPasswordVisible}>
                    {loginPasswordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </span>
              </label>
              {loginError && <p className="new-form-error" role="alert">{loginError}</p>}
              <button className="new-primary-action" type="submit" disabled={loginBusy}>{loginBusy ? "Signing in…" : "Continue with email"}</button>
            </form>
            <div className="new-account-divider">OR</div>
            <a className="new-google-action" href="/api/auth/google">Continue with Google</a>
            
            <p className="new-account-note">New to Situla? Email sign-in will create your account when needed.</p>
          </div>
        </section>
      )}

      {view === "profile" && (
        <section className="new-account-page">
          <div className="new-profile-card">
            <span className="new-account-kicker">YOUR SITULA ACCOUNT</span>
            <h1>{accountUser?.name || accountUser?.displayName || (accountReady ? "Your profile" : "Loading account…")}</h1>
            {accountUser ? (
              <>
                <p>{accountUser.email || "Signed in to Situla"}</p>
                <div className="new-profile-stats">
                  <div><small>Playback access</small><strong>Unlimited</strong></div>
                  <div><small>Watch history</small><strong>{historyItems.length} titles</strong></div>
                  <div><small>My List</small><strong>{savedItems.length} titles</strong></div>
                </div>
                {accountError && <p className="new-form-error" role="alert">{accountError}</p>}
                <div className="new-profile-actions">
                  <Link href="/new/settings" className="new-secondary-action"><Settings size={17} />Settings</Link>
                  
                  <button type="button" className="new-secondary-action" onClick={logout}><LogOut size={17} />Sign out</button>
                </div>
              </>
            ) : (
              <>
                <p>{accountReady ? "Sign in to sync your account and manage your membership." : "Checking your session…"}</p>
                {accountReady && <Link href="/new/login" className="new-primary-action"><LogIn size={17} />Sign in</Link>}
              </>
            )}
          </div>
        </section>
      )}

      {view === "settings" && (
        <section className="new-catalog-page new-settings-page">
          <header className="new-catalog-heading"><span>YOUR SITULA EXPERIENCE</span><h1>Settings</h1></header>
          <div className="new-settings-card">
            <div className="new-settings-row">
              <span><strong>Kids Mode</strong><small>Show approved cartoons and family-safe titles.</small></span>
              <button type="button" className={"new-setting-switch" + (kidsMode ? " is-active" : "")} onClick={toggleKidsMode} disabled={!kidsModeReady || kidsModeBusy} role="switch" aria-checked={kidsMode} aria-label="Kids Mode">
                <i />
              </button>
            </div>
            <div className="new-settings-row">
              <span><strong>Watch history</strong><small>{historyItems.length} titles saved on this device.</small></span>
              <button type="button" className="new-settings-action" onClick={() => {
                try { localStorage.removeItem("situla:watch-history:v1"); } catch {}
                setHistoryItems([]);
              }}>Clear history</button>
            </div>
            <div className="new-settings-row">
              <span><strong>Account</strong><small>{accountUser?.email || "Guest session"}</small></span>
              <Link className="new-settings-action" href={accountUser ? "/new/profile" : "/new/login"}>{accountUser ? "View account" : "Sign in"}</Link>
            </div>
          </div>
        </section>
      )}

      {view === "detail" && children}

      {!["home", "login", "profile", "settings", "detail"].includes(view) && (
        <div className="new-catalog-page">
          {view !== "saved" && <CatalogNotice message={catalogueNotice} onRetry={retryCatalogues} />}
          {loading ? <CatalogSkeletonGrid /> : catalogPageItems.length > 0 ? (
            <Shelf
              title={view === "saved" ? "Your saved titles" : pageTitle}
              items={catalogPageItems}
              kind="movie"
              saved={saved}
              onToggleSaved={toggleSaved}
                onShare={shareItem}
                onPrepareShare={prepareShareItem}
              variant="grid"
            />
          ) : view === "saved" ? (
            <div className="new-empty"><Bookmark size={30} /><h2>Your list is empty</h2><p>Save titles from anywhere in Situla to find them here.</p><Link href="/new" className="new-primary-action">Explore</Link></div>
          ) : !error ? (
            <div className="new-empty"><Film size={30} /><h2>No titles found</h2><p>Try another catalogue or come back later.</p><Link href="/new" className="new-primary-action">Explore</Link></div>
          ) : null}
          {view !== "saved" && (
            <div className="new-feed-footer" ref={feedSentinelRef}>
              {catalogLoadingMore ? <span><LoaderCircle size={18} />Loading more titles…</span> : error ? <button type="button" onClick={retryCatalogues}><RefreshCw size={15} />Retry titles</button> : catalogHasMore ? <button type="button" onClick={loadMoreCatalog}>Load more</button> : catalogPageItems.length > 0 && <span>You're all caught up.</span>}
            </div>
          )}
        </div>
      )}

      <nav className="new-bottom-dock" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => (
          <Link
            key={item.id}
            href={item.href}
            className={((view === "home" && item.id === "home") || view === item.id) ? "is-active" : ""}
            aria-current={((view === "home" && item.id === "home") || view === item.id) ? "page" : undefined}
          >
            <item.icon size={19} /><span>{item.label === "TV Shows" ? "TV" : item.label === "My List" ? "Saved" : item.label}</span>
          </Link>
        ))}
        <Link href={accountUser ? "/new/profile" : "/new/login"} className={view === "profile" ? "is-active" : ""} aria-label={accountUser ? "Profile" : "Sign in"}>
          <UserRound size={20} /><span>Profile</span>
        </Link>
      </nav>
    </main>
  );
}
