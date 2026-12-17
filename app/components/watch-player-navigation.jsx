"use client";

import { useRouter } from "next/navigation";

export default function WatchPlayerNavigation({ fallbackHref = "/new" }) {
  const router = useRouter();

  function returnToSitula() {
    const referrer = document.referrer;
    if (referrer) {
      try {
        const previous = new URL(referrer);
        if (previous.origin === window.location.origin &&
            previous.pathname !== window.location.pathname) {
          router.back();
          return;
        }
      } catch {}
    }
    router.replace(typeof fallbackHref === "string" && fallbackHref.startsWith("/new")
      ? fallbackHref
      : "/new");
  }

  return (
    <nav className="watch-page-navigation" aria-label="Playback navigation">
      <button
        type="button"
        className="watch-page-back"
        onClick={returnToSitula}
        aria-label="Back to Situla"
        title="Back to Situla"
      >
        <i className="bi bi-arrow-left" aria-hidden="true" />
        <span>Back to Situla</span>
      </button>
    </nav>
  );
}
