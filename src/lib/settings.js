import { deepMerge, isPlainObject } from "./util.js";
import { t } from "./i18n.js";

export const CHROME_COLORS = ["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"];

export const COLOR_LABELS = {
  grey: "灰",
  blue: "蓝",
  red: "红",
  yellow: "黄",
  green: "绿",
  pink: "粉",
  purple: "紫",
  cyan: "青",
  orange: "橙",
};

export const DEFAULT_CATEGORIES = [
  {
    id: "dev",
    name: t("开发"),
    color: "blue",
    hint: t("写代码、调试、代码托管、包管理、数据库、部署、API 参考"),
    domains: [
      "github.com", "gitlab.com", "gitee.com", "bitbucket.org", "stackoverflow.com",
      "stackexchange.com", "developer.mozilla.org", "npmjs.com", "pypi.org", "crates.io",
      "hub.docker.com", "kubernetes.io", "vercel.com", "netlify.com", "cloudflare.com",
      "developer.chrome.com", "dev.to", "segmentfault.com", "juejin.cn", "csdn.net",
      "postman.com", "regex101.com", "json.cn", "localhost", "127.0.0.1",
    ],
    keywords: [
      "pull request", "merge request", "commit", "branch", "issue", "api", "sdk", "docker",
      "kubernetes", "npm", "webpack", "vite", "typescript", "python", "rust", "golang",
      "regex", "traceback", "exception", "编译", "报错", "部署", "接口", "源码",
    ],
    urlPatterns: ["/pull/", "/issues/", "/blob/", "/commit/", "/tree/", "/releases/", "/docs/"],
  },
  {
    id: "docs",
    name: t("文档"),
    color: "cyan",
    hint: t("产品文档、说明书、规范、RFC、知识库、wiki、教程与指南；Google Docs、飞书文档、语雀、Notion、Confluence 上的页面一律归这里"),
    domains: [
      "readthedocs.io", "docs.rs", "notion.so", "notion.site", "yuque.com",
      "confluence.atlassian.com", "atlassian.net/wiki", "wikipedia.org", "wikimedia.org",
      "gitbook.io", "docs.google.com", "docs.qq.com", "shimo.im", "alidocs.dingtalk.com",
      "feishu.cn/docx", "feishu.cn/wiki", "feishu.cn/docs",
    ],
    keywords: [
      "文档", "手册", "指南", "教程", "规范", "rfc", "wiki", "documentation",
      "getting started", "quickstart", "changelog", "release notes",
      "白皮书", "说明书", "readme", "handbook", "知识库",
    ],
    urlPatterns: ["/docs/", "/wiki/", "/manual/", "/guide/", "/reference/", "/document/", "/docx/", "/handbook/"],
    // A hostname that starts with one of these is a docs site, whatever the
    // parent brand is: doc.claude.com is documentation, not an AI tool.
    hostPrefixes: [
      "doc", "docs", "document", "documentation", "wiki", "handbook",
      "manual", "guide", "guides", "reference", "help", "support", "learn",
    ],
  },
  {
    id: "ai",
    name: t("AI"),
    color: "purple",
    hint: t("对话式 AI、大模型平台、提示词、模型托管与推理服务；关于 AI 的文章和文档不算，归「文档」或「阅读社区」"),
    domains: [
      "chatgpt.com", "chat.openai.com", "openai.com", "claude.ai", "anthropic.com",
      "gemini.google.com", "chat.deepseek.com", "deepseek.com", "kimi.moonshot.cn",
      "moonshot.cn", "tongyi.aliyun.com", "doubao.com", "yiyan.baidu.com",
      "perplexity.ai", "poe.com", "huggingface.co", "modelscope.cn", "openrouter.ai",
      "midjourney.com", "cursor.com",
    ],
    keywords: [
      "gpt", "chatgpt", "claude", "gemini", "deepseek", "kimi", "通义", "文心一言",
      "豆包", "大模型", "提示词", "prompt", "llm", "inference", "微调", "fine-tune",
    ],
    urlPatterns: ["/chat/"],
  },
  {
    id: "work",
    name: t("工作协作"),
    color: "yellow",
    hint: t("即时通讯、邮件、日历、任务与项目管理、在线协作"),
    domains: [
      "feishu.cn", "larksuite.com", "slack.com", "teams.microsoft.com", "dingtalk.com",
      "work.weixin.qq.com", "zoom.us", "meeting.tencent.com", "jira.atlassian.com",
      "trello.com", "asana.com", "linear.app", "mail.google.com", "outlook.live.com",
      "outlook.office.com", "mail.qq.com", "mail.163.com", "calendar.google.com",
    ],
    keywords: [
      "收件箱", "inbox", "邮件", "会议", "日程", "待办", "任务", "工单", "jira",
      "sprint", "okr", "周报", "审批", "考勤",
    ],
    urlPatterns: ["/mail/", "/inbox/", "/calendar/"],
  },
  {
    id: "read",
    name: t("浏览"),
    color: "green",
    hint: t("问答、论坛、博客、新闻资讯与长文阅读：知乎、V2EX、Reddit、Hacker News、少数派、Medium"),
    domains: [
      "zhihu.com", "v2ex.com", "reddit.com", "news.ycombinator.com", "sspai.com",
      "36kr.com", "medium.com", "substack.com", "producthunt.com", "jianshu.com",
      // Search engines: the result page is "browsing" no matter what was typed
      // into the box, so a title like "iPhone 价格 - Google 搜索" is not 购物.
      "google.com", "bing.com", "baidu.com", "duckduckgo.com", "search.brave.com",
      "yandex.com", "ecosia.org", "startpage.com", "sogou.com", "so.com",
    ],
    keywords: ["回答", "提问", "论坛", "博客", "专栏", "新闻", "资讯", "文章", "长文", "问答"],
    urlPatterns: ["/p/", "/post/", "/article/", "/question/"],
  },
  {
    id: "social",
    name: t("社交媒体"),
    color: "red",
    hint: t("社交平台、个人动态流、短内容与图片分享：X、微博、小红书、豆瓣、贴吧、Instagram、LinkedIn"),
    domains: [
      "x.com", "twitter.com", "weibo.com", "xiaohongshu.com", "douban.com",
      "tieba.baidu.com", "instagram.com", "facebook.com", "threads.net",
      "bsky.app", "linkedin.com", "mastodon.social",
    ],
    keywords: ["动态", "关注", "粉丝", "转发", "点赞", "热搜", "超话", "个人主页", "feed", "timeline"],
    urlPatterns: ["/status/", "/explore"],
  },
  {
    id: "media",
    name: t("影音娱乐"),
    color: "pink",
    hint: t("视频、音乐、直播、播客、游戏与流媒体"),
    domains: [
      "youtube.com", "youtu.be", "bilibili.com", "netflix.com", "spotify.com",
      "music.163.com", "y.qq.com", "v.qq.com", "iqiyi.com", "youku.com", "douyin.com",
      "twitch.tv", "podcasts.apple.com", "xiaoyuzhoufm.com", "store.steampowered.com",
    ],
    keywords: ["视频", "播放", "直播", "音乐", "歌单", "专辑", "播客", "电影", "剧集", "弹幕", "游戏"],
    urlPatterns: ["/watch", "/video/", "/playlist/", "/album/"],
  },
  {
    id: "shop",
    name: t("购物"),
    color: "orange",
    hint: t("电商平台、商品详情、订单与比价"),
    domains: [
      "taobao.com", "tmall.com", "jd.com", "pinduoduo.com", "1688.com", "amazon.com",
      "amazon.cn", "ebay.com", "aliexpress.com", "shopee.com", "suning.com", "vip.com",
      "smzdm.com",
    ],
    keywords: ["购物车", "下单", "订单", "优惠", "折扣", "包邮", "库存", "价格", "购买", "比价", "秒杀"],
    urlPatterns: ["/item/", "/product/", "/cart", "/order"],
  },
  {
    id: "other",
    name: t("其他"),
    color: "grey",
    hint: t("以上类别都不合适时使用"),
    fallback: true,
    domains: [],
    keywords: [],
    urlPatterns: [],
  },
];

