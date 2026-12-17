"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { mixHomeSpotlight, toHomeSpotlight } from "../../src/home-discovery.js";
import {
  ArrowLeft, ArrowRight, BadgeCheck, CalendarDays, Check, CheckCircle2,
  ChevronRight, CircleX, Clock3, CreditCard, Crown, Eye, EyeOff, Film, Fingerprint,
  Globe2, Info, LockKeyhole, LogIn, Mail, ShieldCheck,
  Sparkles, Tv, UserRound, X
} from "lucide-react";
import { AccountProfileSkeleton } from "./page-skeletons.jsx";

function AccountBrand() {
  return (
    <Link href="/new" className="account-brand" aria-label="Situla home">
      <span><strong>SITULA</strong><small>DISCOVER · WATCH · BELONG</small></span>
    </Link>
  );
}

function AccountPageTopbar({ profile = false }) {
  return (
    <header className="account-page-topbar">
      <AccountBrand />
      <nav aria-label="Account navigation">
        {profile
          ? <Link href="/new/settings" className="account-top-link"><Sparkles size={15} /> Settings</Link>
          : <Link href="/new" className="account-top-link"><Sparkles size={15} /> Browse Situla</Link>}
        <Link href="/new" className="account-top-link account-top-home"><ArrowLeft size={15} /> Back to Situla</Link>
      </nav>
    </header>
  );
}

