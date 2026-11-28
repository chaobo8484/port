import { fallbackCategory, getSettings, MODES, resolveMode, saveSettings } from "./settings.js";
import { isTabGroupable, snapshotTab, snapshotWindow, TAB_GROUP_ID_NONE } from "./tabs.js";
import { pathSegment } from "./domain.js";
import { classifyByRules } from "./rules.js";
import { classifyBatch } from "./llm.js";
import { cacheKeyFor, getCached, setCachedMany } from "./cache.js";
import { applyPlan, placeTab, releaseTabs } from "./grouping.js";
import { chunk } from "./util.js";
import { llmConfigured } from "./providers.js";

const DEFAULT_LLM_BATCH_SIZE = 30;
const MAX_LEARNED_DOMAINS = 400;

/**
 * A permanent rule for a site the model had to judge: the host, or the host
 * plus the first path segment when there is one. "example.com/foo" is precise
 * enough for a site with several sections, and it is the same key the cache
 * uses, so the two never disagree.
 */
function learnKeyFor(tab) {
  const host = String(tab.host || "").toLowerCase().replace(/^www\./, "");
  if (!host) return "";
  const segment = pathSegment(tab.url);
  return segment ? `${host}/${segment}` : host;
}

/**
 * Turns model answers into rules, so the next run for the same site is handled
 * locally. Only real categories are learned — never 「其他」 — and a host that
 * another category already claims is left alone.
 */
async function learnDomains({ categories, decisions, tabs, fallback }) {
  const known = new Set();
  const ruledDomains = [];
  for (const category of categories) {
    for (const entry of category.domains ?? []) {
      const value = String(entry).toLowerCase();
      known.add(value);
      const hostPart = value.split("/")[0];
      if (hostPart) ruledDomains.push(hostPart);
    }
  }

  const additions = new Map(); // categoryId -> Set(rule)
  for (const tab of tabs) {
    const decision = decisions.get(tab.id);
    // Both fresh answers and cache hits came from the model; neither should be
    // re-asked once the rule exists.
    if (!decision || (decision.source !== "llm" && decision.source !== "cache")) continue;
    if (decision.categoryId === fallback.id) continue;

    const entry = learnKeyFor(tab);
    if (!entry || known.has(entry)) continue;

    // Do not claim a domain another category already owns — in either
    // direction: "google.com" would shadow "mail.google.com", and learning
    // "mail.google.com" when "google.com" is taken is pointless.
    const host = entry.split("/")[0];
    if (ruledDomains.some((rule) => rule === host || rule.endsWith(`.${host}`) || host.endsWith(`.${rule}`))) {
      continue;
    }

    if (!additions.has(decision.categoryId)) additions.set(decision.categoryId, new Set());
    additions.get(decision.categoryId).add(entry);
    known.add(entry);
    ruledDomains.push(host);
  }

  if (!additions.size) return 0;

  let learned = 0;
  const next = categories.map((category) => {
    const extra = additions.get(category.id);
    if (!extra?.size) return category;
    learned += extra.size;
    const domains = [...new Set([...(category.domains ?? []), ...extra])].slice(0, MAX_LEARNED_DOMAINS);
    return { ...category, domains };
  });

  await saveSettings({ categories: next });
  return learned;
}

function skip(tab, reason) {
  return { id: tab.id, title: tab.title, domain: tab.domain, reason };
}

/**
 * The whole pipeline: snapshot → rules → (cache → LLM) → group.
 *
 * `dryRun` returns the plan without touching any tab group.
 * `force` is what an explicit "整理当前窗口" click means: also re-examine tabs
 * that are already in a group. Auto mode stays conservative so it never fights
 * the user.
 * `mode` is "quick" (local rules only, leave what it cannot place) or
 * "detail" (rules + model, group even single tabs).
 */
