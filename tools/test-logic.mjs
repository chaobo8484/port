// Headless test of the classification pipeline. Stubs chrome.* and fetch,
// then drives the real organizeWindow() code path.
import assert from "node:assert/strict";

/* ----------------------------- chrome stub ----------------------------- */

function createStorage() {
  const data = {};
  return {
    data,
    async get(keys) {
      if (keys == null) return { ...data };
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const key of list) if (key in data) out[key] = data[key];
      return out;
    },
    async set(patch) {
      Object.assign(data, patch);
    },
    async remove(key) {
      for (const k of Array.isArray(key) ? key : [key]) delete data[k];
    },
  };
}

function createChrome(tabs, groups) {
  let nextGroupId = 100;
  const byId = new Map(tabs.map((tab) => [tab.id, tab]));

  return {
    tabs: {
      async query({ windowId, groupId } = {}) {
        return tabs
          .filter((tab) => windowId == null || tab.windowId === windowId)
          .filter((tab) => groupId == null || tab.groupId === groupId)
          .map((tab) => ({ ...tab }));
      },
      async group({ tabIds, groupId, createProperties }) {
        let target = groupId;
        if (target == null) {
          target = nextGroupId++;
          groups.push({
            id: target,
            windowId: createProperties.windowId,
            title: "",
            color: "grey",
            collapsed: false,
          });
        }
        for (const id of tabIds) {
          const tab = byId.get(id) ?? tabs.find((item) => item.id === id);
          if (tab) tab.groupId = target;
        }
        return target;
      },
      async ungroup(tabIds) {
        for (const id of tabIds) {
          const tab = byId.get(id) ?? tabs.find((item) => item.id === id);
          if (tab) tab.groupId = -1;
        }
      },
      async get(tabId) {
        const tab = byId.get(tabId) ?? tabs.find((item) => item.id === tabId);
        if (!tab) throw new Error(`no such tab ${tabId}`);
        return { ...tab };
      },
    },
    tabGroups: {
      async query({ windowId } = {}) {
        return groups
          .filter((group) => windowId == null || group.windowId === windowId)
          .map((group) => ({ ...group }));
      },
      async get(id) {
        const group = groups.find((item) => item.id === id);
        if (!group) throw new Error(`no such group ${id}`);
        return { ...group };
      },
      async update(id, patch) {
        const group = groups.find((item) => item.id === id);
        if (!group) throw new Error(`no such group ${id}`);
        Object.assign(group, patch);
        return { ...group };
      },
    },
    storage: { local: createStorage(), session: createStorage() },
    runtime: { getURL: (path) => `chrome-extension://test/${path}` },
    i18n: { getUILanguage: () => "zh-CN" },
  };
}

/* ------------------------------- fixtures ------------------------------ */

const tabs = [
  { id: 1, windowId: 1, index: 0, title: "openai/gpt-4: GPT-4 is a large language model", url: "https://github.com/openai/gpt-4", pinned: false, groupId: -1, active: true },
  { id: 2, windowId: 1, index: 1, title: "DeepSeek - 深度求索", url: "https://chat.deepseek.com/", pinned: false, groupId: -1 },
  { id: 3, windowId: 1, index: 2, title: "淘宝网 - 商品详情", url: "https://www.taobao.com/item/123.htm", pinned: false, groupId: -1 },
  { id: 4, windowId: 1, index: 3, title: "收件箱 - Gmail", url: "https://mail.google.com/mail/u/0/#inbox", pinned: false, groupId: -1 },
  { id: 5, windowId: 1, index: 4, title: "随便看看", url: "https://example.com/foo", pinned: false, groupId: -1 },
  { id: 6, windowId: 1, index: 5, title: "新标签页", url: "chrome://newtab/", pinned: false, groupId: -1 },
  { id: 7, windowId: 1, index: 6, title: "openai/gpt-4 pinned", url: "https://github.com/openai/gpt-4", pinned: true, groupId: -1 },
  { id: 8, windowId: 1, index: 7, title: "How do I read a file in Node? - Stack Overflow", url: "https://stackoverflow.com/questions/123/read-file", pinned: false, groupId: -1 },
  { id: 9, windowId: 1, index: 8, title: "Google 文档", url: "https://docs.google.com/document/d/1", pinned: false, groupId: 99 },
];

const groups = [{ id: 99, windowId: 1, title: "开发", color: "blue", collapsed: false }];

/* --------------------------------- setup ------------------------------- */

const chromeStub = createChrome(tabs, groups);
globalThis.chrome = chromeStub;

let fetchCalls = 0;
let lastRequestBody = null;
globalThis.fetch = async (_url, options) => {
  fetchCalls += 1;
  lastRequestBody = JSON.parse(options.body);
  const body = {
    choices: [
      {
        message: {
          content: '```json\n{"results":[{"id":"5","category":"其他"}]}\n```',
        },
      },
    ],
  };
  return { ok: true, status: 200, text: async () => JSON.stringify(body) };
};

await chromeStub.storage.local.set({
  settings: {
    llm: { enabled: true, apiKey: "test-key" },
  },
});

const { organizeWindow, classifyOneTab } = await import("../src/lib/organize.js");
const { dissolveManagedGroups, isOurGroup, applyPlan } = await import("../src/lib/grouping.js");
const { clearCache } = await import("../src/lib/cache.js");
const { locale, t } = await import("../src/lib/i18n.js");
const { registrableDomain, isHostSpecific, isGroupableUrl, pathSegment } = await import("../src/lib/domain.js");
const { classifyByRules } = await import("../src/lib/rules.js");
const { DEFAULT_CATEGORIES, DEFAULT_SETTINGS, normalizeCategories, getSettings } = await import("../src/lib/settings.js");
const { resolveModel, detectProvider, describeModel, llmConfigured, isDeviceBaseUrl, PROVIDERS } = await import("../src/lib/providers.js");
const { endpointFor, classifyBatch, parseClassification, fetchModelList } = await import("../src/lib/llm.js");
const { resetDeviceSession, probeDevice } = await import("../src/lib/device-ai.js");
const { shouldOrganize } = await import("../src/lib/auto.js");

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

