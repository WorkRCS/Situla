"use client";

import { usePathname } from "next/navigation";

function SkeletonShape({ className = "" }) {
  return <span className={("skeleton-shape " + className).trim()} aria-hidden="true" />;
}

export function CatalogCardSkeleton() {
  return (
    <article className="movie-card skeleton-card" aria-hidden="true">
      <div className="movie-poster skeleton-poster">
        <SkeletonShape className="skeleton-card-badge" />
        <SkeletonShape className="skeleton-card-rating" />
      </div>
      <SkeletonShape className="skeleton-card-title" />
      <SkeletonShape className="skeleton-card-meta" />
      <span className="skeleton-card-controls">
        <SkeletonShape className="skeleton-card-control" />
        <SkeletonShape className="skeleton-card-control" />
      </span>
    </article>
  );
}

export function CatalogGridSkeleton({ count = 12, className = "" }) {
  return (
    <div className={("catalog-grid skeleton-grid page-skeleton-grid " + className).trim()} role="status" aria-label="Loading catalogue" aria-busy="true">
      {Array.from({ length: count }, (_, index) => <CatalogCardSkeleton key={index} />)}
    </div>
  );
}

export function CatalogShelfSkeleton({ title = true, count = 7 }) {
  return (
    <section className="netflix-shelf skeleton-shelf page-skeleton-shelf" aria-hidden="true">
      <div className="section-heading shelf-heading">
        {title ? <SkeletonShape className="skeleton-section-title" /> : <SkeletonShape className="skeleton-section-kicker" />}
      </div>
      <div className="media-row flex gap-4 overflow-hidden skeleton-media-row">
        {Array.from({ length: count }, (_, index) => <CatalogCardSkeleton key={index} />)}
      </div>
    </section>
  );
}

function HeroSideSkeleton() {
  return (
    <div className="home-hero-deck-side skeleton-hero-side" aria-hidden="true">
      <SkeletonShape className="skeleton-hero-side-kicker" />
      <SkeletonShape className="skeleton-hero-side-title" />
    </div>
  );
}

export function HomeHeroSkeleton() {
  return (
    <section className="home-hero-deck home-hero-deck-skeleton" aria-hidden="true">
      <div className="home-hero-deck-track">
        <div className="home-hero-deck-slide is-outer"><HeroSideSkeleton /></div>
        <div className="home-hero-deck-slide is-adjacent"><HeroSideSkeleton /></div>
        <div className="home-hero-deck-slide is-center">
          <div className="hero-card skeleton-hero-card">
            <div className="hero-content skeleton-hero-content">
              <SkeletonShape className="skeleton-hero-eyebrow" />
              <SkeletonShape className="skeleton-hero-kicker" />
              <SkeletonShape className="skeleton-hero-title" />
              <SkeletonShape className="skeleton-hero-title skeleton-hero-title-short" />
              <div className="skeleton-hero-meta"><SkeletonShape /><SkeletonShape /><SkeletonShape /></div>
              <div className="skeleton-hero-description"><SkeletonShape /><SkeletonShape /><SkeletonShape /></div>
              <div className="skeleton-hero-actions"><SkeletonShape /><SkeletonShape /></div>
            </div>
          </div>
        </div>
        <div className="home-hero-deck-slide is-adjacent"><HeroSideSkeleton /></div>
        <div className="home-hero-deck-slide is-outer"><HeroSideSkeleton /></div>
      </div>
      <span className="home-hero-deck-arrow home-hero-deck-arrow-left skeleton-hero-arrow" />
      <span className="home-hero-deck-arrow home-hero-deck-arrow-right skeleton-hero-arrow" />
    </section>
  );
}

function EpisodeCardSkeleton() {
  return (
    <div className="episode-guide-card skeleton-episode-card" aria-hidden="true">
      <SkeletonShape className="skeleton-episode-still" />
      <span className="episode-guide-copy">
        <SkeletonShape className="skeleton-episode-title" />
        <SkeletonShape className="skeleton-episode-meta" />
        <span className="skeleton-episode-overview"><SkeletonShape /><SkeletonShape /></span>
      </span>
    </div>
  );
}

