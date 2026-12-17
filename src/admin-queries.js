const ONLINE_WINDOW_MS = 2 * 60 * 1000;

/** All non-admin accounts share the same access; no plan segment is applied. */
export function memberFilter() {
  return { role: { $ne: 'admin' } };
}

export function onlineActivityFilter(ownerType, now = new Date(), ownerIds) {
  const filter = {
    ownerType,
    isActive: true,
    endedAt: null,
    lastSeenAt: { $gte: new Date(now.getTime() - ONLINE_WINDOW_MS) },
    expiresAt: { $gt: now }
  };
  if (Array.isArray(ownerIds)) filter.ownerId = { $in: ownerIds };
  return filter;
}

export function clampPage(requestedPage, total, pageSize = 10) {
  const safePageSize = Number.isSafeInteger(pageSize) && pageSize > 0 ? pageSize : 10;
  const safeTotal = Number.isFinite(Number(total)) ? Math.max(0, Number(total)) : 0;
  const lastPage = Math.max(1, Math.ceil(safeTotal / safePageSize));
  const safeRequestedPage = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  return Math.min(safeRequestedPage, lastPage);
}
