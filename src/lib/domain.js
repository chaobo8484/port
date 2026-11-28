// URL → host / registrable domain helpers. No public-suffix dependency:
// a curated list covers the suffixes that actually show up in tab bars.
const MULTI_PART_TLDS = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "net.uk",
  "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn", "ac.cn",
  "com.hk", "org.hk", "com.tw", "org.tw", "com.mo",
  "co.jp", "or.jp", "ne.jp", "ac.jp", "go.jp",
  "co.kr", "or.kr", "com.au", "net.au", "org.au", "edu.au",
  "co.nz", "co.in", "co.za", "com.br", "com.mx", "com.ar", "com.tr",
  "com.sg", "com.my", "co.th", "com.vn", "com.ph", "co.id",
  "github.io", "gitlab.io", "vercel.app", "netlify.app", "pages.dev",
  "workers.dev", "web.app", "firebaseapp.com", "herokuapp.com",
  "appspot.com", "azurewebsites.net", "cloudfront.net", "notion.site",
  "blogspot.com", "substack.com", "readthedocs.io", "surge.sh",
]);

export function parseUrl(rawUrl) {
  try {
    return new URL(String(rawUrl ?? ""));
  } catch {
    return null;
  }
}

export function hostOf(rawUrl) {
  const url = parseUrl(rawUrl);
  if (!url) return "";
  return url.hostname.replace(/^www\./i, "").toLowerCase();
}

export function isMultiPartTld(tld) {
  return MULTI_PART_TLDS.has(String(tld).toLowerCase());
}

/** "mail.google.com" → "google.com"; "foo.github.io" → "foo.github.io". */
export function registrableDomain(host) {
  const clean = String(host ?? "").replace(/^www\./i, "").toLowerCase();
  if (!clean || /^\d+\.\d+\.\d+\.\d+$/.test(clean) || clean.includes(":")) return clean;
  const parts = clean.split(".").filter(Boolean);
  if (parts.length <= 2) return clean;
  const lastTwo = parts.slice(-2).join(".");
  if (isMultiPartTld(lastTwo)) return parts.slice(-3).join(".");
  return lastTwo;
}

/** True when a rule entry names one specific host ("docs.rs" vs "mail.google.com"). */
export function isHostSpecific(entry) {
  const parts = String(entry ?? "").toLowerCase().split(".").filter(Boolean);
  if (parts.length <= 2) return false;
  return !isMultiPartTld(parts.slice(-2).join("."));
}

const NON_GROUPABLE = [
  "chrome:", "chrome-extension:", "chrome-untrusted:", "chrome-search:",
  "edge:", "brave:", "opera:", "vivaldi:", "about:", "devtools:",
  "view-source:", "data:", "javascript:",
];

/** Only real web pages (and local files) can live in a tab group. */
export function isGroupableUrl(rawUrl) {
  const url = String(rawUrl ?? "").toLowerCase();
  if (!url) return false;
  if (NON_GROUPABLE.some((prefix) => url.startsWith(prefix))) return false;
  return url.startsWith("http://") || url.startsWith("https://") || url.startsWith("file://");
}

/** Stable-ish cache key: registrable domain + first path segment. */
export function pathSegment(rawUrl) {
  const url = parseUrl(rawUrl);
  if (!url) return "";
  const segment = url.pathname.split("/").filter(Boolean)[0] ?? "";
  return segment.toLowerCase().slice(0, 24);
}
