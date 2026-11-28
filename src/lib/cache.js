import { pathSegment } from "./domain.js";

const STORE_KEY = "classifyCache";
const MAX_ENTRIES = 800;
const TTL_MS = 14 * 24 * 60 * 60 * 1000;

let memory = null;

async function load() {
  if (memory) return memory;
  const stored = await chrome.storage.local.get(STORE_KEY);
  const raw = stored[STORE_KEY];
  memory = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return memory;
}

export function cacheKeyFor(tab) {
  const domain = tab.domain || tab.host || "";
  const segment = pathSegment(tab.url);
  return segment ? `${domain}/${segment}` : domain;
}

export async function getCached(key) {
  if (!key) return null;
  const store = await load();
  const hit = store[key];
  if (!hit) return null;
  if (!hit.at || Date.now() - hit.at > TTL_MS) {
    delete store[key];
    return null;
  }
  return hit.categoryId ?? null;
}

function trim(store) {
  const keys = Object.keys(store);
  if (keys.length <= MAX_ENTRIES) return;
  keys.sort((a, b) => (store[a]?.at ?? 0) - (store[b]?.at ?? 0));
  for (const stale of keys.slice(0, keys.length - MAX_ENTRIES)) delete store[stale];
}

export async function setCached(key, categoryId) {
  if (!key || !categoryId) return;
  const store = await load();
  store[key] = { categoryId, at: Date.now() };
  trim(store);
  await chrome.storage.local.set({ [STORE_KEY]: store });
}

/**
 * Writes a whole batch in one storage round-trip. Saving a 16-tab batch used to
 * mean 16 reads + writes of the entire cache, which is pure latency.
 */
export async function setCachedMany(entries) {
  const pairs = (entries ?? []).filter(([key, categoryId]) => key && categoryId);
  if (!pairs.length) return;

  const store = await load();
  const at = Date.now();
  for (const [key, categoryId] of pairs) store[key] = { categoryId, at };
  trim(store);
  await chrome.storage.local.set({ [STORE_KEY]: store });
}

export async function clearCache() {
  memory = {};
  await chrome.storage.local.remove(STORE_KEY);
}

export async function cacheStats() {
  const store = await load();
  return { entries: Object.keys(store).length, ttlDays: Math.round(TTL_MS / 86400000) };
}
