"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";

export default function Error({ error, reset }) {
  useEffect(() => {
    console.error("Application route error:", error);
  }, [error]);

  return (
    <main className="recovery-page">
      <section className="recovery-card" role="alert">
        <span className="recovery-mark"><AlertTriangle size={25} aria-hidden="true" /></span>
        <p className="recovery-eyebrow">Something went wrong</p>
        <h1>This page couldn’t load</h1>
        <p>Try again, or return home and continue browsing.</p>
        <div className="recovery-actions">
          <button className="gold-button" type="button" onClick={() => reset()}>
            <RotateCcw size={16} aria-hidden="true" /> Try again
          </button>
          <Link className="ghost-button" href="/">
            <Home size={16} aria-hidden="true" /> Go home
          </Link>
        </div>
      </section>
    </main>
  );
}