async function checkAsync(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

/* --------------------------------- tests ------------------------------- */

console.log("\ndomain helpers");
check("registrableDomain keeps multi-part suffixes", () => {
  assert.equal(registrableDomain("mail.google.com"), "google.com");
  assert.equal(registrableDomain("www.taobao.com"), "taobao.com");
  assert.equal(registrableDomain("foo.github.io"), "foo.github.io");
  assert.equal(registrableDomain("news.ycombinator.com"), "ycombinator.com");
  assert.equal(registrableDomain("localhost"), "localhost");
  assert.equal(registrableDomain("127.0.0.1"), "127.0.0.1");
});

check("isHostSpecific distinguishes hosts from domains", () => {
  assert.equal(isHostSpecific("mail.google.com"), true);
  assert.equal(isHostSpecific("github.com"), false);
  assert.equal(isHostSpecific("bbc.co.uk"), false);
});

check("isGroupableUrl rejects internal pages", () => {
  assert.equal(isGroupableUrl("chrome://newtab/"), false);
  assert.equal(isGroupableUrl("chrome-extension://abc/popup.html"), false);
  assert.equal(isGroupableUrl("edge://settings"), false);
  assert.equal(isGroupableUrl("https://example.com"), true);
  assert.equal(isGroupableUrl("file:///C:/x.html"), true);
});

check("pathSegment extracts the first segment", () => {
  assert.equal(pathSegment("https://github.com/openai/gpt-4"), "openai");
  assert.equal(pathSegment("https://example.com/"), "");
});

console.log("\nrule engine");
const categories = normalizeCategories(DEFAULT_CATEGORIES);
const thresholds = DEFAULT_SETTINGS.rules;

const ruleCase = (tab, expected) => {
  const result = classifyByRules(tab, categories, thresholds);
  assert.equal(result.categoryId, expected, `${tab.url} → ${result.categoryId} (score ${result.score})`);
  assert.equal(result.confident, true, `${tab.url} should be confident`);
};

check("github repo → 开发", () =>
  ruleCase({ title: "openai/gpt-4", url: "https://github.com/openai/gpt-4", host: "github.com", domain: "github.com", path: "/openai/gpt-4" }, "dev"));

check("chat.deepseek.com → AI", () =>
  ruleCase({ title: "DeepSeek", url: "https://chat.deepseek.com/", host: "chat.deepseek.com", domain: "deepseek.com", path: "/" }, "ai"));

check("taobao item → 购物", () =>
  ruleCase({ title: "淘宝网 - 商品详情", url: "https://www.taobao.com/item/123.htm", host: "taobao.com", domain: "taobao.com", path: "/item/123.htm" }, "shop"));

check("mail.google.com → 工作协作 (host-specific rule)", () =>
  ruleCase({ title: "收件箱 - Gmail", url: "https://mail.google.com/mail/u/0/", host: "mail.google.com", domain: "google.com", path: "/mail/u/0/" }, "work"));

check("docs.google.com is NOT dragged into 工作协作", () => {
  const result = classifyByRules({ title: "Google 文档", url: "https://docs.google.com/document/d/1", host: "docs.google.com", domain: "google.com", path: "/document/d/1" }, categories, thresholds);
  assert.notEqual(result.categoryId, "work");
});

check("a Google Doc about GPT stays 文档", () =>
  ruleCase({ title: "GPT-4 技术报告", url: "https://docs.google.com/document/d/abc", host: "docs.google.com", domain: "google.com", path: "/document/d/abc" }, "docs"));

check("a Feishu docx page beats the 工作协作 host rule", () =>
  ruleCase({ title: "项目计划", url: "https://acme.feishu.cn/docx/AbCd", host: "acme.feishu.cn", domain: "feishu.cn", path: "/docx/AbCd" }, "docs"));

check("a Google search page is 浏览, not 购物", () => {
  const result = classifyByRules(
    { title: "iPhone 16 价格 - Google 搜索", url: "https://www.google.com/search?q=iphone", host: "google.com", domain: "google.com", path: "/search" },
    categories,
    thresholds,
  );
  assert.equal(result.categoryId, "read", "the search engine wins over the query title");
  assert.equal(result.confident, true);
});

check("unknown site is ambiguous", () => {
  const result = classifyByRules({ title: "随便看看", url: "https://example.com/foo", host: "example.com", domain: "example.com", path: "/foo" }, categories, thresholds);
  assert.equal(result.confident, false);
});

check("x.com and friends land in 社交媒体", () => {
  const social = categories.find((cat) => cat.id === "social");
  assert.equal(social?.name, "社交媒体");
  assert.ok(social.domains.includes("x.com"));
  assert.equal(categories.find((cat) => cat.id === "read")?.name, "浏览");

  const x = classifyByRules(
    { title: "Home / X", url: "https://x.com/home", host: "x.com", domain: "x.com", path: "/home" },
    categories,
    thresholds,
  );
  assert.equal(x.categoryId, "social");
  assert.equal(x.confident, true);

  const zhihu = classifyByRules(
    { title: "如何评价 xxx？ - 知乎", url: "https://www.zhihu.com/question/1", host: "zhihu.com", domain: "zhihu.com", path: "/question/1" },
    categories,
    thresholds,
  );
  assert.equal(zhihu.categoryId, "read", "knowledge sites stay in 浏览");
});

check("a host rule beats a domain rule for the same site", () => {
  // Pretend the user filed the whole google.com under 阅读社区.
  const withGoogle = categories.map((cat) =>
    cat.id === "read" ? { ...cat, domains: [...cat.domains, "google.com"] } : cat,
  );

  const mail = classifyByRules(
    { title: "收件箱 - Gmail", url: "https://mail.google.com/mail/u/0/", host: "mail.google.com", domain: "google.com", path: "/mail/u/0/" },
    withGoogle,
    thresholds,
  );
  assert.equal(mail.categoryId, "work", "the exact-host rule still wins");
  assert.equal(mail.confident, true);

  const docs = classifyByRules(
    { title: "Google 文档", url: "https://docs.google.com/document/d/1", host: "docs.google.com", domain: "google.com", path: "/document/d/1" },
    withGoogle,
    thresholds,
  );
  assert.equal(docs.categoryId, "docs");

  const search = classifyByRules(
    { title: "Google", url: "https://www.google.com/search?q=x", host: "google.com", domain: "google.com", path: "/search" },
    withGoogle,
    thresholds,
  );
  assert.equal(search.categoryId, "read", "the domain rule covers the rest of the site");
});

console.log("\nend-to-end pipeline");
const report = await organizeWindow({ windowId: 1, dryRun: false, trigger: "manual" });

check("skips internal, pinned and already-grouped tabs", () => {
  assert.equal(report.totalTabs, 9);
  assert.equal(report.considered, 6);
  const reasons = report.skipped.map((item) => item.reason);
  assert.deepEqual(reasons.sort(), ["固定标签页", "浏览器内部页面", "已在分组中"].sort());
});

check("rules resolved 5 tabs, LLM resolved 1", () => {
  assert.equal(report.counts.rule, 5);
  assert.equal(report.counts.llm, 1);
  // One batch, plus one stricter retry because the model answered 「其他」.
  assert.equal(report.llmBatches, 2);
  assert.equal(fetchCalls, 2);
});

check("plan contains the expected groups", () => {
  const names = report.plan.map((entry) => entry.name).sort();
  assert.deepEqual(names, ["AI", "其他", "工作协作", "开发", "购物"].sort());
});

check("existing 开发 group was reused, not duplicated", () => {
  const dev = report.applied.find((entry) => entry.name === "开发");
  assert.equal(dev.created, false);
  assert.equal(dev.groupId, 99);
  assert.equal(groups.filter((group) => group.title === "开发").length, 1);
});

check("tabs actually moved into groups", () => {
  const github = tabs.find((tab) => tab.id === 1);
  assert.equal(github.groupId, 99);
  const deepseek = tabs.find((tab) => tab.id === 2);
  assert.equal(groups.find((group) => group.id === deepseek.groupId).title, "AI");
  const example = tabs.find((tab) => tab.id === 5);
  assert.equal(groups.find((group) => group.id === example.groupId).title, "其他");
});

check("pinned and internal tabs were left alone", () => {
  assert.equal(tabs.find((tab) => tab.id === 7).groupId, -1);
  assert.equal(tabs.find((tab) => tab.id === 6).groupId, -1);
});

check("LLM prompt carries the tab ids and category names", () => {
  const userMessage = lastRequestBody.messages.find((message) => message.role === "user").content;
  assert.match(userMessage, /id=5/);
  assert.match(userMessage, /开发/);
  assert.match(userMessage, /其他/);
  assert.equal(lastRequestBody.temperature, 0);
  assert.equal(lastRequestBody.model, "glm-4.7-flash");
  assert.deepEqual(lastRequestBody.thinking, { type: "disabled" });
});

console.log("\ncache");
await chromeStub.storage.local.set({
  settings: {
    behavior: { onlyUngrouped: false },
    llm: { enabled: true, apiKey: "test-key" },
  },
});
const callsBefore = fetchCalls;
const second = await organizeWindow({ windowId: 1, dryRun: true, trigger: "manual" });

check("a cached 「其他」 is asked again instead of being reused", () => {
  assert.equal(fetchCalls, callsBefore + 2, "the fallback answer is re-asked, twice");
  assert.equal(second.llmBatches, 2);
  assert.equal(second.counts.cache, 0);
});

// A real answer is cached, so the next run costs nothing.
globalThis.fetch = async (_url, options) => {
  fetchCalls += 1;
  lastRequestBody = JSON.parse(options.body);
  return okBody('{"results":[{"id":"5","category":"开发"}]}');
};

const callsBeforeCached = fetchCalls;
await organizeWindow({ windowId: 1, dryRun: true, trigger: "manual" });
const fourth = await organizeWindow({ windowId: 1, dryRun: true, trigger: "manual" });

check("a real answer is cached and reused", () => {
  assert.equal(fetchCalls, callsBeforeCached + 1, "only the first of the two runs may call the model");
  assert.ok(fourth.counts.cache >= 1);
});

await checkAsync("a manual click reuses the cache by default", async () => {
  const before = fetchCalls;
  const forced = await organizeWindow({ windowId: 1, dryRun: true, trigger: "manual", force: true });

  assert.equal(fetchCalls, before, "no model call when the cache already has an answer");
  assert.ok(forced.counts.cache >= 1);
});

await checkAsync("opting in makes a manual click ask the model again", async () => {
  const stored = await chromeStub.storage.local.get("settings");
  const before = stored.settings;

  await chromeStub.storage.local.set({
    settings: {
      mode: "detail",
      behavior: { onlyUngrouped: false, refreshOnManual: true },
      llm: { enabled: true, apiKey: "k" },
    },
  });

  const callsBefore = fetchCalls;
  await organizeWindow({ windowId: 1, dryRun: true, trigger: "manual", force: true });
  assert.ok(fetchCalls > callsBefore, "the cache is bypassed on request");

  await chromeStub.storage.local.set({ settings: before ?? {} });
});

console.log("\norganize modes");
// Reset to a clean window so both modes see the same input.
for (const tab of tabs) tab.groupId = -1;
groups.length = 0;

await chromeStub.storage.local.set({
  settings: {
    mode: "quick",
    behavior: { onlyUngrouped: false },
    llm: { enabled: true, apiKey: "test-key" },
  },
});

const callsBeforeQuick = fetchCalls;
const quick = await organizeWindow({ windowId: 1, dryRun: true, trigger: "manual", force: true });

check("quick mode never touches the model or the cache", () => {
  assert.equal(fetchCalls, callsBeforeQuick, "no LLM call expected");
  assert.equal(quick.mode, "quick");
  assert.equal(quick.modeLabel, "简单整理");
  assert.equal(quick.llmBatches, 0);
  assert.equal(quick.counts.cache, 0);
  assert.equal(quick.counts.llm, 0);
  assert.equal(quick.counts.fallback, 0);
});

check("quick mode leaves what it cannot place alone", () => {
  assert.ok(quick.leftAlone.some((item) => item.id === 5));
  assert.ok(!quick.plan.some((group) => group.name === "其他"));
});

check("quick mode needs at least two tabs in a category", () => {
  assert.equal(quick.minGroupSize, 2);
  assert.equal(quick.plan.length, 1);
  assert.equal(quick.plan[0].name, "开发");
  assert.equal(quick.plan[0].count, 2);
});

await chromeStub.storage.local.set({
  settings: {
    mode: "detail",
    behavior: { onlyUngrouped: false },
    llm: { enabled: true, apiKey: "test-key" },
  },
});
const detail = await organizeWindow({ windowId: 1, dryRun: true, trigger: "manual", force: true });

check("detail mode groups single-tab categories", () => {
  assert.equal(detail.mode, "detail");
  assert.equal(detail.modeLabel, "细致整理");
  assert.equal(detail.minGroupSize, 1);
  assert.equal(detail.leftAlone.length, 0);
  assert.ok(detail.plan.length > quick.plan.length);
  assert.ok(detail.plan.some((group) => group.count === 1));
});

check("detail mode hands the leftover tabs to the model", () => {
  assert.ok(detail.counts.llm + detail.counts.cache + detail.counts.fallback >= 1);
});

const appliedDetail = await organizeWindow({ windowId: 1, dryRun: false, trigger: "manual", force: true });
check("detail run writes the groups without errors", () => {
  assert.ok(appliedDetail.applied.length > 0);
  assert.ok(appliedDetail.applied.every((item) => !item.error));
  assert.ok(appliedDetail.applied.some((item) => item.moved > 0));
});

const again = await organizeWindow({ windowId: 1, dryRun: false, trigger: "manual", force: true });
check("a repeat click leaves already-correct tabs where they are", () => {
  assert.ok(again.applied.length > 0);
  assert.ok(again.applied.every((item) => item.unchanged));
  assert.ok(again.applied.every((item) => item.moved === 0));
});

await checkAsync("switching back to 简单整理 returns loose tabs to the strip", async () => {
  for (const tab of tabs) tab.groupId = -1;
  groups.length = 0;

  globalThis.fetch = async () => okBody('{"results":[{"id":"5","category":"其他"}]}');

  await chromeStub.storage.local.set({
    settings: {
      mode: "detail",
      behavior: { onlyUngrouped: false },
      llm: { enabled: true, apiKey: "k" },
    },
  });
  await organizeWindow({ windowId: 1, dryRun: false, trigger: "manual", force: true });
  assert.notEqual(tabs.find((tab) => tab.id === 5).groupId, -1, "detail groups the single tab");

  await chromeStub.storage.local.set({
    settings: {
      mode: "quick",
      behavior: { onlyUngrouped: false },
      llm: { enabled: true, apiKey: "k" },
    },
  });
  const back = await organizeWindow({ windowId: 1, dryRun: false, trigger: "manual", force: true });

  assert.ok(back.dissolved >= 1, "quick mode must release tabs it would not group");
  assert.equal(back.mode, "quick");
  assert.equal(tabs.find((tab) => tab.id === 5).groupId, -1, "the single-tab group is gone");
});

await checkAsync("auto mode never releases anything", async () => {
  for (const tab of tabs) tab.groupId = -1;
  groups.length = 0;

  await chromeStub.storage.local.set({
    settings: { mode: "detail", behavior: { onlyUngrouped: false }, llm: { enabled: true, apiKey: "k" } },
  });
  await organizeWindow({ windowId: 1, dryRun: false, trigger: "manual", force: true });

  const auto = await organizeWindow({ windowId: 1, dryRun: false, trigger: "auto" });
  assert.equal(auto.dissolved, 0);
});

console.log("\nsettings");
check("normalizeCategories keeps exactly one fallback, last", () => {
  const weird = [
    { id: "a", name: "A", fallback: true },
    { id: "b", name: "B" },
    { id: "c", name: "C" },
  ];
  const result = normalizeCategories(weird);
  assert.equal(result.filter((cat) => cat.fallback).length, 1);
  assert.equal(result[result.length - 1].id, "a");
  assert.equal(new Set(result.map((cat) => cat.id)).size, result.length);
});

check("normalizeCategories survives an empty list", () => {
  const result = normalizeCategories([]);
  assert.ok(result.length > 0);
  assert.equal(result.filter((cat) => cat.fallback).length, 1);
});

await checkAsync("provider keys survive the settings round trip", async () => {
  const stored = await chromeStub.storage.local.get("settings");
  const before = stored.settings;

  await chromeStub.storage.local.set({
    settings: { llm: { keys: { zhipu: "sk-a", deepseek: "sk-b" } } },
  });
  const settings = await getSettings();
  assert.deepEqual(settings.llm.keys, { zhipu: "sk-a", deepseek: "sk-b" });

  await chromeStub.storage.local.set({ settings: { llm: { keys: "broken" } } });
  const repaired = await getSettings();
  assert.deepEqual(repaired.llm.keys, {}, "a non-object value is dropped");

  await chromeStub.storage.local.set({ settings: before ?? {} });
});

await checkAsync("a saved v1 category list picks up the new built-in rules", async () => {
  const stored = await chromeStub.storage.local.get("settings");
  const before = stored.settings;

  const legacyDocs = {
    id: "docs",
    name: "文档",
    color: "cyan",
    hint: "产品文档、说明书、规范、RFC、知识库、wiki、教程与指南",
    domains: ["mycompany.com/wiki"],
    keywords: [],
    urlPatterns: [],
  };

  await chromeStub.storage.local.set({
    settings: {
      version: 1,
      categories: [legacyDocs, ...DEFAULT_CATEGORIES.filter((cat) => cat.id !== "docs")],
    },
  });

  const upgraded = await getSettings();
  const docs = upgraded.categories.find((cat) => cat.id === "docs");

  assert.ok(docs.domains.includes("docs.google.com"), "new built-in domain is added");
  assert.ok(docs.domains.includes("mycompany.com/wiki"), "user domains are kept");
  assert.ok(docs.hostPrefixes.includes("doc"), "host prefixes reach saved settings");
  assert.match(docs.hint, /Google Docs/, "the untouched default hint is refreshed");
  assert.equal(upgraded.version, 6);

  await chromeStub.storage.local.set({ settings: before ?? {} });
});

await checkAsync("v4 renames 阅读社区 and splits out 社交媒体", async () => {
  const stored = await chromeStub.storage.local.get("settings");
  const before = stored.settings;

  const oldRead = {
    id: "read",
    name: "阅读社区",
    color: "green",
    hint: "问答、论坛、博客、社交媒体、新闻资讯与长文阅读",
    domains: ["zhihu.com", "x.com", "weibo.com", "xiaohongshu.com", "myblog.example"],
    keywords: ["帖子", "评论", "转发", "博客"],
    urlPatterns: ["/p/", "/status/"],
  };

  await chromeStub.storage.local.set({
    settings: {
      version: 3,
      categories: [
        oldRead,
        ...DEFAULT_CATEGORIES.filter((cat) => cat.id !== "read" && cat.id !== "social"),
      ],
    },
  });

  const upgraded = await getSettings();
  const read = upgraded.categories.find((cat) => cat.id === "read");
  const social = upgraded.categories.find((cat) => cat.id === "social");

  assert.equal(read.name, "浏览");
  assert.ok(!read.domains.includes("x.com"), "social sites leave 浏览");
  assert.ok(!read.keywords.includes("帖子"), "social keywords leave 浏览");
  assert.ok(!read.urlPatterns.includes("/status/"), "social url patterns leave 浏览");
  assert.match(read.hint, /问答、论坛、博客、新闻资讯/, "the old hint is refreshed");
  assert.ok(read.domains.includes("zhihu.com"), "the rest of the list stays");
  assert.ok(read.domains.includes("myblog.example"), "user domains are kept");
  assert.ok(social, "社交媒体 is added");
  assert.ok(social.domains.includes("x.com"));
  assert.ok(upgraded.categories[upgraded.categories.length - 1].fallback, "兜底 stays last");

  await chromeStub.storage.local.set({ settings: before ?? {} });
});

console.log("\nprovider resolution");
check("智谱 default base url → free flash model", () => {
  assert.equal(detectProvider("https://open.bigmodel.cn/api/paas/v4")?.id, "zhipu");
  assert.equal(resolveModel("https://open.bigmodel.cn/api/paas/v4", ""), "glm-4.7-flash");
  assert.equal(resolveModel("https://open.bigmodel.cn/api/paas/v4", "glm-4.7"), "glm-4.7");
  assert.equal(resolveModel("https://open.bigmodel.cn/api/paas/v4", "  "), "glm-4.7-flash");
});

check("other providers resolve their own defaults", () => {
  assert.equal(resolveModel("https://api.deepseek.com", ""), "deepseek-chat");
  assert.equal(resolveModel("https://api.openai.com/v1", ""), "gpt-4o-mini");
  assert.equal(resolveModel("http://localhost:11434/v1", ""), "");
  assert.equal(resolveModel("https://example.com/v1", ""), "");
});

check("the on-device model is the only local option", () => {
  assert.deepEqual(
    PROVIDERS.filter((provider) => provider.local).map((provider) => provider.id),
    ["device"],
  );
  assert.equal(detectProvider("http://localhost:11434/v1"), null, "Ollama is no longer preset");
});

check("describeModel marks the free default as default", () => {
  const info = describeModel("https://open.bigmodel.cn/api/paas/v4", "glm-4.7-flash");
  assert.equal(info.model, "glm-4.7-flash");
  assert.equal(info.provider, "智谱 BigModel");
  assert.equal(info.isDefault, true);
  assert.equal(info.free, true);

  const custom = describeModel("https://open.bigmodel.cn/api/paas/v4", "glm-4.7");
  assert.equal(custom.model, "glm-4.7");
  assert.equal(custom.isDefault, false);

  const empty = describeModel("https://open.bigmodel.cn/api/paas/v4", "");
  assert.equal(empty.model, "glm-4.7-flash");
  assert.equal(empty.isDefault, true);
});

check("endpoint building is idempotent", () => {
  assert.equal(
    endpointFor("https://open.bigmodel.cn/api/paas/v4"),
    "https://open.bigmodel.cn/api/paas/v4/chat/completions",
  );
  assert.equal(
    endpointFor("https://open.bigmodel.cn/api/paas/v4/"),
    "https://open.bigmodel.cn/api/paas/v4/chat/completions",
  );
  assert.equal(
    endpointFor("https://api.openai.com/v1/chat/completions"),
    "https://api.openai.com/v1/chat/completions",
  );
});

await checkAsync("provider without a default model fails before the network", async () => {
  const before = fetchCalls;
  await assert.rejects(
    () =>
      classifyBatch([{ id: 1, title: "x", domain: "example.com" }], categories, {
        baseUrl: "http://localhost:11434/v1",
        model: "",
        apiKey: "k",
        jsonMode: true,
        timeoutMs: 5000,
      }),
    /请在设置里填一个模型名/,
  );
  assert.equal(fetchCalls, before);
});

console.log("\nauto trigger");
const autoSettings = (patch = {}) => ({
  auto: {
    enabled: true,
    threshold: 15,
    minPendingTabs: 3,
    cooldownMinutes: 5,
    onNewWindow: true,
    ...patch,
  },
});

check("normal window must reach the tab threshold", () => {
  assert.equal(shouldOrganize({ tabCount: 14, pendingCount: 5, settings: autoSettings() }), false);
  assert.equal(shouldOrganize({ tabCount: 15, pendingCount: 5, settings: autoSettings() }), true);
  assert.equal(shouldOrganize({ tabCount: 30, pendingCount: 2, settings: autoSettings() }), false);
});

check("a new window ignores the tab threshold", () => {
  assert.equal(
    shouldOrganize({ tabCount: 2, pendingCount: 2, settings: autoSettings(), isNewWindow: true }),
    true,
  );
  assert.equal(
    shouldOrganize({ tabCount: 2, pendingCount: 1, settings: autoSettings(), isNewWindow: true }),
    false,
  );
});

check("a new window still respects cooldown and the toggle", () => {
  const now = 1_000_000;
  assert.equal(
    shouldOrganize({
      tabCount: 2,
      pendingCount: 2,
      settings: autoSettings(),
      isNewWindow: true,
      lastRunAt: now - 1000,
      now,
    }),
    false,
  );
  assert.equal(
    shouldOrganize({
      tabCount: 2,
      pendingCount: 2,
      settings: autoSettings({ onNewWindow: false }),
      isNewWindow: true,
    }),
    false,
  );
});

check("disabled auto mode never runs", () => {
  assert.equal(
    shouldOrganize({ tabCount: 40, pendingCount: 10, settings: autoSettings({ enabled: false }) }),
    false,
  );
});

console.log("\nnew tab classification");

await checkAsync("a new tab is classified and grouped the moment it loads", async () => {
  for (const tab of tabs) tab.groupId = -1;
  groups.length = 0;

  await chromeStub.storage.local.set({
    settings: {
      mode: "detail",
      auto: { enabled: true, onNewTab: true },
      behavior: { onlyUngrouped: false },
      llm: { enabled: true, apiKey: "k" },
    },
  });

  tabs.push({ id: 42, windowId: 1, index: 20, title: "Claude 文档", url: "https://doc.claude.com/docs", pinned: false, groupId: -1 });
  const first = await classifyOneTab({ tabId: 42, windowId: 1 });

  assert.equal(first.ok, true);
  assert.equal(first.categoryId, "docs", "doc.claude.com is documentation, not an AI tool");
  assert.equal(first.source, "rule");
  assert.equal(first.created, true);
  assert.notEqual(tabs.find((tab) => tab.id === 42).groupId, -1);

  tabs.push({ id: 43, windowId: 1, index: 21, title: "接口说明", url: "https://doc.claude.com/api", pinned: false, groupId: -1 });
  const second = await classifyOneTab({ tabId: 43, windowId: 1 });

  assert.equal(second.ok, true);
  assert.equal(second.created, false, "the existing 文档 group is reused");
  assert.equal(second.groupId, first.groupId);
});

await checkAsync("a tab that navigates to another site follows the page", async () => {
  // The tab used to be an AI page and now shows a GitHub repo, but it still
  // carries the group id of 「AI」.
  groups.push({ id: 701, windowId: 1, title: "AI", color: "purple", collapsed: false });
  tabs.push({ id: 46, windowId: 1, index: 24, title: "openai/gpt-4", url: "https://github.com/openai/gpt-4", pinned: false, groupId: 701 });

  const moved = await classifyOneTab({ tabId: 46, windowId: 1 });

  assert.equal(moved.ok, true);
  assert.equal(moved.categoryId, "dev", "the new page decides, not the old group");
  const tab = tabs.find((item) => item.id === 46);
  assert.notEqual(tab.groupId, 701, "it left the AI group");
  assert.equal(groups.find((group) => group.id === tab.groupId).title, "开发");
});

await checkAsync("a tab already in the right group is not moved", async () => {
  tabs.push({ id: 47, windowId: 1, index: 25, title: "openai/gpt-4", url: "https://github.com/openai/gpt-4", pinned: false, groupId: 701 });
  const devGroup = groups.find((group) => group.title === "开发");
  tabs.find((item) => item.id === 47).groupId = devGroup.id;

  const same = await classifyOneTab({ tabId: 47, windowId: 1 });
  assert.equal(same.ok, false);
  assert.equal(same.reason, "already-correct");
  assert.equal(tabs.find((item) => item.id === 47).groupId, devGroup.id);
});

await checkAsync("a tab in a hand-made group is left alone", async () => {
  groups.push({ id: 702, windowId: 1, title: "我的收藏", color: "grey", collapsed: false });
  tabs.push({ id: 44, windowId: 1, index: 22, title: "随手记", url: "https://example.com/x", pinned: false, groupId: 702 });

  const result = await classifyOneTab({ tabId: 44, windowId: 1 });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "already-grouped");
});

