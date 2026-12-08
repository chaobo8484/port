import { getSettings } from "./lib/settings.js";
import { classifyTabs, organizeWindow } from "./lib/organize.js";
import { dissolveManagedGroups, isOurGroup, releaseTabs } from "./lib/grouping.js";
import { isGroupableUrl } from "./lib/domain.js";
import { describeModel, isDeviceBaseUrl, llmConfigured } from "./lib/providers.js";
import { shouldOrganize } from "./lib/auto.js";
import { TAB_GROUP_ID_NONE } from "./lib/tabs.js";

const DEBOUNCE_MS = 2500;
/** New tabs are gathered for this long, then classified in one request. */
const TAB_BATCH_DELAY_MS = 1200;
const TAB_BATCH_MAX = 8;
/** More than this many tabs in a moment is a session restore, not a click. */
const CLASSIFY_BURST_WINDOW_MS = 1500;
const CLASSIFY_BURST_LIMIT = 4;
/** Restored windows must settle before anything is allowed to regroup them. */
const STARTUP_GRACE_MS = 15000;
/** After a dissolve, a restored window is left alone for this long. */
const RESTORED_QUIET_MS = 60000;
/** Chrome restores tabs over several seconds; sweep for a while. */
const SWEEP_DELAYS = [0, 1500, 4000, 8000, 15000, 25000];
const AUTO_STATE_KEY = "autoState";
const NEW_WINDOWS_KEY = "newWindows";
/** Set when the last normal window closes, consumed by the next window that opens. */
const PENDING_RESET_KEY = "pendingGroupReset";
/** Titles from older versions of this extension; still dissolved after a rename. */
const LEGACY_GROUP_TITLES = ["阅读社区", "AI 工具"];

const timers = new Map();
/** Windows currently being organized; a slow run must not block other windows. */
const busyWindows = new Set();

/** Pending per-tab classifications, flushed together. */
const pendingTabIds = new Set();
let tabFlushTimer = null;
let tabFlushStartedAt = 0;
let recentClassifyAt = [];
let startupGraceUntil = 0;
let startupRestoreUntil = 0;

/** Windows whose restored groups were just dissolved: leave them alone. */
const restoredUntil = new Map();

function markRestored(windowId) {
  if (windowId == null) return;
  restoredUntil.set(windowId, Date.now() + RESTORED_QUIET_MS);
}

function isRestoredQuiet(windowId) {
  const until = restoredUntil.get(windowId) ?? 0;
  return Date.now() < until;
}
const groupChecks = new Map();

function inStartupGrace() {
  return Date.now() < startupGraceUntil;
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.tabs.create({ url: chrome.runtime.getURL("src/options/options.html?firstRun=1") });
  }
});

/**
 * Grouping is a per-session arrangement. Chrome restores tab groups with the
 * session, so on startup the groups this extension created last time are
 * dissolved before anything else touches the window.
 */
chrome.runtime.onStartup.addListener(() => {
  startupGraceUntil = Date.now() + STARTUP_GRACE_MS;
  startupRestoreUntil = Date.now() + STARTUP_GRACE_MS + 15000;
  chrome.storage.local.remove(PENDING_RESET_KEY).catch(() => {});
  scheduleDissolveSweeps({ skipOurs: true });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "ORGANIZE") {
    runOrganize(message)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: String(error?.message || error) }));
    return true;
  }
  if (message?.type === "GET_STATUS") {
    getStatus(message.windowId)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: String(error?.message || error) }));
    return true;
  }
  if (message?.type === "DISSOLVE") {
    dissolveRestoredGroups({ skipOurs: false, force: true })
      .then((released) => sendResponse({ ok: true, released }))
      .catch((error) => sendResponse({ ok: false, error: String(error?.message || error) }));
    return true;
  }
  return undefined;
});

async function currentWindowId(windowId) {
  if (windowId != null) return windowId;
  const win = await chrome.windows.getLastFocused({ populate: false });
  return win.id;
}

async function runOrganize({ windowId, dryRun, trigger, force, mode }) {
  const target = await currentWindowId(windowId);
  const resolvedTrigger = trigger || "manual";
  const report = await organizeWindow({
    windowId: target,
    dryRun: Boolean(dryRun),
    trigger: resolvedTrigger,
    // An explicit click means "整理全部", not "顺手补几个".
    force: force ?? resolvedTrigger !== "auto",
    mode,
  });
  return { ok: true, ...report };
}

async function getStatus(windowId) {
  const settings = await getSettings();
  const target = await currentWindowId(windowId);
  const tabs = await chrome.tabs.query({ windowId: target });
  const groups = await chrome.tabGroups.query({ windowId: target });
  const model = describeModel(settings.llm.baseUrl, settings.llm.model);
  const pending = tabs.filter(
    (tab) =>
      !tab.pinned &&
      tab.groupId === TAB_GROUP_ID_NONE &&
      isGroupableUrl(tab.url || tab.pendingUrl || ""),
  );

  return {
    ok: true,
    windowId: target,
    tabCount: tabs.length,
    groupCount: groups.length,
    pendingCount: pending.length,
    autoEnabled: Boolean(settings.auto.enabled),
    autoThreshold: settings.auto.threshold,
    autoOnNewWindow: Boolean(settings.auto.onNewWindow),
    autoOnNewTab: Boolean(settings.auto.onNewTab),
    llmReady: llmConfigured(settings.llm),
    llmDevice: isDeviceBaseUrl(settings.llm.baseUrl),
    llmModel: model.model,
    llmProvider: model.provider,
    categoryCount: settings.categories.length,
    mode: settings.mode,
  };
}

