import { chunk, clip } from "./util.js";
import { LlmError } from "./errors.js";
import { detectProvider, isDeviceBaseUrl, resolveModel } from "./providers.js";
import { promptDevice, testDevice } from "./device-ai.js";
import { classifyByRules } from "./rules.js";
import { cacheKeyFor } from "./cache.js";

export { LlmError };

/** Statuses worth retrying: throttling and server-side hiccups. */
const RETRY_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);
const DEFAULT_ATTEMPTS = 3;
const DEFAULT_RETRY_BASE_MS = 700;
const MAX_RETRY_DELAY_MS = 6000;

/** Enough room for one short line per tab, so a big batch is not cut in half. */
const OUTPUT_BASE_TOKENS = 200;
const OUTPUT_TOKENS_PER_TAB = 60;
const OUTPUT_MAX_TOKENS = 4000;

export function endpointFor(baseUrl) {
  const trimmed = String(baseUrl ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) throw new LlmError("还没有配置 API 地址");
  if (/\/chat\/completions$/.test(trimmed)) return trimmed;
  return `${trimmed}/chat/completions`;
}

export function isDeviceLlm(settings) {
  return isDeviceBaseUrl(settings?.baseUrl);
}

function requireModel(settings) {
  const provider = detectProvider(settings.baseUrl);
  const model = resolveModel(settings.baseUrl, settings.model);
  if (!model) {
    throw new LlmError(
      provider
        ? `${provider.label} 没有内置默认模型，请在设置里填一个模型名`
        : "认不出这个 API 地址，请在设置里填一个模型名（例如 glm-4.7-flash）",
    );
  }
  return { provider, model };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * One request in flight at a time, across every window and every feature.
 * Free tiers (Zhipu's included) count concurrency, so letting two windows
 * organize at once is the fastest way to earn a 429.
 */
let gate = Promise.resolve();

function exclusive(fn) {
  const run = gate.then(fn, fn);
  gate = run.then(
    () => {},
    () => {},
  );
  return run;
}

function retryAfterOf(response) {
  const raw = response?.headers?.get?.("retry-after");
  if (!raw) return 0;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, 15000);
  const at = Date.parse(raw);
  if (Number.isFinite(at)) return Math.min(Math.max(at - Date.now(), 0), 15000);
  return 0;
}

function httpError(response, text) {
  const status = response.status;
  let hint = "";
  if (status === 401 || status === 403) hint = "API Key 无效或没有权限";
  else if (status === 404) hint = "接口地址或模型名不对";
  else if (status === 429) hint = "请求太频繁，免费档限流";
  else if (status >= 500) hint = "服务端临时错误";
  else if (status === 400) hint = "请求参数被拒绝";

  return new LlmError(`API 返回 ${status}${hint ? `（${hint}）` : ""}：${clip(text, 300)}`, {
    status,
    retryAfterMs: retryAfterOf(response),
    transient: RETRY_STATUS.has(status),
  });
}

async function postOnce(settings, body) {
  if (!settings.apiKey) throw new LlmError("还没有配置 API Key");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), settings.timeoutMs || 45000);

  let response;
  let text;
  try {
    response = await fetch(endpointFor(settings.baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    text = await response.text();
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new LlmError("请求超时，检查网络或调大超时时间", { transient: true, timedOut: true });
    }
    throw new LlmError(
      `网络请求失败：${error?.message || error}。首次使用请到设置页点「授权访问 API 域名」。`,
      { transient: true },
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) throw httpError(response, text);

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new LlmError(`API 返回的不是 JSON：${clip(text, 200)}`);
  }

  // Some gateways answer 200 with an error envelope.
  if (data?.error) {
    const message = data.error.message || JSON.stringify(data.error);
    throw new LlmError(`API 返回错误：${clip(message, 300)}`, {
      status: Number(data.error.code) || 0,
      transient: false,
    });
  }

  return data;
}

function post(settings, body) {
  return exclusive(() => postOnce(settings, body));
}

/**
 * Retries throttling and server errors with backoff. A 429 on a free key is a
 * "come back in a moment", not a reason to lose the whole batch.
 */
async function postWithRetry(settings, body) {
  const attempts = Math.max(1, Math.min(5, Number(settings.retries) || DEFAULT_ATTEMPTS));
  const base = Math.max(1, Number(settings.retryBaseMs) || DEFAULT_RETRY_BASE_MS);

  let delay = base;
  for (let attempt = 1; ; attempt++) {
    try {
      return await post(settings, body);
    } catch (error) {
      // Timeouts already burned a full timeout budget; give them one more shot.
      const allowed = error?.timedOut ? Math.min(attempts, 2) : attempts;
      if (!error?.transient || attempt >= allowed) throw error;

      const wait =
        error.retryAfterMs ||
        (error.status === 429 ? Math.max(base, 1500 * attempt) : delay);
      await sleep(wait + Math.random() * 250);
      delay = Math.min(delay * 2, MAX_RETRY_DELAY_MS);
    }
  }
}