await checkAsync("the new-tab switch can turn it off", async () => {
  await chromeStub.storage.local.set({
    settings: {
      mode: "detail",
      auto: { enabled: true, onNewTab: false },
      behavior: { onlyUngrouped: false },
      llm: { enabled: true, apiKey: "k" },
    },
  });

  tabs.push({ id: 45, windowId: 1, index: 23, title: "Claude 文档", url: "https://doc.claude.com/guide", pinned: false, groupId: -1 });
  const result = await classifyOneTab({ tabId: 45, windowId: 1 });

  assert.equal(result.ok, false);
  assert.equal(result.reason, "new-tab-off");
});

console.log("\ndevice provider");
check("device base url resolves to the on-device model", () => {
  assert.equal(detectProvider("device://gemini-nano")?.id, "device");
  assert.equal(isDeviceBaseUrl("device://gemini-nano"), true);
  assert.equal(isDeviceBaseUrl("https://open.bigmodel.cn/api/paas/v4"), false);
  assert.equal(resolveModel("device://gemini-nano", ""), "gemini-nano");
  assert.equal(llmConfigured({ enabled: true, baseUrl: "device://gemini-nano", apiKey: "" }), true);
  assert.equal(llmConfigured({ enabled: false, baseUrl: "device://gemini-nano", apiKey: "" }), false);
  assert.equal(llmConfigured({ enabled: true, baseUrl: "https://api.deepseek.com", apiKey: "" }), false);
});

