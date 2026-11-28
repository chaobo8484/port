import {
  CHROME_COLORS,
  COLOR_LABELS,
  DEFAULT_CATEGORIES,
  getSettings,
  saveSettings,
} from "../lib/settings.js";
import { fetchModelList, testConnection } from "../lib/llm.js";
import { PROVIDERS, DEVICE_BASE_URL, describeModel, detectProvider, isDeviceBaseUrl } from "../lib/providers.js";
import {
  isWatchingDownload,
  pauseDeviceDownload,
  probeDevice,
  startDeviceDownload,
} from "../lib/device-ai.js";
import { cacheStats, clearCache } from "../lib/cache.js";
import { dissolveManagedGroups } from "../lib/grouping.js";
import { applyTranslations, t } from "../lib/i18n.js";
import { escapeHtml, newId, parseList } from "../lib/util.js";

const $ = (id) => document.getElementById(id);

const SAVE_DEBOUNCE_MS = 400;

let saveTimer = null;
let lastProviderId = null;
let saveChain = Promise.resolve();

/* ------------------------------- helpers ------------------------------- */

function setStatus(el, text, kind = "") {
  el.textContent = text;
  el.className = `status${kind ? ` ${kind}` : ""}`;
  applyTranslations(el);
}

function originOf(baseUrl) {
  try {
    return `${new URL(String(baseUrl).trim()).origin}/*`;
  } catch {
    return null;
  }
}

function clampInt(value, min, max, fallback) {
  const num = Number.parseInt(value, 10);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function clampFloat(value, min, max, fallback) {
  const num = Number.parseFloat(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

/* ------------------------------ autosave ------------------------------- */

function markDirty() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void save();
  }, SAVE_DEBOUNCE_MS);
}

/** Serialised so two quick edits cannot land out of order. */
function save() {
  saveChain = saveChain.then(() => persist());
  return saveChain;
}

async function persist() {
  try {
    await saveSettings(collectPatch());
    setStatus($("saveStatus"), "");
  } catch (error) {
    setStatus($("saveStatus"), t("保存失败：{e}", { e: error?.message || error }), "err");
  }
}

function flushSave() {
  if (saveTimer == null) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  void save();
}

/* ------------------------------ categories ----------------------------- */

function categoryCard(category) {
  const wrap = document.createElement("div");
  wrap.className = "cat";
  wrap.dataset.id = category.id;
  wrap.dataset.fallback = category.fallback ? "1" : "0";
  // Built-in hostname prefixes (doc./docs./wiki.…) have no field in the UI;
  // round-trip them so editing another field does not drop them.
  wrap.dataset.hostPrefixes = JSON.stringify(category.hostPrefixes ?? []);

  const colorOptions = CHROME_COLORS.map(
    (color) =>
      `<option value="${color}"${color === category.color ? " selected" : ""}>${COLOR_LABELS[color]}</option>`,
  ).join("");

  wrap.innerHTML = `
    <div class="cat-head">
      <input class="cat-name" value="${escapeHtml(category.name)}" maxlength="24" aria-label="类别名称" />
      <select class="cat-color" aria-label="标签组颜色">${colorOptions}</select>
      ${
        category.fallback
          ? '<span class="pill">兜底</span>'
          : '<button class="btn tiny danger" data-act="remove" type="button">删除</button>'
      }
    </div>
    <label class="field">
      <span>分类说明（给模型看）</span>
      <input class="cat-hint" value="${escapeHtml(category.hint)}" maxlength="200" />
    </label>
    <div class="grid-2">
      <label class="field">
        <span>域名</span>
        <textarea class="cat-domains" rows="4" spellcheck="false">${escapeHtml(category.domains.join("\n"))}</textarea>
      </label>
      <label class="field">
        <span>标题关键词</span>
        <textarea class="cat-keywords" rows="4" spellcheck="false">${escapeHtml(category.keywords.join("\n"))}</textarea>
      </label>
    </div>
    <label class="field">
      <span>URL 片段</span>
      <textarea class="cat-patterns" rows="2" spellcheck="false">${escapeHtml(category.urlPatterns.join("\n"))}</textarea>
    </label>
  `;

  wrap.querySelector('[data-act="remove"]')?.addEventListener("click", () => {
    wrap.remove();
    markDirty();
  });

  return wrap;
}

