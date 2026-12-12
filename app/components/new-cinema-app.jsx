"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Film,
  Home,
  Info,
  LogIn,
  LogOut,
  LockKeyhole,
  Mail,
  Menu,
  Play,
  Search,
  Settings,
  Sparkles,
  Tv,
  UserRound,
  X
} from "lucide-react";
import { optimizeTmdbImageUrl } from "../../src/media-image";

const NAV_ITEMS = [
  { id: "home", label: "Home", icon: Home, href: "/new" },
  { id: "movies", label: "Movies", icon: Film, href: "/new/movies" },
  { id: "tv", label: "TV Shows", icon: Tv, href: "/new/tv" },
  { id: "anime", label: "Anime", icon: Sparkles, href: "/new/anime" },
  { id: "saved", label: "My List", icon: Bookmark, href: "/new/saved" }
];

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

function Shelf({ title, eyebrow, items, kind, onOpen, saved, onToggleSaved, variant = "poster" }) {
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
        <div className="new-shelf-arrows">
          <button type="button" onClick={() => scroll(-1)} aria-label={"Scroll " + title + " left"}><ChevronLeft size={18} /></button>
          <button type="button" onClick={() => scroll(1)} aria-label={"Scroll " + title + " right"}><ChevronRight size={18} /></button>
        </div>
      </header>
      <div className="new-shelf-track" ref={trackRef}>
        {items.map((item, index) => {
          const itemKind = item._kind || item.mediaType || kind;
          const key = getSavedKey(item, itemKind);
          const poster = mediaPoster(item);
          const route = variant === "continue" ? playerRoute(item, itemKind) : mediaRoute(item, itemKind);
          return (
            <article className={"new-media-card" + (variant === "ranked" ? " is-ranked" : "")} key={key + ":" + index}>
              {variant === "ranked" && <span className="new-media-rank" aria-hidden="true">{index + 1}</span>}
              {route ? (
                <Link className="new-media-open" href={route} onClick={() => onOpen?.(item, itemKind)}>
                  <span className="new-media-art">
                    {poster ? <SafeImage item={item} size="w342" /> : <span className="new-media-fallback"><Film size={22} /></span>}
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
                {saved.has(key) ? <Check size={15} /> : <Bookmark size={15} />}
              </button>
            </article>
          );
        })}
      </div>
    </section>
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

export default function NewCinemaApp({ view = "home", initialQuery = "", children }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [movies, setMovies] = useState([]);
  const [tv, setTv] = useState([]);
  const [anime, setAnime] = useState([]);
  const [heroIndex, setHeroIndex] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState(initialQuery);
  const [searchItems, setSearchItems] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [savedItems, setSavedItems] = useState(() => loadSaved());
  const [historyItems, setHistoryItems] = useState(() => loadHistory());
  const [menuOpen, setMenuOpen] = useState(false);
  const [kidsMode, setKidsMode] = useState(false);
  const [kidsModeReady, setKidsModeReady] = useState(false);
  const [kidsModeBusy, setKidsModeBusy] = useState(false);
  const [accountUser, setAccountUser] = useState(null);
  const [accountReady, setAccountReady] = useState(false);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [accountError, setAccountError] = useState("");

  useEffect(() => {
    let active = true;
    async function loadKidsMode() {
      try {
        const response = await fetch("/api/kids-mode", { cache: "no-store", credentials: "same-origin" });
        const payload = await response.json().catch(() => ({}));
        if (active && response.ok && typeof payload.enabled === "boolean") {
          setKidsMode(payload.enabled);
        }
      } finally {
        if (active) setKidsModeReady(true);
      }
    }
    loadKidsMode();
    return () => { active = false; };
  }, []);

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
    try {
      const response = await fetch("/api/kids-mode", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextMode })
      });
      const payload = await response.json().catch(() => ({}));
      if (response.ok && typeof payload.enabled === "boolean") setKidsMode(payload.enabled);
      else setKidsMode(!nextMode);
    } catch {
      setKidsMode(!nextMode);
    } finally {
      setKidsModeBusy(false);
    }
  }, [kidsMode, kidsModeReady, kidsModeBusy]);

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

  useEffect(() => {
    if (!["home", "movies", "tv", "anime"].includes(view)) {
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      setMovies([]);
      setTv([]);
      setAnime([]);
      try {
        const requests = kidsMode
          ? [
              fetch("/api/cartoons/movies?page=1&limit=24&sort=popular", { cache: "no-store", signal: controller.signal }),
              fetch("/api/cartoons/series?page=1&limit=24&sort=popular", { cache: "no-store", signal: controller.signal })
            ]
          : [
              fetch("/api/movies?page=1&limit=24&random=true", { cache: "no-store", signal: controller.signal }),
              fetch("/api/tv?page=1&limit=18&random=true", { cache: "no-store", signal: controller.signal }),
              fetch("/api/anime?page=1&limit=18&random=true", { cache: "no-store", signal: controller.signal })
            ];
        const responses = await Promise.allSettled(requests);
        let failed = 0;
        await Promise.all(responses.map(async (response, index) => {
          if (response.status !== "fulfilled" || !response.value.ok) { failed += 1; return; }
          const payload = await response.value.json().catch(() => ({}));
          const items = Array.isArray(payload.items) ? payload.items : [];
          if (kidsMode) {
            if (index === 0) setMovies(items.map((item) => ({ ...item, _kind: "cartoon_movie" })));
            if (index === 1) setTv(items.map((item) => ({ ...item, _kind: "cartoon_tv" })));
          } else {
            if (index === 0) setMovies(items.map((item) => ({ ...item, _kind: "movie" })));
            if (index === 1) setTv(items.map((item) => ({ ...item, _kind: "tv" })));
            if (index === 2) setAnime(items.map((item) => ({ ...item, _kind: "anime" })));
          }
        }));
        if (failed === requests.length) setError("The catalogue is temporarily unavailable.");
      } catch (loadError) {
        if (!controller.signal.aborted) setError("The catalogue is temporarily unavailable.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [kidsMode, kidsModeReady, view]);

  useEffect(() => {
    if (!searchOpen || !search.trim()) {
      setSearchItems([]);
      setSearchLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearchLoading(true);
      try {
        const endpoint = kidsMode
          ? "/api/cartoons/search?q=" + encodeURIComponent(search.trim()) + "&limit=16"
          : "/api/search?q=" + encodeURIComponent(search.trim()) + "&limit=16";
        const response = await fetch(endpoint, { signal: controller.signal, cache: "no-store" });
        const payload = await response.json().catch(() => ({}));
        if (response.ok) setSearchItems(Array.from(payload.items || []));
      } catch {
        if (!controller.signal.aborted) setSearchItems([]);
      } finally {
        if (!controller.signal.aborted) setSearchLoading(false);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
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
        setMenuOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const mixed = useMemo(() => {
    const items = [...movies.slice(0, 8), ...tv.slice(0, 6), ...anime.slice(0, 6)];
    return items.sort((a, b) => (Number(b.popularity || b.rank || 0) - Number(a.popularity || a.rank || 0)));
  }, [movies, tv, anime]);

  const heroes = useMemo(() => mixed.slice(0, 8), [mixed]);
  const hero = heroes[heroIndex % Math.max(1, heroes.length)];
  const heroKind = hero?._kind || "movie";
  const heroRoute = hero ? mediaRoute(hero, heroKind) : null;

  const activeMovieList = view === "saved"
    ? savedItems.filter((item) => ["movie", "cartoon_movie"].includes(item.mediaType || item._kind))
    : view === "movies" ? movies : [];
  const activeTvList = view === "saved"
    ? savedItems.filter((item) => ["tv", "cartoon_tv"].includes(item.mediaType || item._kind))
    : view === "tv" ? tv : [];
  const activeAnimeList = view === "saved"
    ? savedItems.filter((item) => (item.mediaType || item._kind) === "anime")
    : view === "anime" ? anime : [];
  const continueItems = useMemo(() => historyItems.slice(0, 10).map((item) => {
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
  }), [historyItems]);
  const savedMixed = savedItems;

  const pageTitle = view === "movies" ? "Movies" : view === "tv" ? "TV Shows" : view === "anime" ? "Anime" : view === "saved" ? "My List" : view === "search" ? "Search" : "Discover";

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
            <span className="new-brand-mark">S</span>
            <span>SITULA</span>
          </Link>
          <nav className="new-desktop-nav" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => (
              <Link key={item.id} href={item.href} className={((view === "home" && item.id === "home") || view === item.id) ? "is-active" : ""}>
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="new-header-actions">
            <button type="button" className="new-search-trigger" onClick={() => setSearchOpen(true)} aria-label="Search Situla">
              <Search size={18} /><span>Search</span><kbd>⌘ K</kbd>
            </button>
            <button
              type="button"
              className={"new-kids-toggle" + (kidsMode ? " is-active" : "")}
              onClick={toggleKidsMode}
              disabled={!kidsModeReady || kidsModeBusy}
              aria-pressed={kidsMode}
              aria-busy={kidsModeBusy}
            >
              Kids
            </button>
            <Link href={accountUser ? "/new/profile" : "/new/login"} className="new-account-link" aria-label={accountUser ? "Open your account" : "Sign in"}>
              {accountUser ? <><UserRound size={17} /><span>{accountUser.name || accountUser.displayName || accountUser.email || "Account"}</span></> : <><LogIn size={17} /><span>{accountReady ? "Sign in" : "Account"}</span></>}
            </Link>
            <button type="button" className="new-menu" onClick={() => setMenuOpen((open) => !open)} aria-label="Open menu"><Menu size={20} /></button>
          </div>
        </div>
      </header>

      {menuOpen && (
        <nav className="new-mobile-menu" aria-label="Mobile navigation">
          {NAV_ITEMS.map((item) => (
            <Link key={item.id} href={item.href} onClick={() => setMenuOpen(false)}><item.icon size={17} />{item.label}</Link>
          ))}
          <button type="button" className={"new-mobile-kids" + (kidsMode ? " is-active" : "")} onClick={toggleKidsMode} disabled={!kidsModeReady || kidsModeBusy} aria-pressed={kidsMode} aria-busy={kidsModeBusy}>
            <Sparkles size={17} />Kids Mode
          </button>
          <Link href="/new/profile" onClick={() => setMenuOpen(false)}><UserRound size={17} />Account</Link>
          <Link href="/new/settings" onClick={() => setMenuOpen(false)}><Settings size={17} />Settings</Link>
        </nav>
      )}

      {searchOpen && (
        <div className="new-search-overlay" role="dialog" aria-modal="true" aria-label="Search Situla" onMouseDown={(event) => event.target === event.currentTarget && setSearchOpen(false)}>
          <div className="new-search-panel">
            <header>
              <div><span>EXPLORE SITULA</span><h2>Search</h2></div>
              <button type="button" onClick={() => setSearchOpen(false)} aria-label="Close search"><X size={20} /></button>
            </header>
            <label className="new-search-input"><Search size={19} /><input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Movies, shows, anime..." /></label>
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
                      {hero ? <Link className="new-primary-action" href={playerRoute(hero, heroKind) || heroRoute}><Play size={18} fill="currentColor" />Play</Link> : <button className="new-primary-action" type="button"><Play size={18} fill="currentColor" />Play</button>}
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
          ) : (
            <section className="new-hero new-hero-loading" aria-label="Loading featured title">
              <div className="new-hero-copy"><span className="new-skeleton-line short" /><span className="new-skeleton-title" /><span className="new-skeleton-line" /></div>
            </section>
          )}

          <div className="new-content">
            {error && <div className="new-error" role="status">{error}</div>}
            {continueItems.length > 0 && (
              <Shelf title="Continue watching" eyebrow="YOUR HISTORY" items={continueItems} kind="movie" saved={saved} onToggleSaved={toggleSaved} variant="continue" />
            )}
            <Shelf title="Trending now" eyebrow="POPULAR THIS WEEK" items={mixed.slice(0, 12)} kind="movie" saved={saved} onToggleSaved={toggleSaved} variant="ranked" />
            <Shelf title="New releases" eyebrow="FRESHLY ADDED" items={[...movies, ...tv, ...anime].slice(0, 12)} kind="movie" saved={saved} onToggleSaved={toggleSaved} />
            <Shelf title="TV shows" eyebrow="SERIES TO BINGE" items={tv.slice(0, 12)} kind="tv" saved={saved} onToggleSaved={toggleSaved} />
            <Shelf title="Anime" eyebrow="NEW WORLDS" items={anime.slice(0, 12)} kind="anime" saved={saved} onToggleSaved={toggleSaved} />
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
                <span className="new-login-input"><Mail size={17} /><input type="email" autoComplete="email" value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} placeholder="you@example.com" required /></span>
              </label>
              <label>
                <span>Password</span>
                <span className="new-login-input"><LockKeyhole size={17} /><input type="password" autoComplete="current-password" minLength={10} maxLength={128} value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} required /></span>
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
                  <div><small>Membership</small><strong>{accountUser.planId === "premium" ? "Premium" : "Standard"}</strong></div>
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
          <header className="new-catalog-heading">
            <span>{view === "saved" ? "PERSONAL COLLECTION" : "EXPLORE SITULA"}</span>
            <h1>{pageTitle}</h1>
          </header>
          {loading ? (
            <div className="new-catalog-grid">{Array.from({ length: 12 }).map((_, index) => <div className="new-card-skeleton" key={index} />)}</div>
          ) : (
            <>
              {view === "saved" && !savedMixed.length && (
                <div className="new-empty"><Bookmark size={30} /><h2>Your list is empty</h2><p>Save titles from anywhere in Situla to find them here.</p><Link href="/new" className="new-primary-action">Explore</Link></div>
              )}
              {(view === "movies" || view === "saved") && activeMovieList.length > 0 && <Shelf title="Movies" items={activeMovieList} kind="movie" saved={saved} onToggleSaved={toggleSaved} />}
              {(view === "tv" || view === "saved") && activeTvList.length > 0 && <Shelf title="TV Shows" items={activeTvList} kind="tv" saved={saved} onToggleSaved={toggleSaved} />}
              {(view === "anime" || view === "saved") && activeAnimeList.length > 0 && <Shelf title="Anime" items={activeAnimeList} kind="anime" saved={saved} onToggleSaved={toggleSaved} />}
            </>
          )}
        </div>
      )}

      <nav className="new-bottom-dock" aria-label="Main navigation">
        {NAV_ITEMS.filter((item) => ["home", "movies", "tv", "saved"].includes(item.id)).map((item) => (
          <Link key={item.id} href={item.href} className={((view === "home" && item.id === "home") || view === item.id) ? "is-active" : ""}>
            <item.icon size={20} /><span>{item.label === "TV Shows" ? "TV" : item.label}</span>
          </Link>
        ))}
        <Link href={accountUser ? "/new/profile" : "/new/login"} className={view === "profile" ? "is-active" : ""} aria-label={accountUser ? "Profile" : "Sign in"}>
          <UserRound size={20} /><span>Profile</span>
        </Link>
      </nav>
    </main>
  );
}
