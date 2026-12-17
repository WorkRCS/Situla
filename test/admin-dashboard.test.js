import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { memberFilter, onlineActivityFilter, clampPage } from "../src/admin-queries.js";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Admin user queries return every registered non-admin account without plan filters", () => {
  const all = memberFilter("all");
  assert.deepEqual(all, { role: { $ne: "admin" } });
  assert.deepEqual(memberFilter("free"), all);
  assert.deepEqual(memberFilter("premium"), all);
});

test("Admin list pages clamp stale and out-of-range pages safely", () => {
  assert.equal(clampPage(1, 1, 10), 1);
  assert.equal(clampPage(2, 1, 10), 1);
  assert.equal(clampPage(8, 25, 10), 3);
  assert.equal(clampPage(0, 25, 10), 1);
  assert.equal(clampPage(2, 0, 10), 1);
});

test("Online presence only counts active, unended and recent activity sessions", () => {
  const now = new Date("2026-11-12T10:00:00.000Z");
  const filter = onlineActivityFilter("guest", now, ["guest-one"]);
  assert.equal(filter.ownerType, "guest");
  assert.equal(filter.isActive, true);
  assert.equal(filter.endedAt, null);
  assert.equal(filter.lastSeenAt.$gte.toISOString(), "2026-11-12T09:58:00.000Z");
  assert.deepEqual(filter.ownerId.$in, ["guest-one"]);
  assert.equal(filter.expiresAt.$gt, now);
});

test("Admin record views use cards, safe pagination and plan-neutral account controls", async () => {
  const [dashboard, styles, api, tracker] = await Promise.all([
    read("../app/components/admin-dashboard.jsx"),
    read("../app/globals.css"),
    read("../src/admin.js"),
    read("../app/components/presence-tracker.jsx")
  ]);
  assert.match(dashboard, /className="admin-user-list"/);
  assert.match(dashboard, /admin-guest-record-list/);
  assert.match(dashboard, /admin-sales-record-list/);
  assert.match(dashboard, /admin-guest-card/);
  assert.match(dashboard, /admin-sales-card/);
  assert.doesNotMatch(dashboard, /<table className="admin-table"/);
  assert.match(dashboard, /listReady && !listLoading && rows\.length === 0/);
  assert.match(dashboard, /listAbortController\.current\?\.abort\(\)/);
  assert.match(dashboard, /admin-detail-view/);
  assert.match(dashboard, /suspendUser &&/);
  assert.match(dashboard, /PLAYBACK ACCESS/);
  assert.match(dashboard, /Unlimited/);
  assert.doesNotMatch(dashboard, /Premium|premium|planId|assignUser|durationMonths/);
  assert.match(api, /clampPage\(requestedPage, total, PAGE_SIZE\)/);
  assert.match(api, /clampPage\(requestedPage, activityTotal, PAGE_SIZE\)/);
  assert.match(api, /clampPage\(requestedActivityPage, activityCount, PAGE_SIZE\)/);
  assert.doesNotMatch(api, /MembershipEvent|isPremiumActive|users\/.*membership/);
  assert.match(styles, /\.admin-record-list\s*\{/);
  assert.match(styles, /\.admin-record-card\s*\{/);
  assert.match(styles, /\.admin-user-list\s*\{/);
  assert.match(styles, /\.admin-user-detail-summary\s*\{/);
  assert.match(tracker, /heartbeatRetryTimer/);
});