/* ------------------------------ auto mode ------------------------------ */

function scheduleDissolveSweeps({ skipOurs = true, windowId = null } = {}) {
  for (const delay of SWEEP_DELAYS) {
    setTimeout(() => {
      dissolveRestoredGroups({ windowId, skipOurs }).catch(() => {});
    }, delay);
  }
}

async function dissolveRestoredGroups({ windowId = null, skipOurs = true, force = false } = {}) {
  const settings = await getSettings();
  if (!force && settings.behavior.dissolveOnStartup === false) return 0;
  // Groups this session created (a manual run right after startup) stay put.
  const released = await dissolveManagedGroups(settings.categories, {
    windowId,
    skipOurs,
    extraTitles: LEGACY_GROUP_TITLES,
  });
  if (released) {
    console.info(`[Port] released ${released} tabs from the previous session's groups`);
    if (windowId != null) {
      markRestored(windowId);
    } else {
      const windows = await chrome.windows.getAll({ windowTypes: ["normal"] }).catch(() => []);
      for (const win of windows) markRestored(win.id);
    }
  }
  return released;
}

async function consumePendingReset() {
  try {
    const stored = await chrome.storage.local.get(PENDING_RESET_KEY);
    if (!stored[PENDING_RESET_KEY]) return false;
    await chrome.storage.local.remove(PENDING_RESET_KEY);
    return true;
  } catch {
    return false;
  }
}

function scheduleAutoCheck(windowId) {
  if (windowId == null) return;
  if (inStartupGrace()) return;
  const existing = timers.get(windowId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    timers.delete(windowId);
    autoCheck(windowId).catch((error) => console.warn("[Port] auto check failed", error));
  }, DEBOUNCE_MS);
  timers.set(windowId, timer);
}

async function markNewWindow(windowId, on) {
  const stored = await chrome.storage.session.get(NEW_WINDOWS_KEY);
  const list = new Set(stored[NEW_WINDOWS_KEY] ?? []);
  if (on) list.add(windowId);
  else list.delete(windowId);
  await chrome.storage.session.set({ [NEW_WINDOWS_KEY]: [...list] });
}

async function isNewWindow(windowId) {
  const stored = await chrome.storage.session.get(NEW_WINDOWS_KEY);
  return (stored[NEW_WINDOWS_KEY] ?? []).includes(windowId);
}

async function autoCheck(windowId) {
  if (windowId == null || busyWindows.has(windowId)) return;
  // A restored window is left alone for a while: dissolving its groups and
  // re-grouping them two seconds later looks exactly like "the groups came back".
  if (isRestoredQuiet(windowId)) return;

  const settings = await getSettings();
  if (!settings.auto.enabled) return;

  const tabs = await chrome.tabs.query({ windowId });
  if (!tabs.length) return;

  const pending = tabs.filter(
    (tab) =>
      !tab.pinned &&
      tab.groupId === TAB_GROUP_ID_NONE &&
      isGroupableUrl(tab.url || tab.pendingUrl || ""),
  );

  const stored = await chrome.storage.session.get(AUTO_STATE_KEY);
  const autoState = stored[AUTO_STATE_KEY] ?? {};
  const newWindow = await isNewWindow(windowId);

  const allowed = shouldOrganize({
    tabCount: tabs.length,
    pendingCount: pending.length,
    settings,
    isNewWindow: newWindow,
    lastRunAt: autoState[windowId] ?? 0,
  });
  if (!allowed) return;

  busyWindows.add(windowId);
  try {
    await organizeWindow({ windowId, dryRun: false, trigger: "auto" });
    // The window has had its first pass; from now on the normal threshold applies.
    await markNewWindow(windowId, false);
  } finally {
    busyWindows.delete(windowId);
    // Cool down even on failure so a broken API key cannot hammer the endpoint.
    await chrome.storage.session.set({
      [AUTO_STATE_KEY]: { ...autoState, [windowId]: Date.now() },
    });
  }
}