await checkAsync("device path classifies without any network call", async () => {
  resetDeviceSession();
  let prompts = 0;

  globalThis.LanguageModel = {
    async availability() {
      return "available";
    },
    async create() {
      return {
        async prompt(_text, options) {
          prompts += 1;
          assert.ok(options?.responseConstraint, "structured output should be requested");
          return JSON.stringify({ results: [{ id: "5", category: "其他" }] });
        },
        destroy() {},
      };
    },
  };

  const before = fetchCalls;
  const out = await classifyBatch(
    [{ id: 5, title: "随便看看", domain: "example.com" }],
    categories,
    { baseUrl: "device://gemini-nano", model: "", apiKey: "", enabled: true, jsonMode: false, timeoutMs: 5000 },
  );

  assert.equal(fetchCalls, before, "device mode must not hit the network");
  assert.equal(prompts, 1);
  assert.equal(out.get(5), "other");

  delete globalThis.LanguageModel;
  resetDeviceSession();
});

await checkAsync("missing device API fails with a clear message", async () => {
  resetDeviceSession();
  delete globalThis.LanguageModel;
  await assert.rejects(
    () =>
      classifyBatch([{ id: 1, title: "x", domain: "example.com" }], categories, {
        baseUrl: "device://gemini-nano",
        model: "",
        apiKey: "",
        enabled: true,
        jsonMode: false,
        timeoutMs: 5000,
      }),
    /没有提供设备端 AI/,
  );
});

