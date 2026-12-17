"use client";

import Link from "next/link";
import SiteFooter from "../components/site-footer.jsx";
import { ArrowLeft, CheckCircle2, ShieldCheck, Sparkles } from "lucide-react";

const ACCESS_FEATURES = [
  "Unlimited movie, TV and Anime playback",
  "No watch quotas or cooldown timers",
  "Full catalogue browsing and search",
  "Kids Mode remains available on every device",
  "Saved titles and shareable direct links"
];

export default function PlansPage() {
  return (
    <main className="plans-page">
      <div className="plans-shell">
        <header className="plans-topbar">
          <Link href="/new" className="plans-brand" aria-label="Situla home">
            <span><strong>SITULA</strong><small>DISCOVER · WATCH · BELONG</small></span>
          </Link>
          <Link href="/new" className="plans-back-link">
            <ArrowLeft size={16} strokeWidth={2.2} aria-hidden="true" />
            Back to Situla
          </Link>
        </header>

        <section className="plans-intro" aria-labelledby="plans-title">
          <span className="plans-eyebrow">SITULA ACCESS</span>
          <h1 id="plans-title">One experience. No tiers.</h1>
          <p>Situla no longer separates access into Guest, Free or Premium plans. Every visitor can browse and watch without membership-based quotas or cooldowns.</p>
        </section>

        <section className="plans-cards" aria-label="Included Situla access">
          <article className="plans-card plans-card-free">
            <div className="plans-card-heading">
              <span className="plans-plan-icon"><Sparkles size={19} aria-hidden="true" /></span>
              <div><span className="plans-card-kicker">AVAILABLE TO EVERYONE</span><h2>Full access</h2></div>
            </div>
            <div className="plans-price-line"><strong>Included</strong><span>No subscription or tier required</span></div>
            <ul className="plans-feature-list">
              {ACCESS_FEATURES.map((feature) => (
                <li key={feature}><CheckCircle2 size={15} aria-hidden="true" /><span>{feature}</span></li>
              ))}
            </ul>
            <Link href="/new" className="plans-card-action plans-card-action-secondary">
              Start browsing <ArrowLeft size={15} aria-hidden="true" />
            </Link>
          </article>
          <article className="plans-card plans-card-guest">
            <div className="plans-card-heading">
              <span className="plans-plan-icon"><ShieldCheck size={19} aria-hidden="true" /></span>
              <div><span className="plans-card-kicker">FAMILY CONTROLS</span><h2>Kids Mode</h2></div>
            </div>
            <div className="plans-price-line"><strong>Included</strong><span>Works on desktop, tablet and mobile</span></div>
            <ul className="plans-feature-list">
              <li><CheckCircle2 size={15} aria-hidden="true" /><span>Approved cartoon catalogue only</span></li>
              <li><CheckCircle2 size={15} aria-hidden="true" /><span>Preference persists with your account or guest session</span></li>
              <li><CheckCircle2 size={15} aria-hidden="true" /><span>Switch modes from the app header or Settings</span></li>
            </ul>
            <Link href="/new/settings" className="plans-card-action plans-card-action-secondary">
              Open settings
            </Link>
          </article>
        </section>
      </div>
      <SiteFooter />
    </main>
  );
}
