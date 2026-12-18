function source(kind, path, limit, page, refreshSeed) {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (kind.startsWith("cartoon_")) {
    query.set("sort", "random");
  } else if (page === 1) {
    query.set("random", "true");
  }
  if (refreshSeed) query.set("seed", refreshSeed);
  return { kind, path: path + "?" + query.toString(), limit };
}

function cartoonSources(page, movieLimit = 3, seriesLimit = 2, refreshSeed) {
  return [
    source("cartoon_movie", "/api/cartoons/movies", movieLimit, page, refreshSeed),
    source("cartoon_tv", "/api/cartoons/series", seriesLimit, page, refreshSeed)
  ];
}

export function getNewCatalogSources(view, kidsMode, page, refreshSeed) {
  if (view === "cartoons" || kidsMode) {
    if (view === "movies") return [source("cartoon_movie", "/api/cartoons/movies", 5, page, refreshSeed)];
    if (view === "tv") return [source("cartoon_tv", "/api/cartoons/series", 5, page, refreshSeed)];
    if (view === "anime") return cartoonSources(page, 3, 2, refreshSeed);
    return cartoonSources(page, 3, 2, refreshSeed);
  }
  if (view === "movies") return [source("movie", "/api/movies", 5, page, refreshSeed)];
  if (view === "tv") return [source("tv", "/api/tv", 5, page, refreshSeed)];
  if (view === "anime") return [source("anime", "/api/anime", 5, page, refreshSeed)];
  if (view === "home") {
    return [
      source("movie", "/api/movies", 1, page, refreshSeed),
      source("tv", "/api/tv", 1, page, refreshSeed),
      source("anime", "/api/anime", 1, page, refreshSeed),
      ...cartoonSources(page, 1, 1, refreshSeed)
    ];
  }
  return [];
}

export function readNewCatalogItems(payload) {
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.items)) return payload.data.items;
  return null;
}

export function getSavedKey(item, kind = item?._kind || item?.mediaType || "movie") {
  const id = kind === "movie"
    ? item?.imdbId
    : ["tv", "cartoon_movie", "cartoon_tv"].includes(kind)
      ? item?.tmdbId
      : item?.malId;
  return kind + ":" + String(id || "");
}

function catalogItemKey(item) {
  const key = getSavedKey(item);
  return key.endsWith(":") ? "" : key;
}

export function mergeCatalogItems(current, incoming) {
  const seen = new Set();
  const merged = [];

  // Keep existing order, but clean up any duplicate canonical IDs already in state.
  for (const item of current) {
    const key = catalogItemKey(item);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    merged.push(item);
  }

  for (const item of incoming) {
    const key = catalogItemKey(item);
    // Items without a canonical ID cannot be safely deduplicated. Preserve them
    // rather than treating every missing ID in a category as the same record.
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    merged.push(item);
  }

  return merged;
}

export function mergeFreshCatalogItems(current, incoming) {
  const currentKeys = new Set(current.map(catalogItemKey).filter(Boolean));
  const incomingByKey = new Map();
  const incomingOrder = [];

  for (const item of incoming) {
    const key = catalogItemKey(item);
    if (!key) continue;
    if (!incomingByKey.has(key)) incomingOrder.push(key);
    // Keep the last complete version if a response repeats the same ID.
    incomingByKey.set(key, item);
  }

  const fresh = incomingOrder
    .filter((key) => !currentKeys.has(key))
    .map((key) => incomingByKey.get(key));
  const updatedCurrent = current.map((item) => {
    const update = incomingByKey.get(catalogItemKey(item));
    return update ? { ...item, ...update } : item;
  });
  return [...fresh, ...updatedCurrent];
}

export async function fetchNewCatalogBatch({ view, kidsMode, page, signal, refreshSeed: suppliedRefreshSeed, fetchImpl = fetch, onSourceResult }) {
  // Keep a caller-provided seed stable across pages so pagination follows the
  // same shuffled catalogue. A new seed is generated for each fresh session.
  const refreshSeed = String(suppliedRefreshSeed || "").trim() ||
    globalThis.crypto?.randomUUID?.() ||
    (Date.now().toString(36) + "-" + Math.random().toString(36).slice(2));
  const sources = getNewCatalogSources(view, kidsMode, page, refreshSeed);
  const publish = (result, sourceIndex) => {
    try {
      onSourceResult?.({ ...result, sourceIndex });
    } catch {}
    return result;
  };
  const responses = await Promise.all(sources.map(async (catalogSource, sourceIndex) => {
    try {
      const response = await fetchImpl(catalogSource.path, {
        cache: "no-store",
        credentials: "same-origin",
        signal
      });
      if (response.url?.includes("/browser-check")) {
        return publish({
          source: catalogSource,
          items: [],
          hasMore: false,
          blockedByKidsMode: false,
          blockedByBrowser: true,
          error: "Browser verification is required to load this catalogue."
        }, sourceIndex);
      }
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        return publish({
          source: catalogSource,
          items: [],
          hasMore: false,
          blockedByKidsMode: payload?.code === "KIDS_MODE_ACTIVE",
          blockedByBrowser: false,
          error: catalogSource.kind + ": " + (payload?.error || "Request failed (" + response.status + ").")
        }, sourceIndex);
      }
      const items = readNewCatalogItems(payload);
      if (!items) throw new Error("The catalogue returned an invalid response.");
      const pagination = payload?.pagination || payload?.data?.pagination;
      const totalPages = Number(pagination?.totalPages);
      const hasMore = Number.isFinite(totalPages)
        ? page < totalPages
        : items.length >= catalogSource.limit;
      return publish({
        source: catalogSource,
        items: items.map((item) => ({ ...item, _kind: catalogSource.kind })),
        hasMore,
        blockedByKidsMode: false,
        blockedByBrowser: false,
        error: ""
      }, sourceIndex);
    } catch (error) {
      if (signal?.aborted) throw error;
      return publish({
        source: catalogSource,
        items: [],
        hasMore: false,
        blockedByKidsMode: false,
        blockedByBrowser: false,
        error: catalogSource.kind + ": " + (error?.message || "Could not load this catalogue.")
      }, sourceIndex);
    }
  }));
  return {
    items: responses.flatMap((result) => result.items),
    hasMore: responses.some((result) => result.hasMore),
    errors: responses.filter((result) => result.error).map((result) => result.error),
    blockedByKidsMode: responses.some((result) => result.blockedByKidsMode),
    blockedByBrowser: responses.some((result) => result.blockedByBrowser),
    failedSources: responses.filter((result) => result.error).length,
    sourceCount: sources.length
  };
}