/**
 * Sends the request, and on a 400 progressively drops optional parameters
 * (response_format → thinking → temperature). Only a 400 means "this parameter
 * is not supported"; retrying a 401 or a 429 without them just burns quota.
 */
async function postWithFallbacks(settings, messages, maxTokens) {
  const { provider, model } = requireModel(settings);

  const base = { model, messages, max_tokens: maxTokens, stream: false };
  const extras = { temperature: 0, ...(provider?.body ?? {}) };
  if (settings.jsonMode) extras.response_format = { type: "json_object" };

  const optionalKeys = Object.keys(extras);
  let lastError = null;

  for (let drop = 0; drop <= optionalKeys.length; drop++) {
    const body = { ...base, ...extras };
    for (let i = 0; i < drop; i++) delete body[optionalKeys[optionalKeys.length - 1 - i]];

    try {
      return await postWithRetry(settings, body);
    } catch (error) {
      if (error?.status !== 400) throw error;
      lastError = error;
    }
  }

  throw lastError ?? new LlmError("请求失败");
}

/** The rule engine's opinion, offered to the model as a cross-check, never as an order. */
function ruleHintFor(tab, categories, thresholds) {
  if (!thresholds) return "";
  const result = classifyByRules(tab, categories, thresholds);
  if (!result.categoryId || result.score <= 0) return "";
  return result.name;
}

function buildMessages(tabs, categories, fallback, thresholds, { strict = false } = {}) {
  const categoryLines = categories
    .map((cat) => `- ${cat.name}${cat.hint ? `：${cat.hint}` : ""}`)
    .join("\n");

  const tabLines = tabs
    .map((tab, index) => {
      const site = tab.domain || tab.host || "未知";
      const path = tab.path && tab.path !== "/" ? clip(tab.path, 80) : "";
      const hint = ruleHintFor(tab, categories, thresholds);
      const parts = [`站点：${site}`];
      if (path) parts.push(`路径：${path}`);
      parts.push(`标题：${clip(tab.title || "(无标题)", 100)}`);
      if (hint) parts.push(`规则参考：${hint}`);
      return `${index + 1}. id=${tab.id} | ${parts.join(" | ")}`;
    })
    .join("\n");

  const system = [
    "你是一个浏览器标签页分类助手。用户会给你一批标签页，每行一个，你要把每一个归入给定类别中的一个。",
    "判断顺序很重要：",
    "1. 先看「站点」和「路径」判断页面是什么平台、什么形态。文档平台（Google Docs、飞书文档、语雀、Notion、Confluence、readthedocs、wiki）上的页面归「文档」；`doc.`、`docs.`、`wiki.`、`help.`、`support.` 开头的子域名本身就是文档站，不管主域名属于哪个品牌（doc.claude.com 是「文档」，不是「AI 工具」）；代码托管、issue、PR、API 参考归「开发」；对话式 AI 或模型平台归「AI 工具」；电商商品页归「购物」。",
    "2. 再看标题判断主题。标题里出现某个产品名，不代表属于那个类别：标题是「Claude 使用文档」「GPT-4 技术报告」的页面是「文档」，不是「AI 工具」；「GitHub Actions 教程」是「文档」，不是「开发」。",
    "3. 站点名字本身也是线索：把域名按词拆开读（workbuddy.ai → work + buddy，一个工作助手；notion.so → notion 笔记），顶级域名也说明用途（.ai 多为 AI 产品，.dev / .io 多为开发者工具）。结合标题和路径推断这个站点是干什么的。",
    "4. 「规则参考」是本地关键词的猜测，可能有错，只用来交叉验证，不要盲从。",
    `5. 「${fallback.name}」是最后手段：只有域名词根、标题、路径全都看不出任何用途时（例如随机字符串域名、空白页）才用它。只要能推断出一个最接近的方向，就必须选那个类别，不要图省事塞进「${fallback.name}」。`,
    strict
      ? "6. 这一轮是复核：这些标签页上一轮被放进了「" +
        fallback.name +
        "」。请重新结合域名词根、顶级域名、标题和路径，为每一个选出最接近的类别；只有确实完全无法判断时才继续用它。"
      : "",
    "输出要求：",
    "- category 必须是上面类别列表里出现过的名称，原样照抄，不要加标点、括号或说明。",
    "- 每个标签页都要有且只有一条结果，不要省略，id 必须和输入完全一致。",
    '- 只输出 JSON，不要解释，不要 markdown 代码块：{"results":[{"id":"<标签页id>","category":"<类别名称>"}]}',
  ]
    .filter(Boolean)
    .join("\n");

  const user = `类别：\n${categoryLines}\n\n标签页：\n${tabLines}`;
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

function extractJson(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return null;

  const withoutFence = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  for (const candidate of [withoutFence, raw]) {
    try {
      return JSON.parse(candidate);
    } catch {
      /* try next */
    }
  }

  const start = withoutFence.indexOf("{");
  const end = withoutFence.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(withoutFence.slice(start, end + 1));
    } catch {
      /* give up */
    }
  }
  return null;
}

