/** English. Keys are the Simplified Chinese source strings. */
export default {
  "Tab Sorter 设置": "Tab Sorter Settings",

  "整理模式": "Sorting mode",
  "弹窗顶部也能随时切换。": "You can also switch this from the popup header.",
  "简单整理": "Quick sort",
  "只用本地规则，瞬间完成，不调用模型。拿不准的标签页留在原地，同一类别至少 2 个才建组。":
    "Local rules only, instant, no model calls. Unsure tabs stay put; a category needs at least 2 tabs to form a group.",
  "0 成本 · 秒出结果": "No cost · instant",
  "细致整理": "Careful sort",
  "规则 + AI。小批次逐条判断，站点、路径一起看，单个标签页也单独成组。":
    "Rules + AI. Small batches, reads site and path, and even a single tab gets its own group.",
  "消耗少量 token · 1-3 秒": "Small token cost · 1–3s",

  "只要填 API 地址和 Key，模型会自动选好该服务商的免费档。只有本地规则拿不准的标签页才会发出去，结果按站点缓存 14 天。「简单整理」模式完全不会调用模型。最后一个「设备端 Gemini Nano」在本机运行：完全离线、不需要 Key，首次使用要先下载模型（见下面的卡片）。":
    "Enter a base URL and key and the model field fills in that provider's free tier. Only tabs the local rules cannot place are sent out, and answers are cached per site for 14 days. Quick sort never calls a model. The last option, on-device Gemini Nano, runs locally: fully offline, no key, but the model must be downloaded first (see the card below).",
  "API 地址": "API base URL",
  "显示": "Show",
  "隐藏": "Hide",
  "模型": "Model",
  "读取列表": "Load list",
  "启用 AI 兜底": "Enable AI fallback",
  "请求 JSON 模式": "Request JSON mode",
  "授权访问 API 域名": "Grant API domain",
  "测试连接": "Test connection",

  "设备端 AI": "On-device AI",
  "检测中…": "Checking…",
  "Chrome 138+ 桌面版内置 Gemini Nano，可以完全离线分类：不需要 API Key，标签页标题不出本机。首次使用必须先下载模型（约几 GB），并要求磁盘 ≥ 22 GB、显存 ≥ 4 GB 或内存 ≥ 16 GB。没下载完之前无法使用。":
    "Desktop Chrome 138+ ships Gemini Nano and can classify fully offline: no API key, and tab titles never leave the machine. The model must be downloaded first (a few GB), and the machine needs ≥ 22 GB of disk plus ≥ 4 GB VRAM or ≥ 16 GB RAM. It cannot be used until the download finishes.",
  "浏览器 —": "Browser —",
  "AI 接口 —": "AI API —",
  "模型 —": "Model —",
  "中文 —": "Chinese —",
  "下载模型": "Download model",
  "使用设备端模型": "Use on-device model",
  "重新检测": "Check again",

  "自动整理": "Auto organize",
  "新标签页出现后等 2.5 秒触发一次检查。普通窗口要同时满足下面三个条件；新开的窗口不看标签页总数，只要未分组的标签页够多就直接整理。":
    "A check runs 2.5 seconds after a new tab appears. Normal windows must meet all three conditions below; a newly opened window skips the tab count and is organized as soon as it has enough ungrouped tabs.",
  "窗口标签页达到": "Tabs in window reach",
  "未分组标签页至少": "Ungrouped tabs at least",
  "冷却时间（分钟）": "Cooldown (minutes)",
  "开启自动整理": "Enable auto organize",
  "新窗口出现时立即整理（≥2 个未分组标签页）": "Organize a new window right away (≥ 2 ungrouped tabs)",
  "新标签页加载完立即分类（只动这一个标签页）": "Classify new tabs as they load (that tab only)",

  "整理行为": "Behavior",
  "跳过固定标签页": "Skip pinned tabs",
  "只处理还没分组的标签页": "Only handle ungrouped tabs",
  "整理后折叠分组": "Collapse groups after organizing",
  "分组只在本次会话有效（关闭 Chrome 后自动解除）": "Groups last this session only (removed after Chrome restarts)",
  "每次整理都重新问模型（更耗 token）": "Ask the model on every run (more tokens)",
  "AI 判断后把域名写进规则（下次不再问模型）": "Save AI verdicts as rules (no model next time)",
  "立即解除所有分类分组": "Dissolve all category groups now",

  "分类": "Categories",
  "新增类别": "Add category",
  "恢复默认": "Restore defaults",
  "类别名称会直接成为标签组标题。域名写 mail.google.com 只匹配该站点，写 google.com 匹配整个域。想只匹配某个路径，就在域名后面加一段，例如 feishu.cn/docx 只匹配飞书文档，不会把飞书聊天也算进来。":
    "The category name becomes the group title. A domain entry like <code>mail.google.com</code> matches that host only, while <code>google.com</code> matches the whole domain. To match a path, append it: <code>feishu.cn/docx</code> matches Feishu documents but not Feishu chat.",

  "规则阈值": "Rule thresholds",
  "分数达到「确信阈值」，或超过「最低分」且领先第二名「领先幅度」，就跳过模型调用。":
    "Skip the model when the score reaches the confident threshold, or clears the minimum score by the required margin.",
  "确信阈值": "Confident score",
  "最低分": "Minimum score",
  "领先幅度": "Lead margin",
  "清空分类缓存": "Clear classification cache",

  "– 标签页": "– Tabs",
  "– 分组": "– Groups",
  "– 待整理": "– Pending",
  "整理当前窗口": "Organize this window",
  "预览": "Preview",
  "设置": "Settings",

  "类别名称": "Category name",
  "标签组颜色": "Group color",
  "未命名": "Untitled",
  "自动（服务商默认）": "Auto (provider default)",
  "自定义…": "Custom…",
  "先填 API Key 才能读取模型列表": "Enter an API key to load the model list",
  "读取中…": "Loading…",
  "设备端 Gemini Nano · 免费 · 离线运行 · 不需要 Key": "On-device Gemini Nano · Free · Offline · No key",
  "认不出这个地址，请手填模型名。": "Unknown address — enter a model name.",
  "自定义地址": "Custom address",
  "免费档": "Free tier",
  "默认": "Default",
  "手动指定": "Manual",
  "设备端不需要 API Key": "No API key needed on-device",
  "粘贴服务商的 API Key": "Paste your provider API key",
  "刷新设备端状态": "Refresh device status",
  "测试设备端模型": "Test on-device model",

  "已下载": "Downloaded",
  "没下载": "Not downloaded",
  "下载中": "Downloading",
  "不可用": "Unavailable",
  "未知": "Unknown",
  "正在使用设备端模型": "Using the on-device model",
  "未识别": "Unknown",
  "没找到 Prompt API": "Prompt API not found",
  "支持": "Supported",
  "不支持（这个 build 只能处理英文）": "Not supported (English only in this build)",
  "不支持": "Not supported",
  "需要下载": "Download needed",
  "Gemini Nano 的语言支持是随 Chrome 版本逐步放开的；这一版没有中文，用中文标题分类会被接口拒绝。升级 Chrome 后点「重新检测」，或继续用智谱。":
    "Gemini Nano's language support grows release by release. This build has no Chinese, so Chinese titles are rejected by the API. Check again after upgrading Chrome, or keep using Zhipu.",

  "这个浏览器没有内置 AI 接口": "This browser has no built-in AI API",
  "这台设备不支持设备端模型": "This device does not support the on-device model",
  "已下载，可以使用": "Downloaded and ready",
  "下载中…": "Downloading…",
  "还没下载，需要先下载才能用": "Not downloaded yet — download before use",
  "暂停": "Pause",
  "继续下载": "Resume",
  "准备下载…": "Preparing…",
  "下载完成": "Download complete",
  "已暂停（Chrome 仍会在后台继续下载）": "Paused (Chrome keeps downloading in the background)",
  "无法检测": "Cannot check",
  "API 地址格式不对": "Invalid API base URL",
  "授权被取消": "Permission cancelled",
  "测试中…": "Testing…",
  "先填 API Key": "Enter an API key first",
  "需要先授权访问 API 域名": "Grant the API domain first",
  "解除中…": "Dissolving…",
  "当前没有分类分组": "No category groups right now",

  "新类别": "New category",
  "把所有类别恢复成默认值？自定义的类别会丢失。": "Restore all categories to their defaults? Your custom categories will be lost.",
  "缓存已清空": "Cache cleared",

  "只用本地规则，瞬间完成，拿不准的留在原地。": "Local rules only, instant; unsure tabs stay put.",
  "规则 + AI，小批次逐条判断，单个标签页也建组。": "Rules + AI, small batches; single tabs get groups too.",
  "读不到当前窗口状态": "Cannot read the current window",
  "没配 API Key，细致整理会退化成规则分类，认不出的会进「其他」。":
    "No API key: careful sort falls back to rules and unknowns land in Other.",
  "本地规则（未启用 AI）": "Local rules (AI off)",
  "设备端 Gemini Nano": "On-device Gemini Nano",
  "这个浏览器没有设备端 AI 接口，去设置页换回智谱。":
    "This browser has no on-device AI. Switch back to Zhipu in Settings.",
  "设备端模型还没下载，去设置页「设备端 AI」点「下载模型」。":
    "The on-device model is not downloaded yet. Click Download model in Settings.",

  "这个窗口没有标签页。": "This window has no tabs.",
  "所有标签页都已经在分组里了，没有需要整理的。": "Every tab is already in a group.",
  "没有可分组的页面——固定标签页和浏览器内部页都会被跳过。":
    "No groupable pages — pinned tabs and browser pages are skipped.",
  "简单整理只处理有把握的标签页，这次没有能成组的。切到「细致整理」可以让模型来判断。":
    "Quick sort only groups what it is sure about. Switch to Careful sort to let the model decide.",
  "这次没有产生任何分组。": "No groups were produced.",
  "整理失败": "Organize failed",
  "已整理": "Organized",
  "失败": "Failed",
  "整理中…": "Organizing…",
  "预览中…": "Previewing…",
  "自动整理已开启。": "Auto organize enabled.",
  "自动整理已关闭。": "Auto organize disabled.",

  "整理全部": "Organize all",
  "顺手补几个": "Fill in a few",
  "固定标签页": "Pinned tab",
  "浏览器内部页面": "Browser page",
  "已在分组中": "Already grouped",
  "拿不准，留在原地": "Unsure, left in place",

  "还没有配置 API 地址": "No API base URL configured",
  "认不出这个 API 地址，请在设置里填一个模型名（例如 glm-4.7-flash）":
    "Unknown API address — enter a model name (e.g. glm-4.7-flash)",
  "API Key 无效或没有权限": "Invalid API key or missing permission",
  "接口地址或模型名不对": "Wrong endpoint or model name",
  "请求太频繁，免费档限流": "Rate limited on the free tier",
  "服务端临时错误": "Temporary server error",
  "请求参数被拒绝": "Request parameters rejected",
  "还没有配置 API Key": "No API key configured",
  "请求超时，检查网络或调大超时时间": "Request timed out — check the network or raise the timeout",
  "请求失败": "Request failed",
  "(无标题)": "(untitled)",

  "灰": "Grey",
  "蓝": "Blue",
  "红": "Red",
  "黄": "Yellow",
  "绿": "Green",
  "粉": "Pink",
  "紫": "Purple",
  "青": "Cyan",
  "橙": "Orange",

  "开发": "Development",
  "写代码、调试、代码托管、包管理、数据库、部署、API 参考":
    "Code, debugging, repos, package managers, databases, deploys, API references",
  "文档": "Docs",
  "产品文档、说明书、规范、RFC、知识库、wiki、教程与指南；Google Docs、飞书文档、语雀、Notion、Confluence 上的页面一律归这里":
    "Product docs, manuals, specs, RFCs, knowledge bases, wikis, tutorials; anything on Google Docs, Feishu docs, Yuque, Notion or Confluence",
  "AI 工具": "AI tools",
  "对话式 AI、大模型平台、提示词、模型托管与推理服务；关于 AI 的文章和文档不算，归「文档」或「阅读社区」":
    "Chat assistants, model platforms, prompts, hosting and inference; articles and docs about AI belong to Docs or Browsing",
  "工作协作": "Work",
  "即时通讯、邮件、日历、任务与项目管理、在线协作":
    "Chat, email, calendar, tasks and project management, online collaboration",
  "浏览": "Browsing",
  "问答、论坛、博客、新闻资讯与长文阅读：知乎、V2EX、Reddit、Hacker News、少数派、Medium":
    "Q&A, forums, blogs, news and long reads: Zhihu, V2EX, Reddit, Hacker News, SSPAI, Medium",
  "社交媒体": "Social",
  "社交平台、个人动态流、短内容与图片分享：X、微博、小红书、豆瓣、贴吧、Instagram、LinkedIn":
    "Social platforms, personal feeds, short posts and photos: X, Weibo, Xiaohongshu, Douban, Tieba, Instagram, LinkedIn",
  "影音娱乐": "Media",
  "视频、音乐、直播、播客、游戏与流媒体": "Video, music, live streams, podcasts, games and streaming",
  "购物": "Shopping",
  "电商平台、商品详情、订单与比价": "Marketplaces, product pages, orders and price comparison",
  "其他": "Other",
  "以上类别都不合适时使用": "Used when none of the categories fit",
  "阅读社区": "Reading",
  "智谱 BigModel": "Zhipu BigModel",
  "Z.AI 国际版": "Z.AI (international)",

  "只用本地规则，瞬间完成": "Local rules only, instant",
  "不调用模型，只把有把握的标签页归类。拿不准的留在原地，同一类别至少 2 个才建组。":
    "No model calls; only confident tabs are grouped. Unsure tabs stay put and a category needs at least 2 tabs.",
  "规则 + AI，尽量都分好": "Rules + AI, leave nothing behind",
  "拿不准的交给 AI 判断，单个标签页也单独成组。小批次送模型，判断更细，会消耗少量 token。":
    "Unsure tabs go to the AI and even a single tab gets a group. Small batches mean finer judgment for a few tokens.",

  "装好了。 想用 AI 就填一个 API Key，然后点「授权访问 API 域名」。不填也能用，只靠本地规则分类。":
    "<strong>You're all set.</strong> To use AI, paste an API key and click \"Grant API domain\". You can also skip it and rely on local rules only.",

  "当前使用：{m}": "Using: {m}",
  "已在分组 {n}": "Grouped {n}",
  "固定 {n}": "Pinned {n}",
  "内部页 {n}": "Internal {n}",
  "没有达到建组条件：简单整理要求同一类别至少 {n} 个标签页。切到「细致整理」可以让单个标签页也成组。":
    "Nothing to group: quick sort needs at least {n} tabs per category. Switch to Careful sort to group single tabs.",
  "没有达到建组条件：每个类别至少要 {n} 个标签页。":
    "Nothing to group: each category needs at least {n} tabs.",
  "模型调用失败：{e}": "Model call failed: {e}",
  "自动（{m}）": "Auto ({m})",
  "{m} · 免费": "{m} · free",
  "免费": "Free",
  "离线": "Offline",
  "下载中 {p}%": "Downloading {p}%",
  "温度 {v}": "Temp {v}",
  "TopK {v}": "TopK {v}",
  "已缓存 {n} 条 · {d} 天过期": "{n} cached · expires in {d} days",

  "已读取 {n} 个模型": "Loaded {n} models",
  "已把 {n} 个标签页放回标签栏": "Released {n} tabs back to the tab strip",
  "已授权 {origin}": "Granted {origin}",
  "授权失败：{e}": "Permission failed: {e}",
  "保存失败：{e}": "Save failed: {e}",
  "加载失败：{e}": "Load failed: {e}",
  "模型调用 {n} 批 · 耗时 {s}s": "{n} model call(s) · {s}s",
  "已把 {n} 个站点写进分类规则，下次这些站点不再调用模型。":
    "Saved {n} site(s) as rules; they will not call the model again.",
  "规则 {r} · 缓存 {c} · 模型 {m} · 兜底 {f}": "Rules {r} · Cache {c} · Model {m} · Fallback {f}",
  "{n} 个标签页没把握，留在原地。": "{n} tab(s) were left in place.",
  "{n} 个标签页数量不足 {m} 个，未分组。": "{n} tab(s) fell short of {m} and stayed ungrouped.",
  "{n} 个标签页不属于「{mode}」的分组，已放回标签栏。":
    "{n} tab(s) did not belong in any {mode} group and were released.",
  "{n} 个分组写入失败：{e}": "{n} group(s) failed to save: {e}",
  "跳过：{list}": "Skipped: {list}",
  "自动整理：新标签页立即分类，新窗口直接整理，其他窗口 ≥ {n} 个标签页时触发":
    "Auto: new tabs classified at once, new windows organized immediately, other windows at ≥ {n} tabs",
  "自动整理：新标签页立即分类，窗口 ≥ {n} 个标签页时触发":
    "Auto: new tabs classified at once, windows at ≥ {n} tabs",
  "自动整理：新窗口直接整理，其他窗口 ≥ {n} 个标签页时触发":
    "Auto: new windows organized immediately, other windows at ≥ {n} tabs",
  "自动整理：窗口标签页 ≥ {n} 时触发": "Auto: triggers at ≥ {n} tabs",
  "{provider} 没有内置默认模型，请手填一个。": "{provider} has no built-in default model — enter one.",
  "{n} 个标签页 · {k} 个分组 · {s}s": "{n} tabs · {k} groups · {s}s",
  "连接成功 · {m}": "Connected · {m}",
  "等 {n} 个站点": "and {n} more sites",
};
