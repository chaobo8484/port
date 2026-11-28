import { isHostSpecific } from "./domain.js";

const DOMAIN_WEIGHT = 1;
/** A rule naming one exact host ("mail.google.com") beats one for the whole domain. */
const HOST_BONUS = 0.3;
/** A rule that also names a path ("feishu.cn/docx") is more specific than a bare host. */
const PATH_BONUS = 0.3;
/**
 * "doc.claude.com", "help.github.com", "wiki.archlinux.org": the hostname itself
 * says this is a documentation site. It outranks a bare domain rule because the
 * sub-domain is the more specific signal — a help page belongs with the docs
 * even when the parent brand has its own category.
 */
const HOST_PREFIX_WEIGHT = 1.05;
const KEYWORD_WEIGHT = 0.35;
const KEYWORD_CAP = 0.7;
const PATTERN_WEIGHT = 0.3;
const PATTERN_CAP = 0.6;

/**
 * Scores one rule entry against a tab. Entries may name a path as well as a
 * host: "docs.google.com" matches every page there, "feishu.cn/docx" only the
 * document pages of a site that also hosts chat and mail.
 */
function domainHit(tab, entry) {
  const value = String(entry || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/+$/, "");
  if (!value) return 0;

  const slash = value.indexOf("/");
  const hostPart = slash >= 0 ? value.slice(0, slash) : value;
  const pathPart = slash >= 0 ? `/${value.slice(slash + 1)}` : "";

  const specific = isHostSpecific(hostPart);
  const hostOk = specific
    ? tab.host === hostPart || tab.host.endsWith(`.${hostPart}`)
    : tab.domain === hostPart;
  if (!hostOk) return 0;

  const base = DOMAIN_WEIGHT + (specific ? HOST_BONUS : 0);
  if (!pathPart) return base;

  const path = String(tab.path || "").toLowerCase();
  const pathOk = path === pathPart || path.startsWith(`${pathPart}/`);
  return pathOk ? base + PATH_BONUS : 0;
}

export function scoreTab(tab, category) {
  let score = 0;

  let domainScore = 0;
  for (const entry of category.domains ?? []) {
    domainScore = Math.max(domainScore, domainHit(tab, entry));
  }
  score += domainScore;

  const label = String(tab.host || "").split(".")[0].toLowerCase();
  if (label && (category.hostPrefixes ?? []).some((prefix) => String(prefix).toLowerCase() === label)) {
    score += HOST_PREFIX_WEIGHT;
  }

  const haystack = `${tab.title ?? ""} ${tab.path ?? ""}`.toLowerCase();
  let keywordScore = 0;
  for (const keyword of category.keywords ?? []) {
    if (keyword && haystack.includes(String(keyword).toLowerCase())) {
      keywordScore += KEYWORD_WEIGHT;
      if (keywordScore >= KEYWORD_CAP) break;
    }
  }
  score += Math.min(keywordScore, KEYWORD_CAP);

  const url = String(tab.url ?? "").toLowerCase();
  let patternScore = 0;
  for (const pattern of category.urlPatterns ?? []) {
    if (pattern && url.includes(String(pattern).toLowerCase())) {
      patternScore += PATTERN_WEIGHT;
      if (patternScore >= PATTERN_CAP) break;
    }
  }
  score += Math.min(patternScore, PATTERN_CAP);

  return Math.round(score * 1000) / 1000;
}

/**
 * Layer 1 of the pipeline. Returns a decision plus whether it is strong
 * enough to skip the LLM entirely.
 */
export function classifyByRules(tab, categories, thresholds) {
  const scored = categories
    .filter((cat) => !cat.fallback)
    .map((cat) => ({ categoryId: cat.id, name: cat.name, score: scoreTab(tab, cat) }))
    .sort((a, b) => b.score - a.score);

  const top = scored[0] ?? { categoryId: null, name: null, score: 0 };
  const second = scored[1] ?? { categoryId: null, name: null, score: 0 };
  const margin = top.score - second.score;

  const confident =
    top.categoryId !== null &&
    (top.score >= thresholds.confidentScore ||
      (top.score >= thresholds.minScore && margin >= thresholds.margin));

  return {
    categoryId: top.categoryId,
    name: top.name,
    score: top.score,
    secondScore: second.score,
    margin: Math.round(margin * 1000) / 1000,
    confident,
    runnerUp: second.categoryId,
  };
}