export const MODES = {
  quick: {
    id: "quick",
    label: t("简单整理"),
    tagline: t("只用本地规则，瞬间完成"),
    description: t("不调用模型，只把有把握的标签页归类。拿不准的留在原地，同一类别至少 2 个才建组。"),
    useLlm: false,
    useFallback: false,
    minGroupSize: 2,
  },
  detail: {
    id: "detail",
    label: t("细致整理"),
    tagline: t("规则 + AI，尽量都分好"),
    description: t("拿不准的交给 AI 判断，单个标签页也单独成组。小批次送模型，判断更细，会消耗少量 token。"),
    useLlm: true,
    useFallback: true,
    minGroupSize: 1,
    batchSize: 16,
  },
};

export function resolveMode(settings) {
  return MODES[settings?.mode] ?? MODES.detail;
}

export const DEFAULT_SETTINGS = {
  version: 6,
  mode: "detail",
  categories: DEFAULT_CATEGORIES,
  auto: {
    enabled: true,
    threshold: 15,
    minPendingTabs: 3,
    cooldownMinutes: 5,
    onNewWindow: true,
    onNewTab: true,
  },
  behavior: {
    skipPinned: true,
    onlyUngrouped: true,
    collapseGroups: false,
    // Grouping is a per-session arrangement: a restored session starts ungrouped.
    dissolveOnStartup: true,
    // Manual runs reuse cached answers; flipping this re-asks the model every time.
    refreshOnManual: false,
    // Turn model answers into rules so the same site is free next time.
    learnDomains: true,
  },
  rules: {
    confidentScore: 0.75,
    minScore: 0.35,
    margin: 0.25,
  },
  llm: {
    enabled: true,
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    // Empty means "use the provider's free default" (see lib/providers.js).
    model: "",
    apiKey: "",
    // provider id -> key, so switching providers restores what was typed before
    keys: {},
    jsonMode: true,
    timeoutMs: 45000,
  },
};

