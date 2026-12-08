import { saveSettings } from "../lib/settings.js";
import { probeDevice } from "../lib/device-ai.js";
import { applyTranslations, t } from "../lib/i18n.js";
import { escapeHtml } from "../lib/util.js";

const $ = (id) => document.getElementById(id);

const COLOR_HEX = {
  grey: "#8b93a7",
  blue: "#3b7bff",
  red: "#e5484d",
  yellow: "#f5b93a",
  green: "#30a46c",
  pink: "#e93d82",
  purple: "#8e4ec6",
  cyan: "#00a2c7",
  orange: "#f76b15",
};

const MODE_TEXT = {
  quick: "只用本地规则，瞬间完成，拿不准的留在原地。",
  detail: "规则 + AI，小批次逐条判断，单个标签页也建组。",
};

let targetWindowId = null;
let currentMode = "detail";

async function resolveWindowId() {
  if (targetWindowId != null) return targetWindowId;
  try {
    const win = await chrome.windows.getCurrent();
    targetWindowId = win?.id ?? null;
  } catch {
    targetWindowId = null;
  }
  return targetWindowId;
}

function setMode(mode, persist) {
  currentMode = mode === "quick" ? "quick" : "detail";
  for (const button of $("modes").querySelectorAll(".mode")) {
    const active = button.dataset.mode === currentMode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  }
  $("modeDesc").textContent = MODE_TEXT[currentMode];
  applyTranslations($("modeDesc"));
  if (!persist) return Promise.resolve();
  return saveSettings({ mode: currentMode }).catch((error) => {
    $("hint").textContent = t("保存失败：{e}", { e: error?.message || error });
  });
}

async function refresh() {
  const status = await chrome.runtime.sendMessage({
    type: "GET_STATUS",
    windowId: await resolveWindowId(),
  });
  if (!status?.ok) {
    $("hint").textContent = status?.error || "读不到当前窗口状态";
    return;
  }

  setMode(status.mode, false);

  $("tabCount").textContent = status.tabCount;
  $("groupCount").textContent = status.groupCount;
  $("pendingCount").textContent = status.pendingCount;
  $("autoToggle").checked = status.autoEnabled;
  $("dissolve").disabled = status.groupCount === 0;

  const deviceProblem = status.llmDevice ? await deviceProblemText() : null;

  if (deviceProblem) {
    $("hint").textContent = deviceProblem;
  } else if (currentMode === "detail" && !status.llmReady) {
    $("hint").textContent = "没配 API Key，细致整理会退化成规则分类，认不出的会进「其他」。";
  } else if (status.pendingCount === 0) {
    $("hint").textContent = t("当前使用：{m}", { m: modelLabel(status) });
  } else if (status.autoOnNewTab) {
    $("hint").textContent = status.autoOnNewWindow
      ? t("自动整理：新标签页立即分类，新窗口直接整理，其他窗口 ≥ {n} 个标签页时触发", { n: status.autoThreshold })
      : t("自动整理：新标签页立即分类，窗口 ≥ {n} 个标签页时触发", { n: status.autoThreshold });
  } else {
    $("hint").textContent = status.autoOnNewWindow
      ? t("自动整理：新窗口直接整理，其他窗口 ≥ {n} 个标签页时触发", { n: status.autoThreshold })
      : t("自动整理：窗口标签页 ≥ {n} 时触发", { n: status.autoThreshold });
  }

  applyTranslations(document);
}

/** What the next run will actually use: the provider, the model, or plain rules. */
function modelLabel(status) {
  if (!status.llmReady) return t("本地规则（未启用 AI）");
  if (status.llmDevice) return t(status.llmProvider || "设备端 Gemini Nano");

  const parts = [status.llmProvider ? t(status.llmProvider) : "", status.llmModel].filter(Boolean);
  return parts.join(" · ") || "AI";
}

/** Returns a warning when the on-device model is selected but cannot run yet. */
async function deviceProblemText() {
  try {
    const report = await probeDevice();
    if (report.installed) return null;
    if (!report.api) return report.note || "这个浏览器没有设备端 AI 接口，去设置页换回智谱。";
    return "设备端模型还没下载，去设置页「设备端 AI」点「下载模型」。";
  } catch {
    return null;
  }
}

