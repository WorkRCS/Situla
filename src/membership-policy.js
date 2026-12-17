/**
 * Situla no longer gates playback by membership tier. Guests and registered
 * accounts receive the same unlimited playback access.
 *
 * Membership documents remain available for legacy account/audit records only;
 * they do not influence playback authorization or catalogue visibility.
 */
export const UNLIMITED_WATCH_POLICY = Object.freeze({
  planId: 'unlimited',
  billingCycle: null,
  allowanceSeconds: null,
  cooldownSeconds: 0
});

export function getWatchPolicy() {
  return UNLIMITED_WATCH_POLICY;
}

export function getAccessSnapshot(policy = UNLIMITED_WATCH_POLICY, state = {}, now = new Date()) {
  return {
    allowed: true,
    planId: 'unlimited',
    billingCycle: null,
    allowanceSeconds: null,
    cooldownSeconds: 0,
    usedSeconds: 0,
    remainingSeconds: null,
    cooldownUntil: null,
    cooldownRemainingSeconds: 0
  };
}
