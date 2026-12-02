/**
 * Removes storage keys left by the old site's removed features
 * (device locks, fingerprints, "remember this device" PIN skip).
 */
const LEGACY_PREFIXES = ["device_", "deviceFingerprint", "device-lock", "remember_device", "pinSkip", "pf_device"];

export function clearLegacyDeviceData() {
  try {
    for (const store of [window.localStorage, window.sessionStorage]) {
      const doomed: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (key && LEGACY_PREFIXES.some((p) => key.startsWith(p))) doomed.push(key);
      }
      doomed.forEach((key) => store.removeItem(key));
    }
  } catch {
    // Storage can be blocked (private mode); nothing to clean then.
  }
}