export async function organizeWindow({
  windowId,
  dryRun = false,
  trigger = "manual",
  force = false,
  mode,
} = {}) {
  const startedAt = Date.now();
  const settings = await getSettings();
  const activeMode = MODES[mode] ?? resolveMode(settings);
  const { behavior, categories, rules, llm } = settings;
  const fallback = fallbackCategory(categories);

  const onlyUngrouped = force ? false : Boolean(behavior.onlyUngrouped);
  const minGroupSize = activeMode.minGroupSize;
  // Detail mode uses smaller batches: fewer tabs per prompt means the model
  // actually reads each one instead of skimming.
  const batchSize = Math.max(1, Number(activeMode.batchSize) || DEFAULT_LLM_BATCH_SIZE);

  const tabs = await snapshotWindow(windowId);
  const candidates = [];
  const skipped = [];
  const skippedByReason = { pinned: 0, internal: 0, grouped: 0 };

  for (const tab of tabs) {
    if (tab.id == null) continue;
    if (behavior.skipPinned && tab.pinned) {
      skipped.push(skip(tab, "固定标签页"));
      skippedByReason.pinned += 1;
      continue;
    }
    if (!isTabGroupable(tab)) {
      skipped.push(skip(tab, "浏览器内部页面"));
      skippedByReason.internal += 1;
      continue;
    }
    if (onlyUngrouped && tab.groupId !== TAB_GROUP_ID_NONE) {
      skipped.push(skip(tab, "已在分组中"));
      skippedByReason.grouped += 1;
      continue;
    }
    candidates.push(tab);
  }

  const decisions = new Map(); // tabId -> { categoryId, source }
  const ambiguous = [];
  const leftAlone = [];

  // Layer 1 — deterministic rules, always on.
  for (const tab of candidates) {
    const result = classifyByRules(tab, categories, rules);
    if (result.confident && result.categoryId) {
      decisions.set(tab.id, { categoryId: result.categoryId, source: "rule", score: result.score });
    } else {
      ambiguous.push(tab);
    }
  }

  let llmError = null;
  let llmBatches = 0;
  let llmMs = 0;

  if (activeMode.useLlm) {
    // Layer 2 — cache of previous model answers.
    const pendingLlm = [];
    const knownIds = new Set(categories.map((cat) => cat.id));
    // Re-asking on every click is the most expensive habit; opt-in only.
    const skipCache = force && behavior.refreshOnManual;
    for (const tab of ambiguous) {
      const cached = skipCache ? null : await getCached(cacheKeyFor(tab));
      // A cached 「其他」 is a coin flip from an old run, not an answer: ask again.
      if (cached && cached !== fallback.id && knownIds.has(cached)) {
        decisions.set(tab.id, { categoryId: cached, source: "cache" });
      } else {
        pendingLlm.push(tab);
      }
    }

    // Layer 3 — the model for whatever is still unclear.
    if (pendingLlm.length && llmConfigured(llm)) {
      const unsure = [];
      for (const batch of chunk(pendingLlm, batchSize)) {
        const startedLlm = Date.now();
        try {
          const result = await classifyBatch(batch, categories, llm, {
            thresholds: rules,
            strictPass: false,
          });
          llmBatches += 1;

          const writes = [];
          for (const [tabId, categoryId] of result) {
            decisions.set(tabId, { categoryId, source: "llm" });
            const tab = batch.find((item) => item.id === tabId);
            // Never pin a guess to a domain for two weeks.
            if (tab && categoryId !== fallback.id) writes.push([cacheKeyFor(tab), categoryId]);
          }
          if (writes.length) await setCachedMany(writes);

          // Anything the model could not place is re-asked once for the window.
          for (const tab of batch) {
            if (!result.has(tab.id) || result.get(tab.id) === fallback.id) unsure.push(tab);
          }
        } catch (error) {
          llmError = error?.message || String(error);
          break;
        } finally {
          llmMs += Date.now() - startedLlm;
        }
      }

      // One strict second opinion for the whole window instead of one per batch.
      for (const batch of chunk(unsure.slice(0, 24), 12)) {
        const startedStrict = Date.now();
        try {
          const result = await classifyBatch(batch, categories, llm, {
            thresholds: rules,
            strict: true,
          });
          llmBatches += 1;

          const writes = [];
          for (const [tabId, categoryId] of result) {
            const current = decisions.get(tabId);
            if (current && current.categoryId !== fallback.id) continue;
            decisions.set(tabId, { categoryId, source: "llm" });
            const tab = batch.find((item) => item.id === tabId);
            if (tab && categoryId !== fallback.id) writes.push([cacheKeyFor(tab), categoryId]);
          }
          if (writes.length) await setCachedMany(writes);
        } catch {
          // Keep the first answer.
        } finally {
          llmMs += Date.now() - startedStrict;
        }
      }
    }

    // Layer 4 — whatever is left goes to the fallback bucket.
    for (const tab of pendingLlm) {
      if (decisions.has(tab.id)) continue;
      if (activeMode.useFallback) {
        decisions.set(tab.id, { categoryId: fallback.id, source: "fallback" });
      } else {
        leftAlone.push(skip(tab, "拿不准，留在原地"));
      }
    }
  } else {
    // Quick mode: no cache, no model. Anything the rules cannot place stays put.
    for (const tab of ambiguous) {
      leftAlone.push(skip(tab, "拿不准，留在原地"));
    }
  }

  // Model answers become rules, so these sites never need the model again.
  let learned = 0;
  if (!dryRun && behavior.learnDomains !== false && activeMode.useLlm) {
    learned = await learnDomains({ categories, decisions, tabs: candidates, fallback }).catch(
      () => 0,
    );
  }

  const counts = { rule: 0, cache: 0, llm: 0, fallback: 0 };
  for (const decision of decisions.values()) {
    counts[decision.source] = (counts[decision.source] || 0) + 1;
  }

  // Build the plan, bucketed by category.
  const buckets = new Map();
  for (const tab of candidates) {
    const decision = decisions.get(tab.id);
    if (!decision) continue;
    if (!buckets.has(decision.categoryId)) buckets.set(decision.categoryId, []);
    buckets.get(decision.categoryId).push({ tab, source: decision.source });
  }

  const plan = [];
  const ungrouped = [];
  for (const [categoryId, items] of buckets) {
    const category = categories.find((cat) => cat.id === categoryId) ?? fallback;
    if (items.length < minGroupSize) {
      for (const item of items) {
        ungrouped.push(skip(item.tab, `「${category.name}」数量不足 ${minGroupSize} 个`));
      }
      continue;
    }
    plan.push({
      categoryId,
      name: category.name,
      color: category.color,
      tabIds: items.map((item) => item.tab.id),
      tabs: items.map((item) => ({
        id: item.tab.id,
        title: item.tab.title,
        domain: item.tab.domain,
        source: item.source,
        groupId: item.tab.groupId,
      })),
    });
  }
  plan.sort((a, b) => b.tabIds.length - a.tabIds.length);

  // A manual run means "restore this mode's layout": tabs the mode would not
  // group are pulled out of category groups left behind by the other mode.
  const plannedIds = new Set(plan.flatMap((entry) => entry.tabIds));
  let staleIds = [];
  if (force && !dryRun) {
    const managedTitles = new Set(categories.map((cat) => cat.name));
    const groupTitle = new Map();
    for (const group of await chrome.tabGroups.query({ windowId })) {
      groupTitle.set(group.id, group.title || "");
    }
    staleIds = candidates
      .filter((tab) => !plannedIds.has(tab.id))
      .filter((tab) => tab.groupId !== TAB_GROUP_ID_NONE)
      .filter((tab) => managedTitles.has(groupTitle.get(tab.groupId) ?? ""))
      .map((tab) => tab.id);
  }

  let applied = [];
  if (!dryRun && plan.length) {
    applied = await applyPlan(windowId, plan, behavior);
  }
  const dissolved = dryRun ? 0 : await releaseTabs(staleIds);

  let hint = null;
  if (!tabs.length) hint = "no-tabs";
  else if (!candidates.length) {
    hint = skippedByReason.grouped > 0 ? "all-grouped" : "nothing-groupable";
  } else if (!plan.length) {
    hint = leftAlone.length ? "quick-unmatched" : "below-min-size";
  }

  return {
    windowId,
    dryRun,
    trigger,
    force,
    mode: activeMode.id,
    modeLabel: activeMode.label,
    durationMs: Date.now() - startedAt,
    totalTabs: tabs.length,
    considered: candidates.length,
    skippedCount: skipped.length,
    skipped: skipped.slice(0, 40),
    skippedByReason,
    counts,
    llmBatches,
    llmMs,
    learned,
    llmError,
    minGroupSize,
    dissolved,
    hint,
    plan: plan.map((entry) => ({
      categoryId: entry.categoryId,
      name: entry.name,
      color: entry.color,
      count: entry.tabIds.length,
      tabs: entry.tabs.slice(0, 60),
    })),
    applied,
    ungrouped,
    leftAlone,
  };
}