export function SeriesDetailSkeleton({ showBack = true, kind = "tv" }) {
  return (
    <div className={"series-detail-skeleton" + (kind === "anime" ? " anime-detail-skeleton" : "")} role="status" aria-label="Loading title details" aria-busy="true">
      {showBack && <SkeletonShape className="skeleton-detail-back" />}
      <section className="series-detail-hero skeleton-detail-hero" aria-hidden="true">
        <div className="series-detail-hero-content">
          <SkeletonShape className="skeleton-detail-eyebrow" />
          <SkeletonShape className="skeleton-detail-title" />
          <SkeletonShape className="skeleton-detail-title skeleton-detail-title-short" />
          <div className="series-detail-meta"><SkeletonShape /><SkeletonShape /><SkeletonShape /><SkeletonShape /></div>
        </div>
      </section>
      <div className="series-detail-layout skeleton-detail-layout" aria-hidden="true">
        <aside className="series-detail-sidebar">
          <div className="series-detail-poster skeleton-detail-poster"><SkeletonShape /></div>
          <SkeletonShape className="skeleton-detail-link" />
        </aside>
        <section className="series-detail-main">
          <div className="series-detail-genres"><SkeletonShape /><SkeletonShape /><SkeletonShape /></div>
          <div className="series-detail-description skeleton-detail-description"><SkeletonShape /><SkeletonShape /><SkeletonShape /><SkeletonShape /></div>
          <div className="series-detail-panel skeleton-detail-panel">
            <SkeletonShape className="skeleton-panel-heading" />
            <div className="skeleton-detail-controls"><SkeletonShape /><SkeletonShape /></div>
            <SkeletonShape className="skeleton-detail-button" />
          </div>
          <div className="episode-guide-section skeleton-episode-section">
            <div className="skeleton-episode-heading"><SkeletonShape /><SkeletonShape /></div>
            <div className="episode-guide-grid">{Array.from({ length: 4 }, (_, index) => <EpisodeCardSkeleton key={index} />)}</div>
          </div>
        </section>
      </div>
    </div>
  );
}

export function UpcomingGridSkeleton({ count = 8 }) {
  return (
    <div className="upcoming-grid upcoming-grid-skeleton" role="status" aria-label="Loading upcoming releases" aria-busy="true">
      {Array.from({ length: count }, (_, index) => (
        <article className="upcoming-card" key={index} aria-hidden="true">
          <div className="upcoming-poster skeleton-upcoming-poster">
            <SkeletonShape className="skeleton-upcoming-tag" />
            <SkeletonShape className="skeleton-upcoming-tag skeleton-upcoming-tag-small" />
            <SkeletonShape className="skeleton-upcoming-rating" />
            <SkeletonShape className="skeleton-upcoming-share" />
          </div>
          <div className="upcoming-card-body">
            <SkeletonShape className="skeleton-upcoming-title" />
            <div className="upcoming-card-meta"><SkeletonShape className="skeleton-upcoming-date" /></div>
            <SkeletonShape className="skeleton-upcoming-action" />
          </div>
        </article>
      ))}
    </div>
  );
}

export function UpcomingPageSkeleton() {
  return (
    <section className="upcoming-page page-upcoming-skeleton" aria-label="Loading upcoming releases" aria-busy="true">
      <div className="upcoming-toolbar">
        <div className="upcoming-tabs"><SkeletonShape className="skeleton-upcoming-tab" /><SkeletonShape className="skeleton-upcoming-tab" /><SkeletonShape className="skeleton-upcoming-tab" /></div>
        <SkeletonShape className="skeleton-upcoming-mine" />
      </div>
      <div className="upcoming-results-heading">
        <div><SkeletonShape className="skeleton-upcoming-heading" /><SkeletonShape className="skeleton-upcoming-count" /></div>
        <SkeletonShape className="skeleton-upcoming-sort" />
      </div>
      <UpcomingGridSkeleton count={8} />
    </section>
  );
}