await checkAsync("device model that is not downloaded refuses to run", async () => {
  resetDeviceSession();
  globalThis.LanguageModel = {
    async availability() {
      return "downloadable";
    },
    async create() {
      throw new Error("create() must not be called before the download finishes");
    },
  };

  await assert.rejects(
    () =>
      classifyBatch([{ id: 1, title: "x", domain: "example.com" }], categories, {
        baseUrl: "device://gemini-nano",
        model: "",
        apiKey: "",
        enabled: true,
        jsonMode: false,
        timeoutMs: 5000,
      }),
    /还没下载/,
  );

  delete globalThis.LanguageModel;
  resetDeviceSession();
});

await checkAsync("probe reports an installed device model", async () => {
  resetDeviceSession();
  globalThis.LanguageModel = {
    async availability() {
      return "available";
    },
    async params() {
      return { defaultTopK: 3, maxTopK: 8, defaultTemperature: 1, maxTemperature: 2 };
    },
    async create() {
      throw new Error("create() is not needed for a probe");
    },
  };

  const report = await probeDevice();
  assert.equal(report.installed, true);
  assert.equal(report.state, "available");
  assert.equal(report.api, "LanguageModel");
  assert.equal(report.params.defaultTopK, 3);
  assert.equal(report.note, null);

  delete globalThis.LanguageModel;
  resetDeviceSession();
});

