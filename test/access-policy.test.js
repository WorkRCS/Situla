import test from "node:test";
import assert from "node:assert/strict";
import { UNLIMITED_ACCESS_POLICY, getAccessPolicy, getAccessSnapshot } from "../src/access-policy.js";

test("Guest, Free and legacy Premium accounts all receive the same unlimited playback policy", () => {
  const now = new Date("2026-12-17T00:00:00.000Z");
  const accounts = [
    null,
    { accessLevel: "free" },
    { accessLevel: "premium", membership: { status: "active", billingCycle: "monthly", expiresAt: "2027-01-01T00:00:00.000Z" } },
    { accessLevel: "premium", membership: { status: "active", billingCycle: "yearly", expiresAt: "2025-01-01T00:00:00.000Z" } }
  ];
  for (const account of accounts) {
    assert.equal(getAccessPolicy(account, now), UNLIMITED_ACCESS_POLICY);
  }
  assert.deepEqual(UNLIMITED_ACCESS_POLICY, {
    accessLevel: "unlimited",
    allowanceSeconds: null,
    cooldownSeconds: 0
  });
});

test("Legacy usage and cooldown records never limit playback", () => {
  const now = new Date("2026-12-17T00:00:00.000Z");
  const snapshot = getAccessSnapshot(
    getAccessPolicy({ accessLevel: "free" }, now),
    { usedSeconds: 999999, cooldownUntil: new Date("2027-01-01T00:00:00.000Z") },
    now
  );
  assert.equal(snapshot.allowed, true);
  assert.equal(snapshot.accessLevel, "unlimited");
  assert.equal(snapshot.allowanceSeconds, null);
  assert.equal(snapshot.remainingSeconds, null);
  assert.equal(snapshot.usedSeconds, 0);
  assert.equal(snapshot.cooldownUntil, null);
  assert.equal(snapshot.cooldownRemainingSeconds, 0);
});

test("Every account receives an unlimited access snapshot", () => {
  const guest = getAccessSnapshot(getAccessPolicy(null));
  const free = getAccessSnapshot(getAccessPolicy({ accessLevel: "free" }));
  const premium = getAccessSnapshot(getAccessPolicy({ accessLevel: "premium" }));
  assert.deepEqual(guest, free);
  assert.deepEqual(free, premium);
  assert.equal(guest.allowed, true);
  assert.equal(guest.remainingSeconds, null);
});