export function AccountProfileSkeleton({ includeShell = false }) {
  const content = (
    <div className="profile-content profile-content-skeleton" role="status" aria-label="Loading profile" aria-busy="true">
      <div className="profile-page-heading">
        <div><SkeletonShape className="skeleton-profile-eyebrow" /><SkeletonShape className="skeleton-profile-heading" /><SkeletonShape className="skeleton-profile-subheading" /></div>
        <SkeletonShape className="skeleton-profile-pill" />
      </div>
      <section className="profile-membership-card skeleton-profile-card">
        <SkeletonShape className="skeleton-profile-card-kicker" /><SkeletonShape className="skeleton-profile-card-title" />
        <SkeletonShape className="skeleton-profile-card-copy" /><SkeletonShape className="skeleton-profile-progress" />
      </section>
      <section className="profile-benefits-card skeleton-profile-card">
        <SkeletonShape className="skeleton-profile-card-title" />
        <div className="profile-benefit-grid">{Array.from({ length: 4 }, (_, index) => <SkeletonShape className="skeleton-profile-benefit" key={index} />)}</div>
      </section>
      <section className="profile-details-card skeleton-profile-card">
        <SkeletonShape className="skeleton-profile-card-title" />
        <div className="skeleton-profile-detail-grid">{Array.from({ length: 4 }, (_, index) => <SkeletonShape key={index} />)}</div>
      </section>
    </div>
  );
  if (!includeShell) return content;
  return (
    <main className="account-page profile-page page-account-skeleton" role="status" aria-busy="true" aria-label="Loading account">
      <header className="account-page-topbar skeleton-account-topbar"><SkeletonShape className="skeleton-account-brand" /><div><SkeletonShape /><SkeletonShape /></div></header>
      {content}
    </main>
  );
}

export function AdminRecordsSkeleton({ count = 4 }) {
  return (
    <div className="admin-records-skeleton" role="status" aria-label="Loading records" aria-busy="true">
      {Array.from({ length: count }, (_, index) => (
        <article className="admin-record-card skeleton-admin-record" key={index}>
          <div className="skeleton-admin-record-heading"><SkeletonShape /><span><SkeletonShape /><SkeletonShape /></span></div>
          <div className="skeleton-admin-record-facts">{Array.from({ length: 4 }, (_, fact) => <span key={fact}><SkeletonShape /><SkeletonShape /></span>)}</div>
        </article>
      ))}
    </div>
  );
}

export function AdminDashboardSkeleton() {
  return (
    <main className="admin-page admin-skeleton-page" role="status" aria-label="Loading admin dashboard" aria-busy="true">
      <div className="admin-shell">
        <header className="admin-topbar"><SkeletonShape className="skeleton-admin-brand" /><SkeletonShape className="skeleton-admin-top-link" /></header>
        <section className="admin-heading-row">
          <div><SkeletonShape className="skeleton-admin-kicker" /><SkeletonShape className="skeleton-admin-title" /><SkeletonShape className="skeleton-admin-description" /></div>
          <SkeletonShape className="skeleton-admin-refresh" />
        </section>
        <nav className="admin-main-tabs">{Array.from({ length: 5 }, (_, index) => <SkeletonShape className="skeleton-admin-tab" key={index} />)}</nav>
        <section className="admin-section-panel">
          <div className="skeleton-admin-panel-heading"><SkeletonShape /><SkeletonShape /><SkeletonShape /></div>
          <div className="admin-metric-grid admin-metric-grid-three">{Array.from({ length: 3 }, (_, index) => <SkeletonShape className="skeleton-admin-metric" key={index} />)}</div>
          <AdminRecordsSkeleton count={2} />
        </section>
      </div>
    </main>
  );
}

function WatchPageSkeleton() {
  return (
    <main className="watch-screen watch-screen-skeleton" role="status" aria-label="Preparing video player" aria-busy="true">
      <div className="watch-frame-skeleton"><SkeletonShape className="skeleton-player-center" /></div>
      <header className="watch-topbar watch-topbar-skeleton">
        <SkeletonShape className="skeleton-watch-back" />
        <div className="watch-title"><SkeletonShape className="skeleton-watch-eyebrow" /><SkeletonShape className="skeleton-watch-title" /></div>
        <SkeletonShape className="skeleton-watch-action" />
      </header>
    </main>
  );
}