function renderCategories(categories) {
  const list = $("categories");
  list.textContent = "";
  for (const category of categories) list.appendChild(categoryCard(category));
}

function collectCategories() {
  return [...document.querySelectorAll(".cat")].map((card) => ({
    id: card.dataset.id,
    name: card.querySelector(".cat-name").value.trim() || "未命名",
    color: card.querySelector(".cat-color").value,
    hint: card.querySelector(".cat-hint").value.trim(),
    fallback: card.dataset.fallback === "1",
    domains: parseList(card.querySelector(".cat-domains").value),
    keywords: parseList(card.querySelector(".cat-keywords").value),
    urlPatterns: parseList(card.querySelector(".cat-patterns").value),
    hostPrefixes: JSON.parse(card.dataset.hostPrefixes || "[]"),
  }));
}

/* ------------------------------- providers ----------------------------- */

/** Model ids last read from the provider's /models endpoint. */
let fetchedModels = [];
let fetchedSignature = "";
let modelFetchTimer = null;

function modelSignature() {
  return `${$("llmBaseUrl").value.trim()}|${$("llmApiKey").value.trim()}`;
}

async function hasApiPermission(baseUrl) {
  const origin = originOf(baseUrl);
  if (!origin) return false;
  try {
    return await chrome.permissions.contains({ origins: [origin] });
  } catch {
    return false;
  }
}

/**
 * The model picker: a native select with the provider's known models, whatever
 * the API returned for this key, and a "custom" escape hatch.
 */
function renderModelOptions() {
  const select = $("llmModelSelect");
  const input = $("llmModel");
  const baseUrl = $("llmBaseUrl").value.trim();
  const device = isDeviceBaseUrl(baseUrl);
  const provider = detectProvider(baseUrl);
  const models = [...new Set([...fetchedModels, ...(provider?.models ?? [])])];
  const value = input.value.trim();

  select.textContent = "";

  const auto = document.createElement("option");
  auto.value = "";
  auto.textContent = provider?.model
    ? t("自动（{m}）", { m: provider.model })
    : t("自动（服务商默认）");
  select.appendChild(auto);

  for (const model of models) {
    const option = document.createElement("option");
    option.value = model;
    option.textContent =
      provider?.free && model === provider.model ? t("{m} · 免费", { m: model }) : model;
    select.appendChild(option);
  }

  const custom = document.createElement("option");
  custom.value = "__custom__";
  custom.textContent = t("自定义…");
  select.appendChild(custom);

  const known = value === "" || models.includes(value);
  select.value = known ? value : "__custom__";
  input.hidden = known;
  select.disabled = device;
  input.disabled = device;
}

/** Reads the catalogue for the current key. Manual clicks always try; auto is gated on permission. */
async function loadModelList({ quiet = false } = {}) {
  const baseUrl = $("llmBaseUrl").value.trim();
  const apiKey = $("llmApiKey").value.trim();
  const button = $("btnModelRefresh");
  const hint = $("modelListHint");

  if (isDeviceBaseUrl(baseUrl)) {
    fetchedModels = [];
    hint.textContent = "";
    renderModelOptions();
    return;
  }
  if (!apiKey) {
    if (!quiet) hint.textContent = t("先填 API Key 才能读取模型列表");
    return;
  }

  button.disabled = true;
  button.textContent = t("读取中…");
  hint.textContent = "";

  try {
    const models = await fetchModelList({ baseUrl, apiKey });
    fetchedModels = models;
    fetchedSignature = modelSignature();
    renderModelOptions();
    hint.textContent = t("已读取 {n} 个模型", { n: models.length });
  } catch (error) {
    hint.textContent = error?.message || String(error);
  } finally {
    button.disabled = isDeviceBaseUrl($("llmBaseUrl").value);
    button.textContent = t("读取列表");
  }
}

/** Fires on its own once the key looks complete and the domain is already authorized. */
async function maybeFetchModels() {
  const baseUrl = $("llmBaseUrl").value.trim();
  const apiKey = $("llmApiKey").value.trim();
  if (!apiKey || isDeviceBaseUrl(baseUrl) || apiKey.length < 20) return;
  if (modelSignature() === fetchedSignature) return;
  if (!(await hasApiPermission(baseUrl))) return;
  await loadModelList({ quiet: true });
}

