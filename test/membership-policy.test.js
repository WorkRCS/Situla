import test from "node:test";
import assert from "node:assert/strict";
import { UNLIMITED_WATCH_POLICY, getWatchPolicy, getAccessSnapshot } from "../src/membership-policy.js";

test("Guest, Free and legacy Premium accounts all receive the same unlimited playback policy", () => {
  const now = new Date("2026-12-17T00:00:00.000Z");
  const accounts = [
    null,
    { planId: "free" },
    { planId: "premium", membership: { status: "active", billingCycle: "monthly", expiresAt: "2027-01-01T00:00:00.000Z" } },
    { planId: "premium", membership: { status: "active", billingCycle: "yearly", expiresAt: "2025-01-01T00:00:00.000Z" } }
  ];
  for (const account of accounts) {
    assert.equal(getWatchPolicy(account, now), UNLIMITED_WATCH_POLICY);
  }
  assert.deepEqual(UNLIMITED_WATCH_POLICY, {
    planId: "unlimited",
    billingCycle: null,
    allowanceSeconds: null,
    cooldownSeconds: 0
  });
});

test("Legacy usage and cooldown records never limit playback", () => {
  const now = new Date("2026-12-17T00:00:00.000Z");
  const snapshot = getAccessSnapshot(
    getWatchPolicy({ planId: "free" }, now),
    { usedSeconds: 999999, cooldownUntil: new Date("2027-01-01T00:00:00.000Z") },
    now
  );
  assert.equal(snapshot.allowed, true);
  assert.equal(snapshot.planId, "unlimited");
  assert.equal(snapshot.allowanceSeconds, null);
  assert.equal(snapshot.remainingSeconds, null);
  assert.equal(snapshot.usedSeconds, 0);
  assert.equal(snapshot.cooldownUntil, null);
  assert.equal(snapshot.cooldownRemainingSeconds, 0);
});

test("Every account receives an unlimited access snapshot", () => {
  const guest = getAccessSnapshot(getWatchPolicy(null));
  const free = getAccessSnapshot(getWatchPolicy({ planId: "free" }));
  const premium = getAccessSnapshot(getWatchPolicy({ planId: "premium" }));
  assert.deepEqual(guest, free);
  assert.deepEqual(free, premium);
  assert.equal(guest.allowed, true);
  assert.equal(guest.remainingSeconds, null);
});
