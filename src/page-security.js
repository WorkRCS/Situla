const PRIVATE_PAGE_MATCHERS = [
  /^\/admin(?:\/|$)/,
  /^\/(?:profile|saved|settings|upcoming|login|suspended)(?:\/|$)/,
  /^\/watch(?:\/|$)/,
  /^\/cartoons\/watch(?:\/|$)/,
  /^\/new\/(?:profile|saved|settings|login|player)(?:\/|$)/
];

const DETAIL_PAGE_MATCHERS = [
  /^\/anime\/[0-9]{1,12}$/,
  /^\/tv\/[0-9]{1,12}$/,
  /^\/cartoons\/tv\/[0-9]{1,12}$/,
  /^\/new\/title\/(?:movie|tv|anime|cartoon_movie|cartoon_tv)\/[A-Za-z0-9_-]+$/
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

  const isNewAccount = /^\/new\/(?:profile|saved|settings|login)(?:\/|$)/.test(pathname);
  const isNewKidsDetail = /^\/new\/title\/cartoon_(?:movie|tv)\/[A-Za-z0-9_-]+$/.test(pathname);
  const isPrivate = matchesAny(pathname, PRIVATE_PAGE_MATCHERS);
  const isDetail = matchesAny(pathname, DETAIL_PAGE_MATCHERS);
  const isPlayback = /^\/watch(?:\/|$)/.test(pathname) ||
    /^\/cartoons\/watch(?:\/|$)/.test(pathname) ||
    /^\/new\/player(?:\/|$)/.test(pathname);

  let kind = "public";
  if (pathname === "/browser-check") kind = "browser-check";
  else if (/^\/admin(?:\/|$)/.test(pathname)) kind = "admin";
  else if (isPlayback) kind = "playback";
  else if (/^\/upcoming(?:\/|$)/.test(pathname)) kind = "account-activity";
  else if (isNewAccount || /^\/(?:profile|saved|settings|login|suspended)(?:\/|$)/.test(pathname)) kind = "account";
  else if (isNewKidsDetail || /^\/cartoons\/tv\/[0-9]{1,12}$/.test(pathname)) kind = "kids-detail";
  else if (/^\/new\/cartoons(?:\/|$)/.test(pathname) || /^\/cartoons(?:\/|$)/.test(pathname)) kind = "kids-catalog";
  else if (isDetail) kind = "catalog-detail";
  else if (/^\/new(?:\/(?:movies|tv|anime|search))?(?:\/|$)/.test(pathname) ||
      /^\/(?:movies|tv|anime|search)(?:\/|$)/.test(pathname)) kind = "adult-catalog";

  return Object.freeze({
    kind,
    private: isPrivate,
    cacheControl: isPrivate ? "private, no-store, max-age=0, must-revalidate" : null,
    xRobotsTag: isPrivate || isDetail || kind === "browser-check"
      ? "noindex, nofollow, noarchive"
      : null
  });
}
