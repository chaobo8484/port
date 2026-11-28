import { LlmError } from "./errors.js";
import { clip } from "./util.js";

/**
 * Chrome's built-in Prompt API (Gemini Nano, on-device).
 *
 * The API shipped under a few different globals while it was in origin trial,
 * so every lookup is defensive: whatever exists is used, and if nothing does
 * the caller gets a clear error instead of a crash.
 *
 *   Chrome 138+ : globalThis.LanguageModel
 *   origin trial: self.ai.languageModel / chrome.aiOriginTrial.languageModel
 */

const SCHEMA = {
  type: "object",
  properties: {
    results: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          category: { type: "string" },
        },
        required: ["id", "category"],
        additionalProperties: false,
      },
    },
  },
  required: ["results"],
  additionalProperties: false,
};

let cached = null; // { api, system, session }

function deviceApiEntry() {
  const candidates = [
    ["LanguageModel", globalThis.LanguageModel],
    ["ai.LanguageModel", globalThis.ai?.LanguageModel],
    ["ai.languageModel", globalThis.ai?.languageModel],
    ["chrome.aiOriginTrial.languageModel", globalThis.chrome?.aiOriginTrial?.languageModel],
  ];
  for (const [name, api] of candidates) {
    if (api && typeof api.create === "function") return { name, api };
  }
  return null;
}

export function deviceApi() {
  return deviceApiEntry()?.api ?? null;
}

/** Name and version of the browser we are running in, when the UA says so. */
export function browserInfo() {
  const ua = globalThis.navigator?.userAgent ?? "";
  const edge = ua.match(/(?:Edg|EdgA|EdgiOS)\/(\d+(?:\.\d+)*)/);
  const chrome = ua.match(/Chrom(?:e|ium)\/(\d+(?:\.\d+)*)/);
  const version = edge?.[1] ?? chrome?.[1] ?? "";
  const name = edge ? "Edge" : chrome ? "Chrome" : "";
  const platform = globalThis.navigator?.userAgentData?.platform ?? globalThis.navigator?.platform ?? "";
  return { name, version, major: Number(version.split(".")[0]) || 0, platform };
}

function missingApiNote(browser) {
  if (browser.name === "Edge") return "Edge 目前不提供这套接口，换 Chrome 或改用智谱";
  if (browser.major && browser.major < 138) {
    return `当前是 ${browser.name} ${browser.major}，低于 138，升级后再检测`;
  }
  if (browser.name) {
    return "版本够新但接口没暴露：可能是灰度还没覆盖，或显存 / 内存不满足要求";
  }
  return "读不到浏览器版本，无法判断原因";
}

/**
 * Full device report, used by the settings page and the popup.
 *
 * Chrome ships the Prompt API in small increments, so nothing here is gated on
 * a version number: we look for the global, ask it what it can do, and only use
 * the version as an explanation when the global is missing.
 */
export async function probeDevice() {
  const entry = deviceApiEntry();
  const browser = browserInfo();

  if (!entry) {
    return {
      installed: false,
      api: null,
      state: "unavailable",
      reason: "no-api",
      browser,
      params: null,
      note: missingApiNote(browser),
    };
  }

  const { state, reason } = await deviceAvailability();
  let params = null;
  if (typeof entry.api.params === "function") {
    try {
      params = await entry.api.params();
    } catch {
      params = null;
    }
  }

  return {
    installed: state === "available",
    api: entry.name,
    state,
    reason,
    browser,
    params,
    // Which input language this build of the model accepts. Chinese support is
    // rolled out per Chrome release, so this is worth showing.
    languages: state === "available" ? await deviceLanguageSupport() : null,
    note: state === "unavailable" ? reason : null,
  };
}

/**
 * Asks the API whether it accepts Chinese / English input and output.
 * Older builds ignore the option and answer for the model as a whole, which is
 * why "unknown" is a valid result here.
 */
export async function deviceLanguageSupport() {
  const api = deviceApi();
  if (!api || typeof api.availability !== "function") return { zh: "unknown", en: "unknown" };

  const probe = async (language) => {
    try {
      const state = await api.availability({
        expectedInputs: [{ type: "text", languages: [language] }],
        expectedOutputs: [{ type: "text", languages: [language] }],
      });
      return normalizeState(state);
    } catch {
      return "unknown";
    }
  };

  return { zh: await probe("zh"), en: await probe("en") };
}

export function deviceSupported() {
  return deviceApi() != null;
}

function normalizeState(value) {
  const state = String(value ?? "").toLowerCase();
  if (state === "readily") return "available";
  if (state === "after-download") return "downloadable";
  if (state === "available" || state === "downloadable" || state === "downloading") return state;
  return "unavailable";
}

/** "available" | "downloadable" | "downloading" | "unavailable" | "unknown" */
export async function deviceAvailability() {
  const api = deviceApi();
  if (!api) return { state: "unavailable", reason: "no-api" };

  try {
    if (typeof api.availability === "function") {
      return { state: normalizeState(await api.availability()), reason: null };
    }
    if (typeof api.capabilities === "function") {
      const caps = await api.capabilities();
      return { state: normalizeState(caps?.available), reason: null };
    }
    return { state: "unknown", reason: null };
  } catch (error) {
    return { state: "unavailable", reason: error?.message || String(error) };
  }
}

function systemOf(messages) {
  return messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
}

function userOf(messages) {
  return messages
    .filter((message) => message.role !== "system")
    .map((message) => message.content)
    .join("\n\n");
}