/** Loose comparison so 「开发工具。」 and 「开发 工具」 still hit 「开发工具」. */
function normalizeLabel(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s"'`「」『』【】[\]()（）<>《》:：,，.。、·_\-—/\\|]+/g, "");
}

function labelIndex(categories) {
  const exact = new Map();
  const fuzzy = [];
  for (const cat of categories) {
    exact.set(cat.name, cat.id);
    exact.set(cat.name.toLowerCase(), cat.id);
    exact.set(cat.id, cat.id);
    for (const label of [cat.name, cat.id]) {
      const norm = normalizeLabel(label);
      if (norm) fuzzy.push({ norm, id: cat.id });
    }
  }
  return { exact, fuzzy };
}

function matchCategory(label, index) {
  const raw = String(label ?? "").trim();
  if (!raw) return null;

  const direct = index.exact.get(raw) ?? index.exact.get(raw.toLowerCase());
  if (direct) return direct;

  const norm = normalizeLabel(raw);
  if (!norm) return null;

  const same = index.fuzzy.find((item) => item.norm === norm);
  if (same) return same.id;

  // "开发工具" vs "开发": accept only when exactly one category fits.
  const partial = new Set(
    index.fuzzy
      .filter((item) => item.norm.length > 1 && (item.norm.includes(norm) || norm.includes(item.norm)))
      .map((item) => item.id),
  );
  return partial.size === 1 ? [...partial][0] : null;
}

/** Turns the model's raw text into Map<tabId, categoryId>. Shared by both backends. */
export function parseClassification(content, tabs, categories) {
  const parsed = extractJson(content);
  const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.results) ? parsed.results : [];

  const index = labelIndex(categories);
  const known = new Set(tabs.map((tab) => tab.id));
  const out = new Map();

  for (const row of rows) {
    const tabId = Number(row?.id);
    if (!Number.isFinite(tabId) || !known.has(tabId)) continue;
    const categoryId = matchCategory(row?.category, index);
    if (categoryId) out.set(tabId, categoryId);
  }

  if (!rows.length) {
    throw new LlmError(`模型没有返回可用的分类结果：${clip(content, 200)}`);
  }

  return out;
}

function outputTokensFor(count) {
  return Math.min(OUTPUT_MAX_TOKENS, OUTPUT_BASE_TOKENS + count * OUTPUT_TOKENS_PER_TAB);
}

async function classifyOnce(tabs, categories, settings, thresholds, { strict = false } = {}) {
  const fallback = categories.find((cat) => cat.fallback) ?? categories[categories.length - 1];
  const messages = buildMessages(tabs, categories, fallback, thresholds, { strict });
  const data = await postWithFallbacks(settings, messages, outputTokensFor(tabs.length));

  const choice = data?.choices?.[0];
  const content = choice?.message?.content ?? "";
  if (!String(content).trim()) {
    throw new LlmError(
      choice?.message?.reasoning_content
        ? "模型只返回了思考过程，没有给分类结果；请在设置里关掉思考模式再试"
        : "模型返回了空内容",
    );
  }

  return {
    result: parseClassification(content, tabs, categories),
    // finish_reason "length" means the JSON was cut off mid-answer.
    truncated: choice?.finish_reason === "length",
  };
}

/**
 * Layer 2 of the pipeline: classify one batch of ambiguous tabs.
 * Returns Map<tabId, categoryId>. Device and network backends share everything
 * except the raw call, so the prompt and the parsing stay identical.
 *
 * A model that skips rows (or gets cut off) only loses those rows: the missing
 * tabs are asked for again in smaller halves instead of falling to 「其他」.
 */
