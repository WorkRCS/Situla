/**
 * Every visitor has the same playback access. Membership tiers and legacy
 * usage documents are intentionally not part of authorization.
 */
export const UNLIMITED_ACCESS_POLICY = Object.freeze({
  accessLevel: "unlimited",
  allowanceSeconds: null,
  cooldownSeconds: 0
});

export function getAccessPolicy() {
  return UNLIMITED_ACCESS_POLICY;
}

export function getAccessSnapshot(policy = UNLIMITED_ACCESS_POLICY) {
  return {
    allowed: true,
    accessLevel: "unlimited",
    allowanceSeconds: null,
    cooldownSeconds: 0,
    usedSeconds: 0,
    remainingSeconds: null,
    cooldownUntil: null,
    cooldownRemainingSeconds: 0
  };
}