await checkAsync("probe names the browser version when the API is missing", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    value: { userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/132.0.6834.83 Safari/537.36" },
    configurable: true,
  });

  const report = await probeDevice();
  assert.equal(report.installed, false);
  assert.equal(report.api, null);
  assert.equal(report.browser.name, "Chrome");
  assert.equal(report.browser.major, 132);
  assert.match(report.note, /132/);

  if (descriptor) Object.defineProperty(globalThis, "navigator", descriptor);
  else delete globalThis.navigator;
});

await checkAsync("probe blames Edge, not the version, when Edge hides the API", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    value: {
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
    },
    configurable: true,
  });

  const report = await probeDevice();
  assert.equal(report.browser.name, "Edge");
  assert.equal(report.browser.major, 140);
  assert.equal(report.installed, false);
  assert.match(report.note, /Edge/);

  if (descriptor) Object.defineProperty(globalThis, "navigator", descriptor);
  else delete globalThis.navigator;
});

const deviceSettings = {
  baseUrl: "device://gemini-nano",
  model: "",
  apiKey: "",
  enabled: true,
  jsonMode: false,
  timeoutMs: 5000,
};

await checkAsync("an unsupported device request explains itself", async () => {
  resetDeviceSession();
  globalThis.LanguageModel = {
    async availability() {
      return "available";
    },
    async create() {
      return {
        async prompt() {
          const error = new Error("language zh is not supported by this model");
          error.name = "NotSupportedError";
          throw error;
        },
      };
    },
  };

  await assert.rejects(
    () => classifyBatch([{ id: 1, title: "x", domain: "example.com" }], categories, deviceSettings),
    /language zh is not supported/,
  );

  delete globalThis.LanguageModel;
  resetDeviceSession();
});

await checkAsync("a stale device session is rebuilt when the API says unsupported", async () => {
  resetDeviceSession();
  let creates = 0;

  globalThis.LanguageModel = {
    async availability() {
      return "available";
    },
    async create() {
      creates += 1;
      if (creates === 1) {
        return {
          async prompt() {
            const error = new Error("session created by an older model build");
            error.name = "NotSupportedError";
            throw error;
          },
        };
      }
      return { async prompt() { return '{"results":[{"id":"1","category":"开发"}]}'; } };
    },
  };

  const result = await classifyBatch(
    [{ id: 1, title: "repo", domain: "github.com" }],
    categories,
    deviceSettings,
  );

  assert.equal(result.get(1), "dev");
  assert.equal(creates, 2, "the stale session must be replaced");

  delete globalThis.LanguageModel;
  resetDeviceSession();
});

await checkAsync("the probe reports whether Chinese is supported", async () => {
  resetDeviceSession();
  globalThis.LanguageModel = {
    async availability(options) {
      const language = options?.expectedInputs?.[0]?.languages?.[0];
      return language === "zh" ? "unavailable" : "available";
    },
    async params() {
      return {};
    },
    async create() {
      throw new Error("not needed");
    },
  };

  const report = await probeDevice();
  assert.equal(report.languages.zh, "unavailable");
  assert.equal(report.languages.en, "available");

  delete globalThis.LanguageModel;
  resetDeviceSession();
});

console.log("\n400 degradation");

const attempts = [];
globalThis.fetch = async (_url, options) => {
  attempts.push(JSON.parse(options.body));
  if (attempts.length === 1) {
    return {
      ok: false,
      status: 400,
      text: async () => '{"error":{"message":"response_format is not supported"}}',
    };
  }
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({ choices: [{ message: { content: '{"results":[{"id":"1","category":"开发"}]}' } }] }),
  };
};