function updateModelHint() {
  const baseUrl = $("llmBaseUrl").value.trim();
  const hint = $("modelHint");

  if (!baseUrl) {
    hint.textContent = "";
    return;
  }

  if (isDeviceBaseUrl(baseUrl)) {
    hint.textContent = t("设备端 Gemini Nano · 免费 · 离线运行 · 不需要 Key");
  } else {
    const info = describeModel(baseUrl, $("llmModel").value);

    if (!info.model) {
      hint.textContent = info.provider
        ? t("{provider} 没有内置默认模型，请手填一个。", { provider: t(info.provider) })
        : t("认不出这个地址，请手填模型名。");
    } else {
      const parts = [t(info.provider ?? "自定义地址")];
      if (info.isDefault) parts.push(t(info.free ? "免费档" : "默认"));
      else parts.push(t("手动指定"));
      hint.textContent = parts.join(" · ");
    }
  }

  const detected = detectProvider(baseUrl);
  for (const chip of $("providers").children) {
    chip.classList.toggle("active", chip.dataset.baseUrl === (detected?.baseUrl ?? ""));
  }
}

/** The on-device provider needs no key and no permission; hide the fields that imply otherwise. */
function syncProviderUi() {
  const device = isDeviceBaseUrl($("llmBaseUrl").value);
  $("llmApiKey").disabled = device;
  $("llmApiKey").placeholder = device ? "设备端不需要 API Key" : "粘贴服务商的 API Key";
  $("btnToggleKey").disabled = device;
  $("llmModelSelect").disabled = device;
  $("btnModelRefresh").disabled = device;
  $("llmModel").disabled = device;
  $("llmJsonMode").disabled = device;
  $("btnPermission").textContent = t(device ? "刷新设备端状态" : "授权访问 API 域名");
  $("btnTest").textContent = t(device ? "测试设备端模型" : "测试连接");
}

/* ------------------------------ provider keys --------------------------- */

/** Keys remembered per provider, so switching back restores what was typed. */
let savedKeys = {};
let lastKeyId = null;

/** "zhipu", "deepseek"… Custom addresses share one bucket. */
function keyIdFor(baseUrl = $("llmBaseUrl").value) {
  if (isDeviceBaseUrl(baseUrl)) return null;
  return detectProvider(baseUrl)?.id ?? "custom";
}

function rememberKey() {
  const id = keyIdFor();
  if (id) savedKeys[id] = $("llmApiKey").value;
}

/** Restores the key that belongs to the provider now selected. */
function syncKeyForProvider() {
  const id = keyIdFor();
  if (id === lastKeyId) return;
  lastKeyId = id;
  $("llmApiKey").value = id ? (savedKeys[id] ?? "") : "";
}

let deviceReady = false;
let deviceWatching = false;