async function sessionFor(api, system) {
  if (cached && cached.api === api && cached.system === system) return cached.session;

  if (cached?.session) {
    try {
      cached.session.destroy?.();
    } catch {
      /* ignore */
    }
    cached = null;
  }

  const session = await api.create({
    initialPrompts: [{ role: "system", content: system }],
    temperature: 0,
  });
  cached = { api, system, session };
  return session;
}

function toLlmError(error) {
  if (error instanceof LlmError) return error;
  const name = error?.name;
  if (name === "AbortError") return new LlmError("设备端模型响应超时");
  if (name === "NotAllowedError") {
    return new LlmError("设备端模型还没准备好，去设置页「设备端 AI」点「下载模型」");
  }
  if (name === "QuotaExceededError") return new LlmError("设备端模型配额用完了，稍后再试");
  if (name === "NotSupportedError") {
    const detail = String(error?.message || "")
      .replace(/\s+/g, " ")
      .trim();
    return new LlmError(
      `设备端模型不支持这个请求${detail ? `：${detail}` : ""}。常见原因是这个 Chrome 版本的 Gemini Nano 不接受中文或结构化输出，去设置页「设备端 AI」看「中文」那一行；还不行就换回智谱。`,
    );
  }
  return new LlmError(`设备端模型调用失败：${error?.message || error}`);
}

/**
 * Runs one prompt against the on-device model and returns the raw text.
 * `schema: null` skips the structured-output constraint (used by the test button).
 */
export async function promptDevice(messages, settings = {}, { schema = SCHEMA } = {}) {
  const api = deviceApi();
  if (!api) {
    throw new LlmError(
      "这个 Chrome 没有提供设备端 AI（Prompt API）。需要 Chrome 138+ 桌面版，并且内置模型已下载。",
    );
  }

  // Using it before the download finishes would block for minutes inside
  // create(), so fail fast with an actionable message instead.
  const { state } = await deviceAvailability();
  if (state === "downloadable" || state === "downloading") {
    throw new LlmError("设备端模型还没下载完，去设置页「设备端 AI」下载后再用");
  }
  if (state === "unavailable") {
    throw new LlmError("这台设备没有可用的设备端模型");
  }

  const system = systemOf(messages);
  const text = userOf(messages);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), settings.timeoutMs || 45000);

  try {
    return await runPrompt(api, system, text, schema, controller.signal);
  } catch (error) {
    throw toLlmError(error);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One prompt, with two recoveries that matter in practice:
 *  - older builds reject `responseConstraint`, so retry as plain text;
 *  - a cached session left over from an older model rev can then reject
 *    everything, so drop it and start a fresh one before giving up.
 */
async function runPrompt(api, system, text, schema, signal) {
  try {
    return await promptWith(await sessionFor(api, system), text, schema, signal);
  } catch (error) {
    if (error?.name !== "NotSupportedError") throw error;
    resetDeviceSession();
    return promptWith(await sessionFor(api, system), text, null, signal);
  }
}

async function promptWith(session, text, schema, signal) {
  if (!schema) return session.prompt(text, { signal });
  try {
    return await session.prompt(text, { responseConstraint: schema, signal });
  } catch (error) {
    if (error?.name === "TypeError" || error?.name === "NotSupportedError") {
      return session.prompt(text, { signal });
    }
    throw error;
  }
}

let downloadWatcher = null; // { controller, aborted }

export function isWatchingDownload() {
  return downloadWatcher != null;
}

/** Stops waiting for the download. Chrome itself has no pause API for it. */
export function pauseDeviceDownload() {
  if (!downloadWatcher) return false;
  downloadWatcher.aborted = true;
  try {
    downloadWatcher.controller.abort();
  } catch {
    /* ignore */
  }
  downloadWatcher = null;
  return true;
}

/**
 * Starts the model download, or resumes watching one that is already running.
 *
 * Chrome owns the download: there is no pause API, so "pause" only stops us
 * from waiting and listening. The browser keeps fetching in the background,
 * and calling this again picks the progress back up.
 */
export async function startDeviceDownload({ onProgress, onDone } = {}) {
  const api = deviceApi();
  if (!api) throw new LlmError("这个 Chrome 没有提供设备端 AI（Prompt API）");

  pauseDeviceDownload();

  const controller = new AbortController();
  const entry = { controller, aborted: false };
  downloadWatcher = entry;

  const options = {
    initialPrompts: [{ role: "system", content: "你是一个助手。" }],
    signal: controller.signal,
  };

  if (onProgress) {
    options.monitor = (monitor) => {
      monitor.addEventListener("downloadprogress", (event) => {
        if (entry.aborted) return;
        const total = Number(event.total) || 0;
        const loaded = Number(event.loaded) || 0;
        onProgress({
          loaded,
          total,
          ratio: total > 0 ? Math.min(1, Math.max(0, loaded / total)) : null,
        });
      });
    };
  }

  try {
    const session = await api.create(options);
    try {
      session.destroy?.();
    } catch {
      /* ignore */
    }
    if (downloadWatcher === entry) downloadWatcher = null;
    onDone?.();
    return true;
  } catch (error) {
    if (downloadWatcher === entry) downloadWatcher = null;
    if (entry.aborted || error?.name === "AbortError") return false;
    throw toLlmError(error);
  }
}

export async function testDevice(settings = {}) {
  const text = await promptDevice(
    [
      { role: "system", content: "你是助手。" },
      { role: "user", content: '只回复 JSON：{"ok":true}' },
    ],
    settings,
    { schema: null },
  );
  return { model: "gemini-nano", content: clip(text, 80) };
}

/** Test hook: drop the cached session. */
export function resetDeviceSession() {
  if (cached?.session) {
    try {
      cached.session.destroy?.();
    } catch {
      /* ignore */
    }
  }
  cached = null;
}
