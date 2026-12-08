/**
 * Groups created in this session. Chrome gives restored groups new ids, so a
 * group that is not in here came back from the previous session.
 *
 * Kept in `storage.session`: it survives the service worker being recycled
 * mid-session but is wiped when the browser restarts, which is exactly the
 * lifetime we want.
 */
const OUR_GROUPS_KEY = "ourGroups";
const MAX_TRACKED_GROUPS = 200;
let ourGroups = null;

async function loadOurGroups() {
  if (ourGroups) return ourGroups;
  try {
    const stored = await chrome.storage.session.get(OUR_GROUPS_KEY);
    ourGroups = new Set(Array.isArray(stored?.[OUR_GROUPS_KEY]) ? stored[OUR_GROUPS_KEY] : []);
  } catch {
    ourGroups = new Set();
  }
  return ourGroups;
}

export async function markOurGroup(groupId) {
  if (groupId == null) return;
  const tracked = await loadOurGroups();
  if (tracked.size >= MAX_TRACKED_GROUPS) tracked.clear();
  tracked.add(groupId);
  try {
    await chrome.storage.session.set({ [OUR_GROUPS_KEY]: [...tracked] });
  } catch {
    // Session storage is a convenience; the in-memory set still works.
  }
}

export async function isOurGroup(groupId) {
  const tracked = await loadOurGroups();
  return tracked.has(groupId);
}

/**
 * Writes a plan into native tab groups.
 * `plan` is [{ categoryId, name, color, tabIds, tabs }], where `tabs` carries
 * the current groupId of each tab so already-correct tabs are left untouched.
 * Existing groups with the same title in the window are reused.
 */
export async function applyPlan(windowId, plan, behavior) {
  const existing = await chrome.tabGroups.query({ windowId });
  const groupIdByTitle = new Map();
  const titleByGroupId = new Map();
  for (const group of existing) {
    if (!group.title) continue;
    groupIdByTitle.set(group.title, group.id);
    titleByGroupId.set(group.id, group.title);
  }

  const applied = [];

  for (const entry of plan) {
    const targetId = groupIdByTitle.get(entry.name);

    // Only move tabs that are not already sitting in the right group, so a
    // repeat click never reshuffles a window that is already tidy.
    const pending = entry.tabs
      .filter((tab) => titleByGroupId.get(tab.groupId) !== entry.name)
      .map((tab) => tab.id)
      .filter((id) => Number.isInteger(id));

    if (targetId != null && pending.length === 0) {
      await markOurGroup(targetId);
      applied.push({
        categoryId: entry.categoryId,
        name: entry.name,
        groupId: targetId,
        created: false,
        count: entry.tabs.length,
        moved: 0,
        unchanged: true,
      });
      continue;
    }

    if (!pending.length) continue;

    let groupId = targetId;
    let created = false;

    try {
      if (groupId != null) {
        await chrome.tabs.group({ tabIds: pending, groupId });
      } else {
        groupId = await chrome.tabs.group({ tabIds: pending, createProperties: { windowId } });
        created = true;
        groupIdByTitle.set(entry.name, groupId);
        titleByGroupId.set(groupId, entry.name);
      }

      await markOurGroup(groupId);

      const update = { title: entry.name, color: entry.color };
      // Never expand a group the user collapsed themselves, unless asked to.
      if (created || behavior?.collapseGroups) {
        update.collapsed = Boolean(behavior?.collapseGroups);
      }
      await chrome.tabGroups.update(groupId, update);

      applied.push({
        categoryId: entry.categoryId,
        name: entry.name,
        groupId,
        created,
        count: entry.tabs.length,
        moved: pending.length,
      });
    } catch (error) {
      applied.push({
        categoryId: entry.categoryId,
        name: entry.name,
        groupId: groupId ?? null,
        created,
        count: entry.tabs.length,
        moved: 0,
        error: String(error?.message || error),
      });
    }
  }

  return applied;
}

/**
 * Puts one tab into the group named after `category`, creating it when the mode
 * allows it. Used by the "classify a new tab immediately" path, which must not
 * reshuffle the rest of the window.
 */
export async function placeTab(windowId, category, tabId, { create }) {
  const groups = await chrome.tabGroups.query({ windowId });
  const existing = groups.find((group) => (group.title || "") === category.name);

  if (existing) {
    await chrome.tabs.group({ tabIds: [tabId], groupId: existing.id });
    await markOurGroup(existing.id);
    return { groupId: existing.id, created: false };
  }

  if (!create) return null;

  const groupId = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId } });
  await markOurGroup(groupId);
  await chrome.tabGroups.update(groupId, { title: category.name, color: category.color });
  return { groupId, created: true };
}

/**
 * Returns tabs to the strip, dissolving category groups that the current mode
 * would not create. Chrome deletes a group once its last tab leaves it.
 */
export async function releaseTabs(tabIds) {
  if (!tabIds?.length) return 0;
  try {
    await chrome.tabs.ungroup(tabIds);
    return tabIds.length;
  } catch {
    // A group may have been closed between snapshot and apply.
    return 0;
  }
}

/**
 * Removes every category group, returning its tabs to the strip. Used at
 * browser startup: the grouping is a per-session arrangement, so a restored
 * session should not come back pre-sorted. Groups with other titles (the user's
 * own) are untouched.
 */
export async function dissolveManagedGroups(
  categories,
  { windowId = null, skipOurs = false, extraTitles = [] } = {},
) {
  const managed = new Set([
    ...(categories ?? []).map((cat) => cat.name).filter(Boolean),
    ...extraTitles,
  ]);
  if (!managed.size) return 0;

  const groups = await chrome.tabGroups.query(windowId == null ? {} : { windowId });
  let released = 0;

  for (const group of groups) {
    if (!managed.has(group.title || "")) continue;
    if (skipOurs && (await isOurGroup(group.id))) continue;
    const tabs = await chrome.tabs.query({ groupId: group.id });
    const ids = tabs.map((tab) => tab.id).filter((id) => Number.isInteger(id));
    if (ids.length) released += await releaseTabs(ids);
  }

  return released;
}
/** Groups the window currently holds, keyed by title. Used for reporting. */
export async function listGroups(windowId) {
  const groups = await chrome.tabGroups.query({ windowId });
  return groups.map((group) => ({
    id: group.id,
    title: group.title || "(未命名)",
    color: group.color,
    collapsed: group.collapsed,
    windowId: group.windowId,
  }));
}