const degraded = await classifyBatch(
  [{ id: 1, title: "repo", domain: "github.com" }],
  categories,
  { baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "", apiKey: "k", jsonMode: true, timeoutMs: 5000 },
);

check("drops response_format first, keeps thinking disabled", () => {
  assert.equal(attempts.length, 2);
  assert.ok(attempts[0].response_format);
  assert.equal(attempts[1].response_format, undefined);
  assert.deepEqual(attempts[1].thinking, { type: "disabled" });
  assert.equal(attempts[1].model, "glm-4.7-flash");
  assert.equal(degraded.get(1), "dev");
});

console.log("\nzhipu stability");

function okBody(content, finish = "stop") {
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }] }),
  };
}

const stabilitySettings = {
  baseUrl: "https://open.bigmodel.cn/api/paas/v4",
  model: "",
  apiKey: "k",
  jsonMode: true,
  timeoutMs: 5000,
  retryBaseMs: 1,
};

check("matches a category label with punctuation and spacing", () => {
  const cats = [
    { id: "dev", name: "开发工具" },
    { id: "other", name: "其他", fallback: true },
  ];
  const parsed = parseClassification(
    '{"results":[{"id":"7","category":" 开发工具。 "}]}',
    [{ id: 7 }],
    cats,
  );
  assert.equal(parsed.get(7), "dev");
});

await checkAsync("retries a throttled request instead of dropping parameters", async () => {
  const calls = [];
  globalThis.fetch = async (_url, options) => {
    calls.push(JSON.parse(options.body));
    if (calls.length === 1) {
      return { ok: false, status: 429, text: async () => '{"error":{"message":"rate limit"}}' };
    }
    return okBody('{"results":[{"id":"1","category":"开发"}]}');
  };

  const result = await classifyBatch(
    [{ id: 1, title: "repo", domain: "github.com" }],
    categories,
    stabilitySettings,
  );

  assert.equal(result.get(1), "dev");
  assert.equal(calls.length, 2);
  assert.ok(calls[1].response_format, "a 429 must not change the request parameters");
});

await checkAsync("a rejected key fails fast, without retries or degradation", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return { ok: false, status: 401, text: async () => '{"error":{"message":"invalid api key"}}' };
  };

  await assert.rejects(
    () =>
      classifyBatch([{ id: 1, title: "x", domain: "example.com" }], categories, stabilitySettings),
    /API Key 无效/,
  );
  assert.equal(calls, 1);
});

await checkAsync("asks again for the tabs the model skipped", async () => {
  let calls = 0;
  globalThis.fetch = async (_url, options) => {
    calls += 1;
    const body = JSON.parse(options.body);
    const ids = [...body.messages[1].content.matchAll(/id=(\d+)/g)].map((match) => match[1]);
    return okBody(JSON.stringify({ results: [{ id: ids[0], category: "开发" }] }));
  };

  const result = await classifyBatch(
    [
      { id: 1, title: "a", domain: "a.com" },
      { id: 2, title: "b", domain: "b.com" },
      { id: 3, title: "c", domain: "c.com" },
    ],
    categories,
    stabilitySettings,
  );

  assert.equal(result.size, 3);
  assert.ok(calls >= 2, "the skipped tabs must be requested again");
});

await checkAsync("the prompt carries the path and the rule engine's guess", async () => {
  globalThis.fetch = async (_url, options) => {
    lastRequestBody = JSON.parse(options.body);
    return okBody('{"results":[{"id":"42","category":"其他"}]}');
  };

  await classifyBatch(
    [{ id: 42, title: "收件箱", domain: "example.com", host: "example.com", path: "/x" }],
    categories,
    stabilitySettings,
    { thresholds },
  );

  const line = lastRequestBody.messages[1].content;
  assert.match(line, /站点：example\.com/);
  assert.match(line, /路径：\/x/);
  assert.match(line, /规则参考：工作协作/);
  assert.match(lastRequestBody.messages[0].content, /标题里出现某个产品名/);
});

await checkAsync("the model list is read from /models", async () => {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, auth: options?.headers?.Authorization });
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          data: [{ id: "glm-4.7" }, { id: "glm-4.7-flash" }, { id: "glm-4.7" }],
        }),
    };
  };

  const models = await fetchModelList({
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    apiKey: "k",
  });

  assert.deepEqual(models, ["glm-4.7", "glm-4.7-flash"], "duplicates are removed");
  assert.equal(calls[0].url, "https://open.bigmodel.cn/api/paas/v4/models");
  assert.equal(calls[0].auth, "Bearer k");

  const device = await fetchModelList({ baseUrl: "device://gemini-nano", apiKey: "" });
  assert.deepEqual(device, ["gemini-nano"]);
  assert.equal(calls.length, 1, "the device path never touches the network");
});

await checkAsync("a tab the model dumped into 其他 gets a stricter second opinion", async () => {
  const bodies = [];
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    bodies.push(body);
    const ids = [...body.messages[1].content.matchAll(/id=(\d+)/g)].map((match) => match[1]);
    const category = bodies.length === 1 ? "其他" : "AI";
    return okBody(JSON.stringify({ results: ids.map((id) => ({ id, category })) }));
  };

  const result = await classifyBatch(
    [{ id: 7, title: "WorkBuddy", domain: "workbuddy.ai", host: "www.workbuddy.ai", path: "/" }],
    categories,
    stabilitySettings,
    { thresholds },
  );

  assert.equal(result.get(7), "ai", "the second pass replaces 其他 with a real category");
  assert.equal(bodies.length, 2, "exactly one extra request");
  assert.match(bodies[1].messages[0].content, /复核/, "the second prompt is the strict one");
});

await checkAsync("the prompt reads meaning out of domain names", async () => {
  lastRequestBody = null;
  globalThis.fetch = async (_url, options) => {
    lastRequestBody = JSON.parse(options.body);
    return okBody('{"results":[{"id":"8","category":"开发"}]}');
  };

  await classifyBatch(
    [{ id: 8, title: "WorkBuddy", domain: "workbuddy.ai", host: "www.workbuddy.ai", path: "/" }],
    categories,
    stabilitySettings,
    { thresholds },
  );

  const system = lastRequestBody.messages[0].content;
  assert.match(system, /按词拆开读/);
  assert.match(system, /最后手段/);
  assert.match(system, /workbuddy\.ai/);
});

await checkAsync("tabs that share a site are asked once and fanned out", async () => {
  let calls = 0;
  let seen = [];

  globalThis.fetch = async (_url, options) => {
    calls += 1;
    const body = JSON.parse(options.body);
    seen = [...body.messages[1].content.matchAll(/id=(\d+)/g)].map((match) => match[1]);
    return okBody(JSON.stringify({ results: seen.map((id) => ({ id, category: "开发" })) }));
  };

  const result = await classifyBatch(
    [
      { id: 21, title: "a", domain: "github.com", host: "github.com", url: "https://github.com/a/x", path: "/a/x" },
      { id: 22, title: "b", domain: "github.com", host: "github.com", url: "https://github.com/a/y", path: "/a/y" },
      { id: 23, title: "c", domain: "github.com", host: "github.com", url: "https://github.com/b/z", path: "/b/z" },
    ],
    categories,
    stabilitySettings,
    { thresholds },
  );

  assert.equal(calls, 1, "one request for the whole batch");
  assert.deepEqual(seen.sort(), ["21", "23"], "one probe per domain + first path segment");
  assert.equal(result.get(21), "dev");
  assert.equal(result.get(22), "dev", "same bucket as tab 21, filled in locally");
  assert.equal(result.get(23), "dev");
});