const DEVICE_STATE_TEXT = {
  available: "已下载",
  downloadable: "没下载",
  downloading: "下载中",
  unavailable: "不可用",
  unknown: "未知",
};

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} KB`;
  return `${n} B`;
}

/** Use is only allowed once the model is actually on disk. */
function syncDeviceButtons() {
  const inUse = isDeviceBaseUrl($("llmBaseUrl").value);
  const button = $("btnDeviceUse");
  button.disabled = !deviceReady || inUse;
  button.textContent = t(inUse ? "正在使用设备端模型" : "使用设备端模型");
}

function setDeviceProgress(ratio, text) {
  $("deviceProgress").hidden = false;
  $("deviceBar").style.width = ratio == null ? "100%" : `${Math.round(ratio * 100)}%`;
  $("deviceProgressText").textContent = text;
}

/** Shows what was actually found, instead of guessing from the version number. */
function renderDeviceReport(report) {
  const { browser, api, state, params, note, languages } = report;
  $("deviceReport").hidden = false;

  $("deviceBrowser").textContent = browser.name
    ? `${browser.name} ${browser.version}${browser.platform ? ` · ${browser.platform}` : ""}`
    : "未识别";

  $("deviceApi").textContent = api ?? "没找到 Prompt API";

  const bits = [t(DEVICE_STATE_TEXT[state] ?? state)];
  if (params?.defaultTemperature != null) bits.push(t("温度 {v}", { v: params.defaultTemperature }));
  if (params?.defaultTopK != null) bits.push(t("TopK {v}", { v: params.defaultTopK }));
  $("deviceModel").textContent = bits.join(" · ");

  const zhSupported = languages?.zh === "available";
  $("deviceLanguage").textContent = !languages
    ? "—"
    : zhSupported
      ? "支持"
      : languages.zh === "unavailable"
        ? languages.en === "available"
          ? "不支持（这个 build 只能处理英文）"
          : "不支持"
        : languages.zh === "downloadable"
          ? "需要下载"
          : "未知";

  // Explain the language verdict instead of leaving a bare 「不支持」.
  const languageNote =
    languages && !zhSupported && languages.zh === "unavailable"
      ? "Gemini Nano 的语言支持是随 Chrome 版本逐步放开的；这一版没有中文，用中文标题分类会被接口拒绝。升级 Chrome 后点「重新检测」，或继续用智谱。"
      : "";
  const text = note || languageNote;
  $("deviceNote").textContent = text;
  $("deviceNote").hidden = !text;

  applyTranslations($("deviceReport"));
  applyTranslations($("deviceNote"));
}

async function refreshDevice() {
  const report = await probeDevice();
  const { state, reason } = report;
  deviceWatching = isWatchingDownload();
  renderDeviceReport(report);

  const status = $("deviceState");
  const downloadBtn = $("btnDeviceDownload");
  const progress = $("deviceProgress");

  deviceReady = state === "available";

  if (state === "unavailable") {
    setStatus(
      status,
      reason === "no-api" ? "这个浏览器没有内置 AI 接口" : "这台设备不支持设备端模型",
      "err",
    );
    downloadBtn.textContent = t("下载模型");
    downloadBtn.disabled = true;
    progress.hidden = true;
    syncDeviceButtons();
    return;
  }

  if (deviceReady) {
    setStatus(status, "已下载，可以使用", "ok");
    downloadBtn.textContent = t("已下载");
    downloadBtn.disabled = true;
    progress.hidden = true;
    syncDeviceButtons();
    return;
  }

  setStatus(status, state === "downloading" ? "下载中…" : "还没下载，需要先下载才能用");
  downloadBtn.disabled = false;
  downloadBtn.textContent = t(deviceWatching ? "暂停" : state === "downloading" ? "继续下载" : "下载模型");
  if (!deviceWatching) progress.hidden = true;
  syncDeviceButtons();
}

async function startDownload() {
  deviceWatching = true;
  $("btnDeviceDownload").textContent = t("暂停");
  $("btnDeviceDownload").disabled = false;
  setStatus($("deviceState"), "准备下载…");
  setDeviceProgress(0, "0%");

  let failed = null;
  try {
    await startDeviceDownload({
      onProgress: ({ ratio, loaded, total }) => {
        if (ratio == null) {
          setDeviceProgress(null, formatBytes(loaded));
          setStatus($("deviceState"), "下载中…");
        } else {
          const percent = Math.round(ratio * 100);
          setDeviceProgress(ratio, `${percent}% · ${formatBytes(loaded)} / ${formatBytes(total)}`);
          setStatus($("deviceState"), t("下载中 {p}%", { p: percent }));
        }
      },
    });
    setStatus($("deviceState"), "下载完成", "ok");
  } catch (error) {
    failed = error?.message || String(error);
    setStatus($("deviceState"), failed, "err");
  } finally {
    // A pause already set its own label; re-probing would overwrite it.
    const stillWatching = deviceWatching;
    deviceWatching = false;
    if (!failed && stillWatching) await refreshDevice().catch(() => {});
  }
}

function pauseDownload() {
  pauseDeviceDownload();
  deviceWatching = false;
  $("deviceProgress").hidden = true;
  $("btnDeviceDownload").textContent = t("继续下载");
  setStatus($("deviceState"), "已暂停（Chrome 仍会在后台继续下载）");
}

function onBaseUrlChanged() {
  const provider = detectProvider($("llmBaseUrl").value);
  const providerId = provider?.id ?? null;
  const changed = providerId !== lastProviderId;

  // A different provider means its own default model; the old one does not exist there.
  if (changed) {
    $("llmModel").value = provider?.model ?? "";
    lastProviderId = providerId;
    // Model ids belong to the provider we just left.
    fetchedModels = [];
    fetchedSignature = "";
    $("modelListHint").textContent = "";
  }

  // …and its own API key, if one was entered before.
  syncKeyForProvider();

  renderModelOptions();
  updateModelHint();
  syncProviderUi();
  syncDeviceButtons();
  markDirty();

  // Switching to a provider whose key is already remembered: list its models.
  if (changed) {
    clearTimeout(modelFetchTimer);
    modelFetchTimer = setTimeout(() => void maybeFetchModels(), 300);
  }
}

function renderProviders() {
  const row = $("providers");
  row.textContent = "";

  // The on-device model sits in the same row as the cloud providers: it is the
  // local option, and clicking it switches without needing a key.
  for (const provider of PROVIDERS) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip-btn";
    chip.dataset.baseUrl = provider.baseUrl;
    chip.title = provider.baseUrl;
    chip.innerHTML = `${escapeHtml(provider.label)}${
      provider.local
        ? '<span class="tag">离线</span>'
        : provider.free
          ? '<span class="tag">免费</span>'
          : ""
    }`;

    chip.addEventListener("click", () => {
      $("llmBaseUrl").value = provider.baseUrl;
      lastProviderId = null; // force the model to follow the new provider
      onBaseUrlChanged();
      if (provider.local) refreshDevice().catch(() => {});
    });

    row.appendChild(chip);
  }
}

/* -------------------------------- hydrate ------------------------------ */

function hydrate(settings) {
  $("llmEnabled").checked = settings.llm.enabled;
  $("llmBaseUrl").value = settings.llm.baseUrl;

  // Remembered keys, plus a migration for the single key stored by older builds.
  savedKeys = { ...(settings.llm.keys ?? {}) };
  lastKeyId = keyIdFor(settings.llm.baseUrl);
  if (lastKeyId && !savedKeys[lastKeyId] && settings.llm.apiKey) {
    savedKeys[lastKeyId] = settings.llm.apiKey;
  }
  $("llmApiKey").value = lastKeyId ? (savedKeys[lastKeyId] ?? "") : settings.llm.apiKey;

  $("llmJsonMode").checked = settings.llm.jsonMode;

  const provider = detectProvider(settings.llm.baseUrl);
  lastProviderId = provider?.id ?? null;
  $("llmModel").value = settings.llm.model || provider?.model || "";

  $("autoEnabled").checked = settings.auto.enabled;
  $("autoNewWindow").checked = settings.auto.onNewWindow;
  $("autoNewTab").checked = settings.auto.onNewTab !== false;
  $("autoThreshold").value = settings.auto.threshold;
  $("autoMinPending").value = settings.auto.minPendingTabs;
  $("autoCooldown").value = settings.auto.cooldownMinutes;

  $("skipPinned").checked = settings.behavior.skipPinned;
  $("onlyUngrouped").checked = settings.behavior.onlyUngrouped;
  $("collapseGroups").checked = settings.behavior.collapseGroups;
  $("dissolveOnStartup").checked = settings.behavior.dissolveOnStartup !== false;
  $("refreshOnManual").checked = settings.behavior.refreshOnManual === true;
  $("learnDomains").checked = settings.behavior.learnDomains !== false;
  const mode = settings.mode === "quick" ? "quick" : "detail";
  const modeInput = document.querySelector(`input[name="mode"][value="${mode}"]`);
  if (modeInput) modeInput.checked = true;

  $("ruleConfident").value = settings.rules.confidentScore;
  $("ruleMin").value = settings.rules.minScore;
  $("ruleMargin").value = settings.rules.margin;

  renderCategories(settings.categories);
  renderModelOptions();
  updateModelHint();
  syncProviderUi();
  syncDeviceButtons();
  refreshDevice().catch(() => setStatus($("deviceState"), "无法检测", "err"));

  // A key from last time plus an already-authorized domain: list its models.
  void maybeFetchModels();

  applyTranslations(document);
}

/* -------------------------------- actions ------------------------------ */

function collectPatch() {
  const currentKeyId = keyIdFor($("llmBaseUrl").value.trim());
  const apiKey = $("llmApiKey").value.trim();
  if (currentKeyId) savedKeys[currentKeyId] = apiKey;

  return {
    mode: document.querySelector('input[name="mode"]:checked')?.value ?? "detail",
    llm: {
      enabled: $("llmEnabled").checked,
      baseUrl: $("llmBaseUrl").value.trim(),
      model: $("llmModel").value.trim(),
      apiKey,
      keys: { ...savedKeys },
      jsonMode: $("llmJsonMode").checked,
    },
    auto: {
      enabled: $("autoEnabled").checked,
      threshold: clampInt($("autoThreshold").value, 3, 200, 15),
      minPendingTabs: clampInt($("autoMinPending").value, 1, 100, 3),
      cooldownMinutes: clampInt($("autoCooldown").value, 0, 1440, 5),
      onNewWindow: $("autoNewWindow").checked,
      onNewTab: $("autoNewTab").checked,
    },
    behavior: {
      skipPinned: $("skipPinned").checked,
      onlyUngrouped: $("onlyUngrouped").checked,
      collapseGroups: $("collapseGroups").checked,
      dissolveOnStartup: $("dissolveOnStartup").checked,
      refreshOnManual: $("refreshOnManual").checked,
      learnDomains: $("learnDomains").checked,
    },
    rules: {
      confidentScore: clampFloat($("ruleConfident").value, 0, 3, 0.75),
      minScore: clampFloat($("ruleMin").value, 0, 3, 0.35),
      margin: clampFloat($("ruleMargin").value, 0, 3, 0.25),
    },
    categories: collectCategories(),
  };
}

async function grantPermission() {
  if (isDeviceBaseUrl($("llmBaseUrl").value)) {
    await refreshDevice();
    return;
  }

  const origin = originOf($("llmBaseUrl").value);
  if (!origin) {
    setStatus($("llmStatus"), "API 地址格式不对", "err");
    return;
  }
  try {
    const granted = await chrome.permissions.request({ origins: [origin] });
    setStatus($("llmStatus"), granted ? t("已授权 {origin}", { origin }) : "授权被取消", granted ? "ok" : "err");
    // Now that requests are allowed, list the models this key can use.
    if (granted) void loadModelList({ quiet: true });
  } catch (error) {
    setStatus($("llmStatus"), t("授权失败：{e}", { e: error?.message || error }), "err");
  }
}

async function runTest() {
  const baseUrl = $("llmBaseUrl").value.trim();
  const apiKey = $("llmApiKey").value.trim();

  if (isDeviceBaseUrl(baseUrl)) {
    const deviceButton = $("btnTest");
    deviceButton.disabled = true;
    setStatus($("llmStatus"), "测试中…");
    try {
      const result = await testConnection({
        baseUrl,
        model: "gemini-nano",
        apiKey: "",
        jsonMode: false,
        timeoutMs: 60000,
      });
      setStatus($("llmStatus"), t("连接成功 · {m}", { m: result.model }), "ok");
    } catch (error) {
      setStatus($("llmStatus"), error?.message || String(error), "err");
    } finally {
      deviceButton.disabled = false;
    }
    return;
  }

  if (!apiKey) {
    setStatus($("llmStatus"), "先填 API Key", "err");
    return;
  }

  const origin = originOf(baseUrl);
  if (!origin) {
    setStatus($("llmStatus"), "API 地址格式不对", "err");
    return;
  }

  // Must stay the first await in this handler so the click gesture is still valid.
  const granted = await chrome.permissions.request({ origins: [origin] });
  if (!granted) {
    setStatus($("llmStatus"), "需要先授权访问 API 域名", "err");
    return;
  }

  const button = $("btnTest");
  button.disabled = true;
  setStatus($("llmStatus"), "测试中…");
  try {
    const result = await testConnection({
      baseUrl,
      model: $("llmModel").value.trim(),
      apiKey,
      jsonMode: $("llmJsonMode").checked,
      timeoutMs: 30000,
    });
    setStatus($("llmStatus"), `连接成功 · ${result.model}`, "ok");
  } catch (error) {
    setStatus($("llmStatus"), error?.message || String(error), "err");
  } finally {
    button.disabled = false;
  }
}

async function updateCacheStatus() {
  try {
    const stats = await cacheStats();
    setStatus($("cacheStatus"), t("已缓存 {n} 条 · {d} 天过期", { n: stats.entries, d: stats.ttlDays }));
  } catch {
    setStatus($("cacheStatus"), "");
  }
}

/* -------------------------------- binding ------------------------------ */

function bind() {
  renderProviders();

  $("btnPermission").addEventListener("click", grantPermission);
  $("btnTest").addEventListener("click", runTest);

  $("btnDeviceUse").addEventListener("click", () => {
    $("llmBaseUrl").value = DEVICE_BASE_URL;
    lastProviderId = null; // let the model field follow the device default
    onBaseUrlChanged();
    syncDeviceButtons();
  });

  $("btnDeviceDownload").addEventListener("click", () => {
    if (deviceWatching) pauseDownload();
    else startDownload();
  });

  $("btnDeviceProbe").addEventListener("click", () => {
    setStatus($("deviceState"), "检测中…");
    refreshDevice().catch((error) => setStatus($("deviceState"), String(error?.message || error), "err"));
  });

  $("btnDissolve").addEventListener("click", async () => {
    const status = $("dissolveStatus");
    setStatus(status, "解除中…");
    try {
      const settings = await getSettings();
      const released = await dissolveManagedGroups(settings.categories);
      setStatus(
        status,
        released ? t("已把 {n} 个标签页放回标签栏", { n: released }) : "当前没有分类分组",
        released ? "ok" : "",
      );
    } catch (error) {
      setStatus(status, error?.message || String(error), "err");
    }
  });

  $("llmBaseUrl").addEventListener("input", onBaseUrlChanged);
  $("llmModel").addEventListener("input", () => {
    updateModelHint();
    markDirty();
  });

  $("llmModelSelect").addEventListener("change", () => {
    const select = $("llmModelSelect");
    const input = $("llmModel");

    if (select.value === "__custom__") {
      input.hidden = false;
      input.focus();
    } else {
      // "" means "let the provider pick its default".
      input.value = select.value;
      input.hidden = true;
    }

    updateModelHint();
    markDirty();
  });

  $("btnModelRefresh").addEventListener("click", () => void loadModelList());

  $("llmApiKey").addEventListener("input", () => {
    rememberKey();
    clearTimeout(modelFetchTimer);
    modelFetchTimer = setTimeout(() => void maybeFetchModels(), 800);
  });

  $("llmApiKey").addEventListener("change", () => {
    clearTimeout(modelFetchTimer);
    void maybeFetchModels();
  });

  $("btnToggleKey").addEventListener("click", () => {
    const input = $("llmApiKey");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    $("btnToggleKey").textContent = show ? "隐藏" : "显示";
    $("btnToggleKey").setAttribute("aria-pressed", show ? "true" : "false");
  });

  $("btnAddCat").addEventListener("click", () => {
    const list = $("categories");
    const fallbackCard = [...list.querySelectorAll(".cat")].find((card) => card.dataset.fallback === "1");
    const card = categoryCard({
      id: newId(),
      name: "新类别",
      color: CHROME_COLORS[list.children.length % CHROME_COLORS.length],
      hint: "",
      fallback: false,
      domains: [],
      keywords: [],
      urlPatterns: [],
    });
    if (fallbackCard) list.insertBefore(card, fallbackCard);
    else list.appendChild(card);
    applyTranslations(card);
    markDirty();
  });

  $("btnResetCat").addEventListener("click", () => {
    if (!confirm(t("把所有类别恢复成默认值？自定义的类别会丢失。"))) return;
    renderCategories(structuredClone(DEFAULT_CATEGORIES));
    applyTranslations(document);
    markDirty();
  });

  $("btnClearCache").addEventListener("click", async () => {
    await clearCache();
    await updateCacheStatus();
    setStatus($("cacheStatus"), "缓存已清空", "ok");
  });

  document.addEventListener("input", markDirty);
  document.addEventListener("change", markDirty);

  // Do not lose the last keystroke when the tab is closed.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flushSave();
  });
  window.addEventListener("pagehide", flushSave);
}

/* --------------------------------- boot -------------------------------- */

(async function boot() {
  try {
    const settings = await getSettings();
    bind();
    hydrate(settings);
    $("version").textContent = `v${chrome.runtime.getManifest().version}`;
    updateCacheStatus();
    if (new URLSearchParams(location.search).has("firstRun")) $("welcome").hidden = false;
  } catch (error) {
    setStatus($("saveStatus"), t("加载失败：{e}", { e: error?.message || error }), "err");
  }
})();