function explainEmpty(report) {
  switch (report.hint) {
    case "no-tabs":
      return "这个窗口没有标签页。";
    case "all-grouped":
      return "所有标签页都已经在分组里了，没有需要整理的。";
    case "nothing-groupable":
      return "没有可分组的页面——固定标签页和浏览器内部页都会被跳过。";
    case "quick-unmatched":
      return "简单整理只处理有把握的标签页，这次没有能成组的。切到「细致整理」可以让模型来判断。";
    case "below-min-size":
      return report.mode === "quick"
        ? t("没有达到建组条件：简单整理要求同一类别至少 {n} 个标签页。切到「细致整理」可以让单个标签页也成组。", { n: report.minGroupSize })
        : t("没有达到建组条件：每个类别至少要 {n} 个标签页。", { n: report.minGroupSize });
    default:
      return "这次没有产生任何分组。";
  }
}

function skippedSummary(report) {
  const counts = report.skippedByReason ?? {};
  const parts = [];
  if (counts.grouped) parts.push(t("已在分组 {n}", { n: counts.grouped }));
  if (counts.pinned) parts.push(t("固定 {n}", { n: counts.pinned }));
  if (counts.internal) parts.push(t("内部页 {n}", { n: counts.internal }));
  return parts.length ? t("跳过：{list}", { list: parts.join(" · ") }) : "";
}

function renderReport(report) {
  const box = $("result");
  box.hidden = false;

  if (!report?.ok) {
    box.innerHTML = `<p class="msg err">${escapeHtml(report?.error || t("整理失败"))}</p>`;
    applyTranslations(box);
    return;
  }

  const parts = [];
  const appliedByCategory = new Map((report.applied ?? []).map((item) => [item.categoryId, item]));
  const failed = (report.applied ?? []).filter((item) => item.error);

  if (!report.plan.length) {
    parts.push(`<p class="msg">${escapeHtml(explainEmpty(report))}</p>`);
    const summary = skippedSummary(report);
    if (summary) parts.push(`<p class="muted">${escapeHtml(summary)}</p>`);
    box.innerHTML = parts.join("");
    applyTranslations(box);
    return;
  }

  const meta = t("{n} 个标签页 · {k} 个分组 · {s}s", {
    n: report.considered,
    k: report.plan.length,
    s: (report.durationMs / 1000).toFixed(1),
  });

  parts.push(`
    <div class="report-head">
      <span class="badge ${report.dryRun ? "preview" : ""}">${report.dryRun ? "预览" : "已整理"}</span>
      <span class="report-meta">${escapeHtml(report.modeLabel)} · ${escapeHtml(meta)}</span>
    </div>
  `);

  if (report.llmError) {
    parts.push(`<p class="msg err">${escapeHtml(t("模型调用失败：{e}", { e: report.llmError }))}</p>`);
  }
  if (failed.length) {
    parts.push(
      `<p class="msg err">${escapeHtml(t("{n} 个分组写入失败：{e}", { n: failed.length, e: failed[0].error }))}</p>`,
    );
  }

  parts.push(
    report.plan
      .map((group) => {
        const domains = [...new Set(group.tabs.map((tab) => tab.domain).filter(Boolean))];
        const more = domains.length > 3 ? ` ${t("等 {n} 个站点", { n: domains.length })}` : "";
        const applied = appliedByCategory.get(group.categoryId);
        const count = applied?.error ? "失败" : group.count;
        return `
          <div class="group-row">
            <span class="swatch" style="background:${COLOR_HEX[group.color] || COLOR_HEX.grey}"></span>
            <span class="group-name" data-no-i18n>${escapeHtml(group.name)}</span>
            <span class="group-count">${count}</span>
          </div>
          <div class="group-domains">${escapeHtml(domains.slice(0, 3).join(" · "))}${more}</div>
        `;
      })
      .join(""),
  );

  const c = report.counts;
  parts.push(
    `<div class="source-row">${escapeHtml(t("规则 {r} · 缓存 {c} · 模型 {m} · 兜底 {f}", { r: c.rule, c: c.cache, m: c.llm, f: c.fallback }))}</div>`,
  );

  if (report.llmBatches) {
    const seconds = ((report.llmMs ?? 0) / 1000).toFixed(1);
    parts.push(
      `<p class="muted">${escapeHtml(t("模型调用 {n} 批 · 耗时 {s}s", { n: report.llmBatches, s: seconds }))}</p>`,
    );
  }

  if (report.learned) {
    parts.push(
      `<p class="muted">${escapeHtml(t("已把 {n} 个站点写进分类规则，下次这些站点不再调用模型。", { n: report.learned }))}</p>`,
    );
  }

  if (!report.dryRun && report.applied?.length && report.applied.every((item) => item.unchanged)) {
    parts.push(`<p class="muted">这些标签页本来就在正确的分组里，标签顺序没有动。</p>`);
  }

  if (report.leftAlone?.length) {
    parts.push(
      `<p class="muted">${escapeHtml(t("{n} 个标签页没把握，留在原地。", { n: report.leftAlone.length }))}</p>`,
    );
  }

  if (report.ungrouped?.length) {
    parts.push(
      `<p class="muted">${escapeHtml(t("{n} 个标签页数量不足 {m} 个，未分组。", { n: report.ungrouped.length, m: report.minGroupSize }))}</p>`,
    );
  }

  if (!report.dryRun && report.dissolved) {
    parts.push(
      `<p class="muted">${escapeHtml(t("{n} 个标签页不属于「{mode}」的分组，已放回标签栏。", { n: report.dissolved, mode: report.modeLabel }))}</p>`,
    );
  }

  const summary = skippedSummary(report);
  if (summary) parts.push(`<p class="muted">${escapeHtml(summary)}</p>`);

  box.innerHTML = parts.join("");
  applyTranslations(box);
}

