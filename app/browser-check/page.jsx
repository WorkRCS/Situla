"use client";

import { useEffect, useState } from "react";
import {
  BRAVE_ACCESS_COOKIE_NAME,
  BRAVE_ACCESS_COOKIE_VALUE
} from "../../src/browser-access.js";

function safeReturnPath(value) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) {
    return "/";
  }
  return value;
}

export default function BrowserCheckPage() {
  const [message, setMessage] = useState("Checking Brave Browser…");

  useEffect(() => {
    let active = true;

    async function verifyBrave() {
      let isBrave = false;

      try {
        const braveApi = window.navigator.brave;
        isBrave =
          Boolean(braveApi) &&
          typeof braveApi.isBrave === "function" &&
          (await braveApi.isBrave()) === true;
      } catch {
        isBrave = false;
      }

      if (!active) return;

      if (!isBrave) {
        setMessage("Situla is available only in Brave Browser. Please open this website in Brave.");
        return;
      }

      const secure = window.location.protocol === "https:" ? "; Secure" : "";
      document.cookie =
        BRAVE_ACCESS_COOKIE_NAME + "=" + BRAVE_ACCESS_COOKIE_VALUE +
        "; Path=/; Max-Age=34560000; SameSite=Lax" + secure;

      const requestedPath = new URLSearchParams(window.location.search).get("next");
      window.location.replace(safeReturnPath(requestedPath));
    }

    verifyBrave();
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="browser-check-page">
      <section className="browser-check-card" aria-labelledby="browser-check-title">
        <div className="browser-check-mark" aria-hidden="true">S</div>
        <span className="browser-check-eyebrow">SITULA · BROWSER VERIFICATION</span>
        <h1 id="browser-check-title">Brave Browser required</h1>
        <p className="browser-check-message" role="status" aria-live="polite">{message}</p>
        <span className="browser-check-footnote">Your requested page will open after browser verification.</span>
      </section>
    </main>
  );
}