const STORAGE_KEY = "settings";

/** Bumped when the built-in categories grow, so saved settings pick the new rules up. */
const SETTINGS_VERSION = 6;

/** Sites that moved from 阅读社区 to the new 社交媒体 category in v4. */
const SOCIAL_MOVE = {
  domains: ["x.com", "twitter.com", "weibo.com", "xiaohongshu.com", "douban.com", "tieba.baidu.com"],
  keywords: ["帖子", "评论", "点赞", "转发", "热搜"],
  urlPatterns: ["/status/"],
};

/** Hints we wrote in v1, safe to refresh because the user never saw this text as "theirs". */
const LEGACY_HINTS = {
  docs: ["产品文档、说明书、规范、RFC、知识库、wiki、教程与指南"],
  ai: ["对话式 AI、大模型平台、提示词、模型托管与推理服务"],
  read: ["问答、论坛、博客、社交媒体、新闻资讯与长文阅读"],
};

/**
 * Additive upgrade of the built-in rule lists. Users who saved settings before
 * a category gained domains (Google Docs, Feishu docs…) still get them, while
 * anything they added themselves is kept.
 */
function upgradeBuiltinRules(categories) {
  const defaults = new Map(DEFAULT_CATEGORIES.map((cat) => [cat.id, cat]));
  return categories.map((cat) => {
    const base = defaults.get(cat.id);
    if (!base) return cat;
    const legacyHint = LEGACY_HINTS[cat.id]?.includes(cat.hint);
    return {
      ...cat,
      hint: legacyHint ? base.hint : cat.hint || base.hint,
      domains: [...new Set([...(cat.domains ?? []), ...(base.domains ?? [])])],
      keywords: [...new Set([...(cat.keywords ?? []), ...(base.keywords ?? [])])],
      urlPatterns: [...new Set([...(cat.urlPatterns ?? []), ...(base.urlPatterns ?? [])])],
      hostPrefixes: [...new Set([...(cat.hostPrefixes ?? []), ...(base.hostPrefixes ?? [])])],
    };
  });
}

/**
 * v4: 阅读社区 became 浏览, and social feeds moved to their own 社交媒体
 * category. The id stays "read" so cached answers keep pointing at it.
 */