function LoginRouteSkeleton() {
  return (
    <main className="account-page login-page page-login-skeleton" role="status" aria-busy="true" aria-label="Loading sign in">
      <header className="account-page-topbar skeleton-account-topbar"><SkeletonShape className="skeleton-account-brand" /><SkeletonShape className="skeleton-account-home" /></header>
      <div className="login-layout skeleton-login-layout">
        <div className="skeleton-login-poster-grid">{Array.from({ length: 12 }, (_, index) => <SkeletonShape key={index} />)}</div>
        <section className="login-panel skeleton-login-panel">{Array.from({ length: 6 }, (_, index) => <SkeletonShape key={index} />)}</section>
      </div>
    </main>
  );
}

function SitePageSkeleton({ home = false }) {
  return (
    <main className="site-route-skeleton" role="status" aria-label="Preparing Situla page" aria-busy="true">
      <header className="site-route-skeleton-header"><SkeletonShape className="site-route-skeleton-logo" /><SkeletonShape className="site-route-skeleton-search" /><SkeletonShape className="site-route-skeleton-avatar" /></header>
      <div className="site-route-skeleton-workspace">
        <aside className="site-route-skeleton-sidebar">{Array.from({ length: 7 }, (_, index) => <SkeletonShape key={index} />)}</aside>
        <div className="site-route-skeleton-main">
          {home ? <><HomeHeroSkeleton /><CatalogShelfSkeleton /><CatalogShelfSkeleton /></> : <><div className="site-route-skeleton-heading"><SkeletonShape /><SkeletonShape /></div><CatalogGridSkeleton count={12} /></>}
        </div>
      </div>
    </main>
  );
}

function NewRouteSkeleton() {
  return (
    <main className="new-app-shell new-route-skeleton" role="status" aria-label="Loading Situla" aria-busy="true">
      <header className="new-route-skeleton-header">
        <span className="new-route-skeleton-logo" />
        <span className="new-route-skeleton-nav" />
        <span className="new-route-skeleton-actions" />
      </header>
      <section className="new-route-skeleton-hero">
        <span className="new-route-skeleton-kicker" />
        <span className="new-route-skeleton-title" />
        <span className="new-route-skeleton-title is-short" />
        <span className="new-route-skeleton-copy" />
        <span className="new-route-skeleton-actions" />
      </section>
      <section className="new-route-skeleton-feed">
        <span className="new-route-skeleton-section-title" />
        <div>{Array.from({ length: 6 }, (_, index) => <span key={index} />)}</div>
      </section>
      <nav className="new-route-skeleton-dock" aria-hidden="true"><i /><i /><i /><i /></nav>
    </main>
  );
}

export default function RouteLoadingSkeleton() {
  const pathname = usePathname() || "/";
  if (/^\/new\/player(?:\/|$)/.test(pathname) || /^\/(?:cartoons\/)?watch(?:\/|$)/.test(pathname)) return <WatchPageSkeleton />;
  if (/^\/admin(?:\/|$)/.test(pathname)) return <AdminDashboardSkeleton />;
  if (/^\/(?:new|movies|tv|anime|search|saved|settings|cartoons|login|profile|upcoming|plans|old)(?:\/|$)/.test(pathname) || pathname === "/") return <NewRouteSkeleton />;
  if (/^\/upcoming(?:\/|$)/.test(pathname)) return <div className="site-server-page-loading site-route-upcoming"><UpcomingPageSkeleton /></div>;
  if (/^\/login(?:\/|$)/.test(pathname)) return <LoginRouteSkeleton />;
  if (/^\/(?:tv|anime)\/\d+(?:\/|$)/.test(pathname) || /^\/cartoons\/tv\/\d+(?:\/|$)/.test(pathname)) {
    const kind = pathname.startsWith("/anime/") ? "anime" : "tv";
    return <main className={"app-shell min-h-screen series-detail-page " + (kind === "anime" ? "anime-detail-page" : "tv-detail-page")}><div className="series-detail-container"><SeriesDetailSkeleton kind={kind} /></div></main>;
  }
  return <SitePageSkeleton home={pathname === "/"} />;
}
