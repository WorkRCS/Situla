import Link from "next/link";
import { ArrowLeft, Search } from "lucide-react";

export default function NotFound() {
  return (
    <main className="recovery-page">
      <section className="recovery-card">
        <span className="recovery-code">404</span>
        <p className="recovery-eyebrow">Page not found</p>
        <h1>This title is off the map</h1>
        <p>The page may have moved, or the link may be out of date.</p>
        <div className="recovery-actions">
          <Link className="gold-button" href="/search"><Search size={16} aria-hidden="true" /> Search Situla</Link>
          <Link className="ghost-button" href="/"><ArrowLeft size={16} aria-hidden="true" /> Back home</Link>
        </div>
      </section>
    </main>
  );
}