export async function classifyBatch(tabs, categories, settings, { thresholds, strict = false, strictPass = true } = {}) {
  if (isDeviceLlm(settings)) {
    const fallback = categories.find((cat) => cat.fallback) ?? categories[categories.length - 1];
    const messages = buildMessages(tabs, categories, fallback, thresholds, { strict });
    const content = await promptDevice(messages, settings);
    return parseClassification(content, tabs, categories);
  }

  // Tabs that share a domain + first path segment always get the same answer
  // (that is also how the cache keys them), so ask once per group and fan the
  // result out. Ten GitHub repos cost one row instead of ten.
  const buckets = new Map();
  for (const tab of tabs) {
    const key = cacheKeyFor(tab);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(tab);
  }
  const probes = [...buckets.values()].map((group) => group[0]);

  const resolved = await classifyProbes(probes, categories, settings, thresholds, {
    strict,
    strictPass,
  });

  const out = new Map();
  for (const group of buckets.values()) {
    const categoryId = resolved.get(group[0].id);
    if (!categoryId) continue;
    for (const tab of group) out.set(tab.id, categoryId);
  }
  return out;
}

/**
 * The actual network round-trips: first attempt, a retry for skipped rows, and
 * (unless the caller batches it) a stricter second opinion for 「其他」.
 */
async function classifyProbes(probes, categories, settings, thresholds, { strict = false, strictPass = true } = {}) {
  const first = await classifyOnce(probes, categories, settings, thresholds, { strict });
  const missing = probes.filter((tab) => !first.result.has(tab.id));

  if (missing.length) {
    const groups =
      first.truncated && probes.length > 1
        ? chunk(probes, Math.ceil(probes.length / 2))
        : chunk(missing, Math.max(1, Math.ceil(missing.length / 2)));

    for (const group of groups) {
      if (group.every((tab) => first.result.has(tab.id))) continue;
      try {
        const { result: again } = await classifyOnce(group, categories, settings, thresholds, { strict });
        for (const [tabId, categoryId] of again) first.result.set(tabId, categoryId);
      } catch {
        // Leave them to the fallback layer; a failed retry must not fail the run.
      }
    }
  }

  if (!strictPass || strict) return first.result;

  // One strict second opinion for whatever the model dumped into 「其他」:
  // an unfamiliar brand should be inferred from its domain, not discarded.
  const fallback = categories.find((cat) => cat.fallback) ?? categories[categories.length - 1];
  const unsure = probes.filter((tab) => first.result.get(tab.id) === fallback.id);
  if (unsure.length) {
    try {
      const { result: again } = await classifyOnce(unsure, categories, settings, thresholds, {
        strict: true,
      });
      for (const [tabId, categoryId] of again) {
        if (first.result.get(tabId) === fallback.id) first.result.set(tabId, categoryId);
      }
    } catch {
      // Keep the first answer.
    }
  }

  return first.result;
}

/** Small round-trip used by the settings page "测试连接" button. */
export async function testConnection(settings) {
  if (isDeviceLlm(settings)) return testDevice(settings);

  const data = await postWithFallbacks(
    settings,
    [
      { role: "system", content: '只输出 JSON：{"ok":true}' },
      { role: "user", content: "ping" },
    ],
    20,
  );
  const content = data?.choices?.[0]?.message?.content ?? "";
  if (!content) throw new LlmError("模型返回了空内容");
  return { model: data?.model || resolveModel(settings.baseUrl, settings.model), content: clip(content, 80) };
}

/**
 * Reads the provider's model catalogue (`GET /models`, the OpenAI-compatible
 * convention). Used by the settings page once an API key is filled in, so the
 * model picker lists what this key actually has access to.
 */
export async function fetchModelList(settings) {
  if (isDeviceLlm(settings)) return ["gemini-nano"];
  if (!settings.apiKey) throw new LlmError("先填 API Key 才能读取模型列表");

  const base = String(settings.baseUrl ?? "").trim().replace(/\/+$/, "");
  if (!base) throw new LlmError("还没有配置 API 地址");
  const endpoint = /\/models$/.test(base) ? base : `${base}/models`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  let response;
  let text;
  try {
    response = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${settings.apiKey}` },
      signal: controller.signal,
    });
    text = await response.text();
  } catch (error) {
    if (error?.name === "AbortError") throw new LlmError("读取模型列表超时");
    throw new LlmError(
      `读取模型列表失败：${error?.message || error}。首次使用请到设置页点「授权访问 API 域名」。`,
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) throw httpError(response, text);

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new LlmError(`模型列表不是 JSON：${clip(text, 120)}`);
  }

  const raw = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
  const ids = raw
    .map((item) => (typeof item === "string" ? item : item?.id ?? item?.name ?? ""))
    .filter(Boolean);

  if (!ids.length) throw new LlmError("这个接口没有返回模型列表");
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b));
}
