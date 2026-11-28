/**
 * Tiny i18n layer. The dictionaries are keyed by the Simplified Chinese source
 * string, so the Chinese text in the HTML/JS stays readable and is the fallback
 * whenever a translation is missing.
 *
 * Locale comes from Chrome's UI language (which follows the browser settings),
 * not from the page's content language.
 */
import zhTW from "./locales/zh_TW.js";
import en from "./locales/en.js";
import ja from "./locales/ja.js";

const DICTS = { zh_TW: zhTW, en, ja };

function detectLocale() {
  const raw = String(
    globalThis.chrome?.i18n?.getUILanguage?.() || globalThis.navigator?.language || "zh-CN",
  ).toLowerCase();

  if (raw.startsWith("zh")) {
    return /(tw|hk|mo|hant)/.test(raw) ? "zh_TW" : "zh_CN";
  }
  if (raw.startsWith("ja")) return "ja";
  return "en";
}

const LOCALE = detectLocale();
const DICT = DICTS[LOCALE] ?? null;

export function locale() {
  return LOCALE;
}

/** Translates one string. `{name}` placeholders are replaced from `vars`. */
export function t(text, vars) {
  const source = String(text ?? "");
  let out = DICT?.[source] ?? source;
  if (vars) {
    for (const key of Object.keys(vars)) out = out.split(`{${key}}`).join(String(vars[key]));
  }
  return out;
}

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT"]);

function insideSkipped(node) {
  let el = node.parentElement;
  while (el) {
    if (SKIP_TAGS.has(el.tagName) || el.hasAttribute("data-no-i18n")) return true;
    el = el.parentElement;
  }
  return false;
}

/**
 * Rewrites text nodes and a few attributes in place. Called after each render,
 * so plain `textContent = "中文"` assignments get translated without extra work.
 */
export function applyTranslations(root = document) {
  if (!DICT || !root) return;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);

  for (const node of nodes) {
    const raw = node.nodeValue;
    if (!raw || !raw.trim() || insideSkipped(node)) continue;

    const key = raw.replace(/\s+/g, " ").trim();
    const hit = DICT[key];
    if (!hit) continue;

    const lead = raw.match(/^\s*/)?.[0] ?? "";
    const tail = raw.match(/\s*$/)?.[0] ?? "";
    node.nodeValue = `${lead}${hit}${tail}`;
  }

  for (const el of root.querySelectorAll("[placeholder], [title], [aria-label], [data-i18n]")) {
    for (const attr of ["placeholder", "title", "aria-label"]) {
      const value = el.getAttribute(attr);
      if (!value) continue;
      const hit = DICT[value.trim()];
      if (hit) el.setAttribute(attr, hit);
    }

    // Composite paragraphs (inline <code>, <strong>…) are matched by their
    // whole text and replaced with translated HTML.
    if (el.hasAttribute("data-i18n")) {
      const key = (el.textContent ?? "").replace(/\s+/g, " ").trim();
      const hit = DICT[key];
      if (hit) el.innerHTML = hit;
    }
  }
}
