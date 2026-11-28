/**
 * Pure gate for automatic organizing, kept out of background.js so it can be
 * tested without a browser.
 *
 * Two triggers share one gate:
 *   - normal window : must reach `auto.threshold` tabs
 *   - new window    : skips the tab count, organizes as soon as a couple of
 *                     tabs are waiting, so a freshly opened window is sorted
 *                     without having to grow to 15 tabs first
 */
export function shouldOrganize({
  tabCount = 0,
  pendingCount = 0,
  settings,
  isNewWindow = false,
  lastRunAt = 0,
  now = Date.now(),
} = {}) {
  const auto = settings?.auto;
  if (!auto?.enabled) return false;

  if (isNewWindow) {
    if (!auto.onNewWindow) return false;
  } else if (tabCount < auto.threshold) {
    return false;
  }

  // A brand-new window should not need the usual 3 tabs; two is enough to make
  // a group. An explicit lower value from the user still wins.
  const required = isNewWindow ? Math.min(Number(auto.minPendingTabs) || 1, 2) : auto.minPendingTabs;
  if (pendingCount < required) return false;

  const cooldownMs = Math.max(0, Number(auto.cooldownMinutes) || 0) * 60_000;
  if (now - lastRunAt < cooldownMs) return false;

  return true;
}