let running = false;

async function run(dryRun) {
  if (running) return;
  running = true;

  const organizeBtn = $("organize");
  const previewBtn = $("preview");

  organizeBtn.disabled = true;
  previewBtn.disabled = true;
  organizeBtn.textContent = dryRun ? t("整理当前窗口") : t("整理中…");
  previewBtn.textContent = dryRun ? t("预览中…") : t("预览");

  // A visible clock, so a slow model does not look like a frozen button.
  const startedAt = Date.now();
  const busyLabel = dryRun ? t("预览中…") : t("整理中…");
  let ticker = null;
  if (!dryRun) {
    organizeBtn.textContent = `${busyLabel} 0s`;
    ticker = setInterval(() => {
      organizeBtn.textContent = `${busyLabel} ${((Date.now() - startedAt) / 1000).toFixed(0)}s`;
    }, 500);
  }

  try {
    const report = await chrome.runtime.sendMessage({
      type: "ORGANIZE",
      dryRun,
      force: true,
      mode: currentMode,
      windowId: await resolveWindowId(),
    });
    renderReport(report);
    await refresh();
  } catch (error) {
    renderReport({ ok: false, error: String(error?.message || error) });
  } finally {
    clearInterval(ticker);
    running = false;
    organizeBtn.disabled = false;
    previewBtn.disabled = false;
    organizeBtn.textContent = t("整理当前窗口");
    previewBtn.textContent = t("预览");
  }
}

$("modes").addEventListener("click", async (event) => {
  const button = event.target.closest(".mode");
  if (!button) return;
  const mode = button.dataset.mode === "quick" ? "quick" : "detail";
  if (mode === currentMode) return;

  // Switching modes is a request to re-apply the window with that mode: the
  // other mode's groups must not survive the switch.
  await setMode(mode, true);
  await run(false);
});

$("organize").addEventListener("click", () => run(false));
$("preview").addEventListener("click", () => run(true));
$("dissolve").addEventListener("click", async () => {
    const button = $("dissolve");
    button.disabled = true;
    try {
      const result = await chrome.runtime.sendMessage({ type: "DISSOLVE" });
      if (!result?.ok) throw new Error(result?.error || "dissolve failed");
      await refresh();
      $("hint").textContent = result.released
        ? t("已解除 {n} 个标签页的分组", { n: result.released })
        : t("当前没有分组");
    } catch (error) {
      $("hint").textContent = String(error?.message || error);
    } finally {
      button.disabled = false;
    }
  });

$("settings").addEventListener("click", () => chrome.runtime.openOptionsPage());

$("autoToggle").addEventListener("change", async (event) => {
  const enabled = event.target.checked;
  try {
    await saveSettings({ auto: { enabled } });
    $("hint").textContent = enabled ? "自动整理已开启。" : "自动整理已关闭。";
  } catch (error) {
    event.target.checked = !enabled;
    $("hint").textContent = t("保存失败：{e}", { e: error?.message || error });
  }
});

$("version").textContent = `v${chrome.runtime.getManifest().version}`;
setMode(currentMode, false);
refresh().catch((error) => {
  $("hint").textContent = String(error?.message || error);
});
