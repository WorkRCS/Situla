const PRIVATE_PAGE_MATCHERS = [
  /^\\/admin(?:\\/|$)/,
  /^\\/(?:profile|saved|settings|upcoming|login|suspended)(?:\\/|$)/,
  /^\\/watch(?:\\/|$)/,
  /^\\/cartoons\\/watch(?:\\/|$)/
];

const DETAIL_PAGE_MATCHERS = [
  /^\\/anime\\/[0-9]{1,12}$/,
  /^\\/tv\\/[0-9]{1,12}$/,
  /^\\/cartoons\\/tv\\/[0-9]{1,12}$/
];

function matchesAny(pathname, matchers) {
  return matchers.some((matcher) => matcher.test(pathname));
}

/**
 * Page policy is intentionally separate from API authorization. It prevents
 * account/playback HTML from being cached and keeps personal pages out of indexes.
 */
export function getPageSecurityPolicy(value = "/") {
  let pathname = "/";
  try {
    pathname = new URL(String(value || "/"), "https://situla.invalid").pathname;
  } catch {
    pathname = "/";
  }

  const isPrivate = matchesAny(pathname, PRIVATE_PAGE_MATCHERS);
  const isDetail = matchesAny(pathname, DETAIL_PAGE_MATCHERS);
  const isPlayback = /^\\/watch(?:\\/|$)/.test(pathname) ||
    /^\\/cartoons\\/watch(?:\\/|$)/.test(pathname);

  let kind = "public";
  if (pathname === "/browser-check") kind = "browser-check";
  else if (/^\\/admin(?:\\/|$)/.test(pathname)) kind = "admin";
  else if (isPlayback) kind = "playback";
  else if (/^\\/upcoming(?:\\/|$)/.test(pathname)) kind = "account-activity";
  else if (/^\\/(?:profile|saved|settings|login|suspended)(?:\\/|$)/.test(pathname)) kind = "account";
  else if (/^\\/cartoons\\/tv\\/[0-9]{1,12}$/.test(pathname)) kind = "kids-detail";
  else if (/^\\/cartoons(?:\\/|$)/.test(pathname)) kind = "kids-catalog";
  else if (isDetail) kind = "catalog-detail";
  else if (/^\\/(?:movies|tv|anime|search)(?:\\/|$)/.test(pathname)) kind = "adult-catalog";

  return Object.freeze({
    kind,
    private: isPrivate,
    cacheControl: isPrivate ? "private, no-store, max-age=0, must-revalidate" : null,
    xRobotsTag: isPrivate || isDetail || kind === "browser-check"
      ? "noindex, nofollow, noarchive"
      : null
  });
}