console.log("\nlocalization");

check("locale follows the browser language", () => {
  assert.equal(locale(), "zh_CN");
  assert.equal(t("简单整理"), "简单整理", "Chinese is the identity dictionary");
  assert.equal(t("no such key"), "no such key", "missing keys fall back to the source");
  assert.equal(t("{n} 个标签页 · {k} 个分组 · {s}s", { n: 3, k: 2, s: "1.0" }), "3 个标签页 · 2 个分组 · 1.0s");
});

console.log("\ntemporary groups");

await checkAsync("groups this session created are marked as ours", async () => {
  for (const tab of tabs) tab.groupId = -1;
  groups.length = 0;

  const applied = await applyPlan(
    1,
    [{ categoryId: "dev", name: "开发", color: "blue", tabIds: [1], tabs: [{ id: 1, groupId: -1 }] }],
    {},
  );

  assert.equal(await isOurGroup(applied[0].groupId), true);
  assert.equal(await isOurGroup(999999), false, "an unknown id is not ours");
});

await checkAsync("a restart dissolves category groups but keeps hand-made ones", async () => {
  for (const tab of tabs) tab.groupId = -1;
  groups.length = 0;

  groups.push({ id: 500, windowId: 1, title: "文档", color: "cyan", collapsed: false });
  groups.push({ id: 501, windowId: 1, title: "这周要读", color: "grey", collapsed: false });
  tabs.push({ id: 60, windowId: 1, index: 30, title: "a", url: "https://a.com/", pinned: false, groupId: 500 });
  tabs.push({ id: 61, windowId: 1, index: 31, title: "b", url: "https://b.com/", pinned: false, groupId: 501 });

  const released = await dissolveManagedGroups(categories);

  assert.equal(released, 1);
  assert.equal(tabs.find((tab) => tab.id === 60).groupId, -1, "the category group is dissolved");
  assert.equal(tabs.find((tab) => tab.id === 61).groupId, 501, "a custom group is left alone");
});

await checkAsync("groups titled with an old category name are still dissolved", async () => {
  for (const tab of tabs) tab.groupId = -1;
  groups.length = 0;
  groups.push({ id: 810, windowId: 1, title: "AI 工具", color: "purple", collapsed: false });
  tabs.push({ id: 91, windowId: 1, index: 70, title: "x", url: "https://x.com/", pinned: false, groupId: 810 });

  const released = await dissolveManagedGroups(categories, { extraTitles: ["AI 工具"] });

  assert.equal(released, 1);
  assert.equal(tabs.find((tab) => tab.id === 91).groupId, -1);
});

console.log("\nlearning");

await checkAsync("a model answer becomes a rule for next time", async () => {
  for (const tab of tabs) tab.groupId = -1;
  groups.length = 0;
  await clearCache();

  await chromeStub.storage.local.set({
    settings: {
      mode: "detail",
      behavior: { onlyUngrouped: false, learnDomains: true },
      llm: { enabled: true, apiKey: "k" },
    },
  });

  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return okBody('{"results":[{"id":"5","category":"购物"}]}');
  };

  const first = await organizeWindow({ windowId: 1, dryRun: false, trigger: "manual", force: true });
  assert.equal(first.learned, 1, "one site learned");

  const stored = (await chromeStub.storage.local.get("settings")).settings;
  const updated = normalizeCategories(stored.categories);
  const shop = updated.find((cat) => cat.id === "shop");
  assert.ok(shop.domains.includes("example.com/foo"), "host + first path segment is saved");

  // The rule engine now answers for that site on its own.
  const ruled = classifyByRules(
    {
      title: "随便看看",
      url: "https://example.com/foo",
      host: "example.com",
      domain: "example.com",
      path: "/foo",
    },
    updated,
    DEFAULT_SETTINGS.rules,
  );
  assert.equal(ruled.categoryId, "shop");
  assert.equal(ruled.confident, true, "the learned rule is confident, no model needed");
});

await checkAsync("「其他」 is never written into the rules", async () => {
  for (const tab of tabs) tab.groupId = -1;
  groups.length = 0;
  await clearCache();

  await chromeStub.storage.local.set({
    settings: {
      mode: "detail",
      behavior: { onlyUngrouped: false, learnDomains: true },
      llm: { enabled: true, apiKey: "k" },
    },
  });

  tabs.push({
    id: 80, windowId: 1, index: 50, title: "unknown", url: "https://mystery.example/x", pinned: false, groupId: -1,
  });
  globalThis.fetch = async () => okBody('{"results":[{"id":"80","category":"其他"}]}');

  const report = await organizeWindow({ windowId: 1, dryRun: false, trigger: "manual", force: true });
  assert.equal(report.learned, 0);

  const stored = (await chromeStub.storage.local.get("settings")).settings;
  const other = normalizeCategories(stored.categories).find((cat) => cat.id === "other");
  assert.equal(other.domains.length, 0, "the fallback bucket stays empty");
});

await checkAsync("learning can be switched off", async () => {
  for (const tab of tabs) tab.groupId = -1;
  groups.length = 0;
  await clearCache();

  await chromeStub.storage.local.set({
    settings: {
      mode: "detail",
      behavior: { onlyUngrouped: false, learnDomains: false },
      llm: { enabled: true, apiKey: "k" },
    },
  });

  tabs.push({
    id: 81, windowId: 1, index: 51, title: "y", url: "https://nolearn.example/y", pinned: false, groupId: -1,
  });
  globalThis.fetch = async () => okBody('{"results":[{"id":"81","category":"开发"}]}');

  const report = await organizeWindow({ windowId: 1, dryRun: false, trigger: "manual", force: true });
  assert.equal(report.learned, 0);
});

await checkAsync("does not learn a domain another rule already covers", async () => {
  for (const tab of tabs) tab.groupId = -1;
  groups.length = 0;
  await clearCache();

  await chromeStub.storage.local.set({
    settings: {
      mode: "detail",
      behavior: { onlyUngrouped: false, learnDomains: true },
      llm: { enabled: true, apiKey: "k" },
    },
  });

  tabs.push({
    id: 90, windowId: 1, index: 60, title: "Google", url: "https://www.google.com/search?q=x", pinned: false, groupId: -1,
  });
  globalThis.fetch = async () => okBody('{"results":[{"id":"90","category":"阅读社区"}]}');

  const report = await organizeWindow({ windowId: 1, dryRun: false, trigger: "manual", force: true });

  // mail.google.com / docs.google.com already exist, so a bare google.com rule
  // would swallow them; nothing is learned.
  assert.equal(report.learned, 0);
});

console.log(`\n${passed} checks passed.`);