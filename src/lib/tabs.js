import { hostOf, isGroupableUrl, parseUrl, registrableDomain } from "./domain.js";

export const TAB_GROUP_ID_NONE = -1;

/** Turns one chrome.tabs.Tab into the plain shape the pipeline works with. */
export function snapshotTab(tab) {
  const url = tab.url || tab.pendingUrl || "";
  const host = hostOf(url);
  const parsed = parseUrl(url);
  return {
    id: tab.id,
    windowId: tab.windowId,
    index: tab.index,
    title: tab.title || "",
    url,
    host,
    domain: registrableDomain(host),
    path: parsed?.pathname || "",
    pinned: Boolean(tab.pinned),
    groupId: typeof tab.groupId === "number" ? tab.groupId : TAB_GROUP_ID_NONE,
    active: Boolean(tab.active),
    groupable: isGroupableUrl(url),
  };
}

/** Turns chrome.tabs.Tab objects into the plain shape the pipeline works with. */
export async function snapshotWindow(windowId) {
  const tabs = await chrome.tabs.query({ windowId });
  return tabs.map(snapshotTab);
}

export function isTabGroupable(tab) {
  return Boolean(tab) && tab.id != null && tab.groupable !== false && isGroupableUrl(tab.url);
}