function upgradeReadSocial(categories) {
  const renamed = categories.map((cat) => {
    if (cat.id !== "read") return cat;
    return {
      ...cat,
      name: cat.name === "阅读社区" ? "浏览" : cat.name,
      domains: (cat.domains ?? []).filter(
        (entry) =>
          !SOCIAL_MOVE.domains.some(
            (domain) => String(entry).toLowerCase() === domain || String(entry).toLowerCase().startsWith(`${domain}/`),
          ),
      ),
      keywords: (cat.keywords ?? []).filter((keyword) => !SOCIAL_MOVE.keywords.includes(keyword)),
      urlPatterns: (cat.urlPatterns ?? []).filter(
        (pattern) => !SOCIAL_MOVE.urlPatterns.includes(pattern),
      ),
    };
  });

  if (renamed.some((cat) => cat.id === "social")) return renamed;

  const social = DEFAULT_CATEGORIES.find((cat) => cat.id === "social");
  if (!social) return renamed;

  const fallback = renamed.find((cat) => cat.fallback);
  const rest = renamed.filter((cat) => !cat.fallback);
  return [...rest, { ...social }, ...(fallback ? [fallback] : [])];
}

/** v6: the AI category is just "AI" now. */
function upgradeAiName(categories) {
  return categories.map((cat) =>
    cat.id === "ai" && cat.name === "AI 工具" ? { ...cat, name: t("AI") } : cat,
  );
}

export function normalizeCategories(list) {
  const source = Array.isArray(list) && list.length ? list : DEFAULT_CATEGORIES;
  const seen = new Set();
  const categories = source.map((raw, index) => {
    const cat = isPlainObject(raw) ? raw : {};
    let id = String(cat.id || `cat${index}`);
    while (seen.has(id)) id = `${id}_`;
    seen.add(id);
    return {
      id,
      name: String(cat.name || `类别 ${index + 1}`).slice(0, 24),
      color: CHROME_COLORS.includes(cat.color) ? cat.color : CHROME_COLORS[index % CHROME_COLORS.length],
      hint: String(cat.hint || "").slice(0, 200),
      fallback: Boolean(cat.fallback),
      domains: toList(cat.domains),
      keywords: toList(cat.keywords),
      urlPatterns: toList(cat.urlPatterns),
      hostPrefixes: toList(cat.hostPrefixes),
    };
  });

  // Exactly one fallback category, and it is always last.
  const fallbackIndex = categories.findIndex((c) => c.fallback);
  const fallback = fallbackIndex >= 0 ? categories.splice(fallbackIndex, 1)[0] : categories.pop();
  fallback.fallback = true;
  fallback.name = fallback.name || "其他";
  for (const cat of categories) cat.fallback = false;
  categories.push(fallback);

  return categories;
}

function toList(value) {
  if (Array.isArray(value)) return [...new Set(value.map((v) => String(v).trim()).filter(Boolean))];
  if (typeof value === "string") {
    return [...new Set(value.split(/[\n,，;；]+/).map((v) => v.trim()).filter(Boolean))];
  }
  return [];
}

export function fallbackCategory(categories) {
  return categories.find((c) => c.fallback) ?? categories[categories.length - 1];
}

export async function getSettings() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const raw = isPlainObject(stored[STORAGE_KEY]) ? stored[STORAGE_KEY] : {};
  const merged = deepMerge(DEFAULT_SETTINGS, raw);
  merged.categories = normalizeCategories(merged.categories);
  merged.llm.apiKey = String(merged.llm.apiKey || "");
  merged.llm.keys = isPlainObject(merged.llm.keys) ? merged.llm.keys : {};

  // One-time, additive: pull new built-in domains/keywords into categories the
  // user saved before those rules existed.
  if ((Number(raw.version) || 0) < SETTINGS_VERSION) {
    merged.version = SETTINGS_VERSION;
    merged.categories = normalizeCategories(upgradeBuiltinRules(merged.categories));
    merged.categories = normalizeCategories(upgradeReadSocial(merged.categories));
    merged.categories = normalizeCategories(upgradeAiName(merged.categories));
    await chrome.storage.local.set({ [STORAGE_KEY]: merged });
  }

  return merged;
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const merged = deepMerge(current, patch);
  merged.categories = normalizeCategories(merged.categories);
  await chrome.storage.local.set({ [STORAGE_KEY]: merged });
  return merged;
}