function LoginPosterRail({ items, direction }) {
  return (
    <div className={"login-poster-rail login-poster-rail--" + direction}>
      <div className="login-poster-track">
        {[0, 1].map((copy) => (
          <div className="login-poster-set" key={copy}>
            {items.map((item, index) => {
              const prioritize = copy === 0 && index < 3;
              return (
                <div className="login-poster-card" key={item.heroId + "-" + copy}>
                  <img
                    src={item.heroPoster}
                    alt=""
                    draggable={false}
                    loading={prioritize ? "eager" : "lazy"}
                    fetchPriority={prioritize ? "high" : "low"}
                    decoding="async"
                    width="500"
                    height="750"
                  />
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

export function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState("");
  const [posterColumns, setPosterColumns] = useState({ downward: [], upward: [] });
  const preloadedPosterUrls = useRef(new Set());

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get("authError") === "google") {
      setAuthError("Google Sign-in could not be completed. Check the OAuth client ID, client secret and exact callback URL, then try again.");
      window.history.replaceState(window.history.state, "", "/login");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const cacheKey = "situla:login-posters:v1";
    const catalog = { movies: [], tv: [], anime: [] };

    async function readCatalog(path) {
      try {
        const response = await fetch(path, { cache: "no-store", signal: controller.signal });
        if (!response.ok) return [];
        const payload = await response.json().catch(() => ({}));
        return Array.isArray(payload.items) ? payload.items : [];
      } catch {
        return [];
      }
    }

    function publishPosterColumns() {
      if (controller.signal.aborted) return;
      const mixed = mixHomeSpotlight(catalog);
      const posters = mixed
        .filter((item) => item && typeof item.heroPoster === "string" &&
          (item.heroPoster.startsWith("https://") || item.heroPoster.startsWith("http://")))
        .slice(0, 48);

      setPosterColumns({
        downward: posters.filter((item, index) => index % 2 === 0),
        upward: posters.filter((item, index) => index % 2 === 1)
      });
    }

    function restorePosterCache() {
      try {
        const cached = JSON.parse(sessionStorage.getItem(cacheKey) || "null");
        if (!cached?.catalog || Date.now() - cached.savedAt > 6 * 60 * 60 * 1000) return;
        for (const key of ["movies", "tv", "anime"]) {
          if (Array.isArray(cached.catalog[key])) catalog[key] = cached.catalog[key];
        }
        publishPosterColumns();
      } catch {}
    }

    function persistPosterCache() {
      try {
        sessionStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), catalog }));
      } catch {}
    }

    restorePosterCache();

    const sources = [
      { key: "movies", mediaType: "movie", path: "/api/movies?limit=10" },
      { key: "tv", mediaType: "tv", path: "/api/tv?limit=10" },
      { key: "anime", mediaType: "anime", path: "/api/anime?limit=10" }
    ];

    Promise.all(sources.map(async (source) => {
      const items = await readCatalog(source.path);
      catalog[source.key] = items.map((item) => {
        const poster = toHomeSpotlight(item, source.mediaType);
        return poster?.heroPoster
          ? { mediaType: poster.mediaType, heroId: poster.heroId, heroPoster: poster.heroPoster }
          : null;
      }).filter(Boolean);
      publishPosterColumns();
      persistPosterCache();
    }));

    return () => controller.abort();
  }, []);

  useEffect(() => {
    const posterUrls = [...new Set(
      [...posterColumns.downward, ...posterColumns.upward]
        .map((poster) => poster.heroPoster)
        .filter(Boolean)
    )].filter((url) => !preloadedPosterUrls.current.has(url));
    let cancelled = false;
    const chunkSize = 4;

    async function preloadPoster(url) {
      preloadedPosterUrls.current.add(url);
      const image = new Image();
      image.decoding = "async";
      image.fetchPriority = "low";
      image.src = url;

      try {
        if (typeof image.decode === "function") {
          await image.decode();
        } else {
          await new Promise((resolve) => {
            image.onload = resolve;
            image.onerror = resolve;
          });
        }
      } catch {}
    }

    async function preloadPosterChunks() {
      for (let start = 0; start < posterUrls.length; start += chunkSize) {
        if (cancelled) return;
        const chunk = posterUrls.slice(start, start + chunkSize);
        await Promise.all(chunk.map((url) => preloadPoster(url)));
        if (start + chunkSize < posterUrls.length) {
          await new Promise((resolve) => window.setTimeout(resolve, 64));
        }
      }
    }

    void preloadPosterChunks();
    return () => {
      cancelled = true;
    };
  }, [posterColumns]);

  async function submitEmail(event) {
    event.preventDefault();
    if (submitting || !email.trim() || !password) return;
    const normalizedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setAuthError("Enter a valid email address.");
      return;
    }
    const passwordBytes = new TextEncoder().encode(password).length;
    if (passwordBytes < 10 || passwordBytes > 128) {
      setAuthError("Use a password with at least 10 characters (maximum 128 bytes).");
      return;
    }
    setSubmitting(true);
    setAuthError("");
    try {
      const response = await fetch("/api/auth/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email: normalizedEmail, password })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Sign-in failed. Please try again.");
      router.replace("/profile");
    } catch (error) {
      setAuthError(error.message || "Sign-in is temporarily unavailable.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="account-page login-page">
      <section
        className="login-poster-stage"
        aria-label="Featured movie, TV series and anime posters"
        onContextMenu={(event) => event.preventDefault()}
        onDragStart={(event) => event.preventDefault()}
      >
        <div className="login-poster-columns" aria-hidden="true">
          <LoginPosterRail items={posterColumns.downward} direction="down" />
          <LoginPosterRail items={posterColumns.upward} direction="up" />
        </div>
      </section>

      <section className="login-form-panel" aria-label="Sign in">
        <section className="login-form-card" aria-label="Situla sign-in form">
          <form className="login-form" onSubmit={submitEmail}>
            <label className="account-field">
              <span>Email address</span>
              <span className="account-input-wrap">
                <Mail size={17} />
                <input type="email" name="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)} required suppressHydrationWarning />
              </span>
            </label>
            <label className="account-field">
              <span>Password</span>
              <span className="account-input-wrap">
                <LockKeyhole size={17} />
                <input type={showPassword ? "text" : "password"} name="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={10} maxLength={128} required />
                <button type="button" className="account-password-toggle" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"}>
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </span>
            </label>
            <button type="submit" className="account-primary-button" disabled={submitting}>Continue with email</button>
          </form>
          {authError && <p className="account-action-notice" role="alert">{authError}</p>}
          <div className="account-divider" role="separator">OR</div>
          <button type="button" className="account-google-button" onClick={() => window.location.assign("/api/auth/google")}>
            <img
              className="account-google-logo"
              src="https://developers.google.com/static/identity/images/g-logo.png"
              alt=""
              width="20"
              height="20"
            />
            Continue with Google
          </button>
        </section>
      </section>
    </main>
  );
}

function formatAccessDuration(value) {
  if (value === null || value === undefined) return "Unlimited";
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? hours + "h " + minutes + "m" : minutes + "m";
}

function formatAccountDate(value) {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value + "T00:00:00"));
}

function daysBetween(startValue, endValue) {
  const start = new Date(startValue + "T00:00:00");
  const end = new Date(endValue + "T00:00:00");
  return Math.floor((end.getTime() - start.getTime()) / 86400000);
}

function ReadonlyAccountField({ icon: FieldIcon, label, value }) {
  return (
    <div className="profile-readonly-field">
      <span className="profile-field-icon"><FieldIcon size={16} /></span>
      <span className="profile-field-copy"><small>{label}</small><strong>{value}</strong></span>
      <span className="profile-locked-label"><LockKeyhole size={12} /> Locked</span>
    </div>
  );
}

export function ProfilePage() {
  const router = useRouter();
  const [account, setAccount] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    async function loadAccount() {
      try {
        const response = await fetch("/api/auth/me", {
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal
        });
        const payload = await response.json().catch(() => ({}));
        if (!active) return;
        if (!response.ok || !payload.user) {
          setAccount(null);
          setError(response.status === 401 ? "" : payload.error || "Profile details are unavailable.");
          return;
        }
        setAccount(payload.user);
        setError("");
      } catch (requestError) {
        if (active && !controller.signal.aborted) {
          setError(requestError.message || "Profile details are temporarily unavailable.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    loadAccount();
    window.addEventListener("focus", loadAccount);
    return () => {
      active = false;
      controller.abort();
      window.removeEventListener("focus", loadAccount);
    };
  }, []);

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: "{}"
      });
      if (!response.ok) throw new Error("Could not sign out. Please try again.");
      window.dispatchEvent(new Event("situla:auth-change"));
      router.replace("/new");
    } catch (requestError) {
      setError(requestError.message || "Could not sign out.");
      setSigningOut(false);
    }
  }

  if (loading) {
    return (
      <main className="account-page profile-page">
        <AccountPageTopbar profile />
        <AccountProfileSkeleton />
      </main>
    );
  }

  if (!account) {
    return (
      <main className="account-page profile-page">
        <AccountPageTopbar profile />
        <section className="profile-signed-out" role={error ? "alert" : undefined}>
          <span className="profile-empty-icon"><LockKeyhole size={25} /></span>
          <span className="account-eyebrow">SITULA ACCOUNT</span>
          <h1>{error ? "Profile unavailable" : "Sign in to your account"}</h1>
          <p>{error || "Sign in to sync your saved titles and watch history. Guests can still browse and watch with full access."}</p>
          {error && <button type="button" onClick={() => window.location.reload()}>Retry</button>}
          <Link href="/new/login" className="profile-view-plans"><LogIn size={15} /> Sign in</Link>
        </section>
      </main>
    );
  }

  return (
    <main className="account-page profile-page">
      <AccountPageTopbar profile />
      <div className="profile-page-content">
        <header className="profile-page-heading">
          <span className="account-eyebrow">YOUR SITULA ACCOUNT</span>
          <h1>Profile</h1>
          <p>Account details and access settings.</p>
        </header>
        <section className="profile-membership-card">
          <div className="profile-card-topline">
            <div className="profile-card-plan-icon"><ShieldCheck size={21} /></div>
            <span className="profile-plan-active"><i /> FULL ACCESS</span>
          </div>
          <div className="profile-plan-heading">
            <div>
              <span className="profile-overline">ACCOUNT HOLDER</span>
              <h2>{account.name || account.displayName || "Situla member"}</h2>
              <p>{account.email}</p>
            </div>
            <div className="profile-plan-price">
              <strong>Unlimited</strong>
              <small>No plan or subscription required</small>
            </div>
          </div>
          <div className="profile-benefit-grid">
            <div className="profile-benefit-item"><span><Film size={17} /></span><strong>Full catalogue</strong><small>Movies, TV, Anime and Cartoons</small></div>
            <div className="profile-benefit-item"><span><Clock3 size={17} /></span><strong>No watch quota</strong><small>No cooldown timers</small></div>
            <div className="profile-benefit-item"><span><ShieldCheck size={17} /></span><strong>Kids Mode</strong><small>Family-safe catalogue filter</small></div>
          </div>
          {error && <p className="profile-action-notice" role="alert">{error}</p>}
          <div className="profile-purchase-row">
            <Link href="/new/settings" className="profile-upgrade-trigger"><Sparkles size={17} /> Settings <ArrowRight size={16} /></Link>
            <button type="button" className="profile-purchased-button" onClick={signOut} disabled={signingOut}>
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
