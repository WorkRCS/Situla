/**
 * Every visitor has the same unlimited playback access. Authorization
 * does not depend on account or subscription state.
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