/**
 * Classifies a handful of freshly opened tabs in ONE model request and drops
 * each into its group. Rules and the cache are free, so only the leftovers are
 * sent together — a burst of new tabs costs one request instead of five.
 */
export async function classifyTabs({ tabIds = [], mode, trigger = "new-tab" } = {}) {
  const settings = await getSettings();
  if (!settings.auto.enabled) return { ok: false, reason: "auto-disabled", results: [], skipped: [] };
  if (trigger === "new-tab" && !settings.auto.onNewTab) {
    return { ok: false, reason: "new-tab-off", results: [], skipped: [] };
  }

  const activeMode = MODES[mode] ?? resolveMode(settings);
  const { categories, rules, llm, behavior } = settings;
  const fallback = fallbackCategory(categories);
  const knownIds = new Set(categories.map((cat) => cat.id));

  const tabs = [];
  const skipped = [];
  const rawTabs = [];

  for (const tabId of tabIds) {
    const raw = await chrome.tabs.get(tabId).catch(() => null);
    if (!raw) {
      skipped.push({ tabId, reason: "tab-gone" });
      continue;
    }
    rawTabs.push(raw);
  }

  // A tab that navigated to another site keeps its group id, so "already in a
  // group" is not a reason to ignore it: if it sits in one of *our* groups and
  // the new page belongs elsewhere, it has to move.
  const managedTitles = new Set(categories.map((cat) => cat.name));
  const titleByGroup = new Map();
  for (const windowId of new Set(rawTabs.map((tab) => tab.windowId))) {
    try {
      for (const group of await chrome.tabGroups.query({ windowId })) {
        titleByGroup.set(group.id, group.title || "");
      }
    } catch {
      /* a closed window */
    }
  }

  for (const raw of rawTabs) {
    const tab = snapshotTab(raw);
    if (!isTabGroupable(tab)) {
      skipped.push({ tabId: raw.id, reason: "not-groupable" });
      continue;
    }
    if (behavior.skipPinned && tab.pinned) {
      skipped.push({ tabId: raw.id, reason: "pinned" });
      continue;
    }

    if (tab.groupId !== TAB_GROUP_ID_NONE) {
      const title = titleByGroup.get(tab.groupId) ?? "";
      // A group the user made by hand is none of our business.
      if (!managedTitles.has(title)) {
        skipped.push({ tabId: raw.id, reason: "already-grouped" });
        continue;
      }
      tab.groupTitle = title;
    }

    tabs.push(tab);
  }

  if (!tabs.length) return { ok: true, results: [], skipped };

  const decisions = new Map(); // tabId -> { categoryId, source }
  const pending = [];

  for (const tab of tabs) {
    const ruled = classifyByRules(tab, categories, rules);
    if (ruled.confident && ruled.categoryId) {
      decisions.set(tab.id, { categoryId: ruled.categoryId, source: "rule" });
      continue;
    }
    if (activeMode.useLlm) {
      const cached = await getCached(cacheKeyFor(tab));
      if (cached && cached !== fallback.id && knownIds.has(cached)) {
        decisions.set(tab.id, { categoryId: cached, source: "cache" });
        continue;
      }
    }
    pending.push(tab);
  }

  let llmError = null;
  if (pending.length && activeMode.useLlm && llmConfigured(llm)) {
    for (const batch of chunk(pending, 12)) {
      try {
        const result = await classifyBatch(batch, categories, llm, { thresholds: rules });
        const writes = [];
        for (const [tabId, categoryId] of result) {
          decisions.set(tabId, { categoryId, source: "llm" });
          const tab = batch.find((item) => item.id === tabId);
          if (tab && categoryId !== fallback.id) writes.push([cacheKeyFor(tab), categoryId]);
        }
        if (writes.length) await setCachedMany(writes);
      } catch (error) {
        llmError = error?.message || String(error);
        break;
      }
    }
  }

  if (behavior.learnDomains !== false) {
    await learnDomains({ categories, decisions, tabs, fallback }).catch(() => 0);
  }

  const results = [];
  for (const tab of tabs) {
    const decision = decisions.get(tab.id);
    const categoryId = decision?.categoryId ?? (activeMode.useFallback ? fallback.id : null);
    if (!categoryId) {
      skipped.push({ tabId: tab.id, reason: "unsure" });
      continue;
    }

    const category = categories.find((cat) => cat.id === categoryId) ?? fallback;
    if (!activeMode.useFallback && category.fallback) {
      skipped.push({ tabId: tab.id, reason: "unsure" });
      continue;
    }

    // Nothing to do when the page already sits in the right group.
    if (tab.groupTitle === category.name) {
      skipped.push({ tabId: tab.id, reason: "already-correct" });
      continue;
    }

    // A page we only know as 「其他」 keeps the group it came from instead of
    // being dumped into the fallback bucket on every navigation.
    if (tab.groupTitle && category.fallback) {
      skipped.push({ tabId: tab.id, reason: "unsure" });
      continue;
    }

    const placed = await placeTab(tab.windowId, category, tab.id, {
      // Detailed mode opens a group for a single tab; 「其他」 never does, so a
      // random new tab does not sprout a one-tab group.
      create: activeMode.minGroupSize <= 1 && !category.fallback,
    });
    if (!placed) {
      skipped.push({ tabId: tab.id, reason: "no-group" });
      continue;
    }

    results.push({
      tabId: tab.id,
      categoryId: category.id,
      name: category.name,
      source: decision?.source ?? "fallback",
      groupId: placed.groupId,
      created: placed.created,
    });
  }

  return { ok: true, results, skipped, llmError };
}

/** One-tab convenience wrapper used by the tests and simple callers. */
export async function classifyOneTab({ tabId, mode, trigger = "new-tab" } = {}) {
  const report = await classifyTabs({ tabIds: [tabId], mode, trigger });
  const one = report.results?.find((item) => item.tabId === tabId);
  if (one) return { ok: true, trigger, ...one };

  const skip = report.skipped?.find((item) => item.tabId === tabId);
  return {
    ok: false,
    reason: report.reason ?? skip?.reason ?? "skipped",
    ...(report.llmError ? { error: report.llmError } : {}),
  };
}
