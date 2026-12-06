import { NextResponse } from "next/server";
import {
  BRAVE_ACCESS_COOKIE_NAME,
  BRAVE_ACCESS_COOKIE_VALUE,
  isAllowedBrowserRequest
} from "./src/browser-access.js";
import { getPageSecurityPolicy } from "./src/page-security.js";

function applyPageSecurityHeaders(response, pathname) {
  const policy = getPageSecurityPolicy(pathname);
  if (policy.cacheControl) response.headers.set("Cache-Control", policy.cacheControl);
  if (policy.xRobotsTag) response.headers.set("X-Robots-Tag", policy.xRobotsTag);
  return response;
}

export function proxy(request) {
  const pathname = request.nextUrl.pathname;

  // The verification page must be reachable before access is granted.
  if (pathname === "/browser-check") {
    const response = NextResponse.next();
    response.headers.set("Cache-Control", "no-store");
    return applyPageSecurityHeaders(response, pathname);
  }

  const hasVerifiedBraveCookie =
    request.cookies.get(BRAVE_ACCESS_COOKIE_NAME)?.value === BRAVE_ACCESS_COOKIE_VALUE;
  const allowedByBrowser =
    isAllowedBrowserRequest({
      userAgent: request.headers.get("user-agent") || "",
      secChUa: request.headers.get("sec-ch-ua") || ""
    });

  // Includes page requests and API routes: unsupported browsers receive no app data.
  if (hasVerifiedBraveCookie || allowedByBrowser) {
    return applyPageSecurityHeaders(NextResponse.next(), pathname);
  }

  const challengeUrl = new URL("/browser-check", request.url);
  challengeUrl.searchParams.set(
    "next",
    request.nextUrl.pathname + request.nextUrl.search
  );
  const response = NextResponse.redirect(challengeUrl, 307);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|robots.txt|sitemap.xml).*)"
  ]
};