chrome.tabs.onCreated.addListener((tab) => scheduleAutoCheck(tab.windowId));
chrome.tabs.onAttached.addListener((_tabId, info) => scheduleAutoCheck(info.newWindowId));
chrome.windows.onCreated.addListener(async (win) => {
  if (win?.type && win.type !== "normal") return;
  if (win?.id == null) return;
  // Restored windows are not "new windows"; do not immediately re-group them.
  if (inStartupGrace()) return;
  if (Date.now() < startupRestoreUntil) {
    markRestored(win.id);
    return;
  }

  // The browser was "closed" but kept running in the background: the previous
  // window comes back with its groups. Treat it as a fresh session.
  if (await consumePendingReset()) {
    markRestored(win.id);
    // The window is still empty at this instant; keep sweeping as it fills.
    scheduleDissolveSweeps({ skipOurs: false, windowId: win.id });
    return;
  }

  markNewWindow(win.id, true)
    .then(() => scheduleAutoCheck(win.id))
    .catch((error) => console.warn("[Port] new window tracking failed", error));
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  const timer = timers.get(windowId);
  if (timer) clearTimeout(timer);
  timers.delete(windowId);
  markNewWindow(windowId, false).catch(() => {});

  try {
    const remaining = await chrome.windows.getAll({ windowTypes: ["normal"] });
    const others = remaining.filter((item) => item.id !== windowId);
    // Last window gone: the next one that appears is a new session.
    if (!others.length) await chrome.storage.local.set({ [PENDING_RESET_KEY]: true });
  } catch {
    /* ignore */
  }
});

/* ------------------------- new tab classification ------------------------ */

function scheduleTabClassify(tabId) {
  if (tabId == null) return;
  if (inStartupGrace()) return;

  const now = Date.now();
  recentClassifyAt = recentClassifyAt.filter((at) => now - at < CLASSIFY_BURST_WINDOW_MS);
  if (recentClassifyAt.length >= CLASSIFY_BURST_LIMIT) {
    // Restoring a session or "open all links" is not someone opening a tab;
    // one model call per tab would burn a free tier in seconds.
    return;
  }
  recentClassifyAt.push(now);

  // Collect a burst of new tabs and classify them in a single request, but
  // never let a page that keeps rewriting its title postpone the batch forever.
  const now2 = Date.now();
  if (!tabFlushStartedAt) tabFlushStartedAt = now2;
  const wait = TAB_BATCH_DELAY_MS - (now2 - tabFlushStartedAt);
  pendingTabIds.add(tabId);
  clearTimeout(tabFlushTimer);

  if (wait <= 0) {
    void flushTabBatch();
    return;
  }
  tabFlushTimer = setTimeout(() => void flushTabBatch(), wait);
}

async function flushTabBatch() {
  tabFlushTimer = null;
  tabFlushStartedAt = 0;
  if (!pendingTabIds.size) return;

  const tabIds = [...pendingTabIds].slice(0, TAB_BATCH_MAX);
  for (const id of tabIds) pendingTabIds.delete(id);
  if (pendingTabIds.size) tabFlushTimer = setTimeout(() => void flushTabBatch(), 200);

  try {
    await classifyTabs({ tabIds, trigger: "new-tab" });
  } catch (error) {
    console.warn("[Port] new tab classification failed", error);
  }
}

// A tab's title only exists once it has loaded, so wait for the update event
// instead of classifying the blank "New Tab" page.
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete" && changeInfo.title === undefined && changeInfo.url === undefined) {
    return;
  }
  if (!tab?.url) return;
  scheduleTabClassify(tabId);
});

chrome.tabs.onCreated.addListener((tab) => {
  if (tab?.id != null && tab.pendingUrl) scheduleTabClassify(tab.id);
});

/* ----------------------- restored group cleanup ------------------------ */

/**
 * Chrome restores a session after `onStartup` has already fired, sometimes
 * seconds later and sometimes one window at a time. Instead of guessing when,
 * watch the groups themselves: anything with a category title that we did not
 * create in this session came back from the previous one.
 */
function scheduleGroupCheck(groupId, attempt = 0) {
  if (groupId == null) return;
  const existing = groupChecks.get(groupId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    groupChecks.delete(groupId);
    checkRestoredGroup(groupId, attempt).catch(() => {});
  }, 400);
  groupChecks.set(groupId, timer);
}

async function checkRestoredGroup(groupId, attempt) {
  if (await isOurGroup(groupId)) return;

  const settings = await getSettings();
  if (settings.behavior.dissolveOnStartup === false) return;

  let group;
  try {
    group = await chrome.tabGroups.get(groupId);
  } catch {
    return;
  }

  const managed = new Set([
    ...settings.categories.map((cat) => cat.name).filter(Boolean),
    ...LEGACY_GROUP_TITLES,
  ]);
  if (!managed.has(group?.title || "")) {
    // A restored group can receive its title a moment after being created.
    if (attempt < 3) scheduleGroupCheck(groupId, attempt + 1);
    return;
  }

  const tabs = await chrome.tabs.query({ groupId });
  const tabIds = tabs.map((tab) => tab.id).filter((id) => Number.isInteger(id));
  if (!tabIds.length) {
    // Still empty: the session is restoring the members.
    if (attempt < 5) scheduleGroupCheck(groupId, attempt + 1);
    return;
  }

  const released = await releaseTabs(tabIds);
  if (released && group.windowId != null) markRestored(group.windowId);
  if (released) {
    console.info(`[Port] dissolved a group restored from the last session`);
  }
}

chrome.tabGroups.onCreated.addListener((group) => scheduleGroupCheck(group?.id));
// No onUpdated listener on purpose: collapsing or renaming a group is the user
// touching their own (or our) group, not a restored one appearing.
