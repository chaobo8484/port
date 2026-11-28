# Tab Sorter · Smart tab groups

[简体中文](README.md) · [繁體中文](README.zh-TW.md) · **English** · [日本語](README.ja.md)

A Chrome / Edge (Manifest V3) extension that sorts messy tabs into **native browser tab groups**.

![The tab strip after sorting: AI tools, Social and Development groups, with the popup's category list below](docs/tab-groups.png)

> [!NOTE]
> @Google I think you should have shipped this long ago — maybe you forgot, or maybe I just could not find it. So I built it myself.

## How to use

1. **Install and pin it** — `chrome://extensions` → Developer mode → Load unpacked, then pin Tab Sorter to the toolbar.
2. **Open the popup** — the counters show tabs / groups / ungrouped for this window.
3. **Pick a mode** — *Quick sort* runs local rules and finishes instantly; *Careful sort* calls the AI for tabs the rules cannot place. Clicking the other mode re-sorts the window right away.
4. **Click “Organize this window”** — or “Preview” to see the plan without touching any tab.
5. **Let auto take over** — new tabs are classified as they load, and a window is organized automatically once it grows past your threshold.
6. **Adjust things in Settings** — categories, domain rules, AI provider, auto-organize conditions.

> On the first run, try “Preview” before “Organize this window”.

---

## How it works

Four layers, cheapest first:

```mermaid
flowchart TD
    A["Tabs in the current window"] --> B{"0. Filter"}
    B -->|"Pinned / browser page / already grouped"| S["Skip"]
    B -->|"Groupable tabs"| R["1. Local rules<br/>domain · path · title keywords"]
    R -->|"Confident · zero cost"| G["Write native tab groups<br/>reuse a group with the same title"]
    R -->|"Unsure"| M{"Current mode"}
    M -->|"Quick sort"| L["Leave in place"]
    M -->|"Careful sort"| C["2. Cache<br/>same site, 14 days"]
    C -->|"Hit · zero cost"| G
    C -->|"Miss"| AI["3. AI batch<br/>same site merged · 16 per request"]
    AI -->|"Answer"| G
    AI -->|"No key / call failed"| F["4. Fallback: Other"]
    F --> G
```

- **Only unsure tabs leave your machine.** Tabs a domain rule matches never get sent.
- **Answers are cached per site for 14 days**, so the same site costs nothing the second time.
- **A manual click is a full re-sort**: it ignores “only ungrouped” and re-lays the window, reusing cached answers (opt in to “ask the model every run”).
- **Same site, one question**: tabs sharing a domain + first path segment are sent once and the answer is fanned out.
- **New tabs are classified on load** — only that tab, no reshuffling.
- **Tabs follow the page**: navigate inside a category group and the tab moves to the right one; hand-made groups are never touched.
- **Groups with the same title are reused**, never duplicated.

---

## Two modes

| | Quick sort | Careful sort |
| --- | --- | --- |
| Source | local rules only | rules + AI |
| Unsure tabs | left in place | sent to the model |
| Single-tab category | no group (needs 2+) | gets its own group |
| Batch size | — | 16 per request |
| Cost | zero | a few tokens |

Switching modes in the popup re-applies the window with the new mode and dissolves category groups the new mode would not create. Only groups whose title matches a category are managed; hand-made groups stay.

### Where the tokens go

| Tactic | Effect |
| --- | --- |
| Rules + cache first | matched or previously seen sites cost **zero requests** |
| AI verdicts become rules | a judged site is local from then on |
| Same site merged | 10 GitHub repos = 1 row instead of 10 |
| New tabs batched | a burst of new tabs = **one** request |
| Manual click reuses cache | no repeat charge for the same input |
| Empty paths dropped | a few tokens per tab saved |

### It learns rules

A site the AI judged becomes a permanent rule: host, or host + first path segment (`example.com/docs`).

- Only real categories are learned — **never “Other”**
- A domain another category already owns is left alone
- Rules land in the category's domain list; edit or delete them in Settings
- Capped at 400 entries per category, toggleable in Settings

---

## Install

1. Open `chrome://extensions` (Edge: `edge://extensions`)
2. Turn on **Developer mode**
3. **Load unpacked** and pick the folder containing `manifest.json`
4. The settings page opens on first install

### Platforms

| | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Rules, native groups, cache, auto organize | ✅ | ✅ | ✅ |
| Cloud AI | ✅ | ✅ | ✅ |
| On-device Gemini Nano | hardware-dependent | hardware-dependent | usually unavailable |

### In Edge

Same code, no changes: Edge is Chromium and uses the same `chrome.*` APIs (`tabGroups` is supported on Windows / Linux / Mac). Install from `edge://extensions` → Developer mode → Load unpacked.

Groups behave the same in vertical tabs; sleeping tabs keep their `groupId`.

---

## Configure AI

Settings → **AI**. Paste a base URL and a key; the model field fills in the provider's free tier, and the model list is loaded from `GET /models` once the key looks complete.

| Field | Required | Notes |
| --- | --- | --- |
| Base URL | yes | Up to the version segment; `/chat/completions` is appended automatically |
| API key | yes | Stored locally only; the Show/Hide button reveals it |
| Model | no | Auto-filled; pick from the list or type a custom name |

| Provider | Base URL | Default model | Price |
| --- | --- | --- | --- |
| Zhipu BigModel (default) | `https://open.bigmodel.cn/api/paas/v4` | `glm-4.7-flash` | free |
| Z.AI international | `https://api.z.ai/api/paas/v4` | `glm-4.7-flash` | free |
| DeepSeek | `https://api.deepseek.com` | `deepseek-chat` | pay per use |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` | pay per use |
| On-device Gemini Nano | `device://gemini-nano` | `gemini-nano` | free, offline |

Each provider's key is remembered separately — switching back restores it. Grant the API domain once per origin before any request can be made.

### On-device Gemini Nano

Runs entirely on the machine: no key, no network. Requires Chrome 138+ desktop, a downloaded model (a few GB), ≥ 22 GB disk and ≥ 4 GB VRAM or ≥ 16 GB RAM.

The settings card probes the machine and reports browser, API name, model state and whether this build accepts Chinese. Download, pause and resume live there; a model that is not downloaded cannot be selected for classification.

---

## Default categories

Nine, all editable (name, colour, description, domains, title keywords, URL fragments, host prefixes):

| Category | Colour | Examples |
| --- | --- | --- |
| Development | blue | GitHub, Stack Overflow, npm, MDN |
| Docs | cyan | Google Docs, Feishu docs, readthedocs, Notion |
| AI tools | purple | ChatGPT, Claude, DeepSeek, Hugging Face |
| Work | yellow | Feishu, Slack, Gmail, Jira |
| Browsing | green | Zhihu, V2EX, Reddit, Hacker News, Google/Bing search |
| Social | red | X, Weibo, Xiaohongshu, Douban, Instagram |
| Media | pink | YouTube, Bilibili, Netflix, Spotify |
| Shopping | orange | Taobao, JD, Amazon |
| Other | grey | fallback, always last |

### Three ways to write a domain rule

- `google.com` — the whole domain, including `mail.google.com`
- `mail.google.com` — that host only
- `feishu.cn/docx` — that host, only paths starting with `/docx`

### Scoring

| Match | Score |
| --- | --- |
| Domain + path (`feishu.cn/docx`) | +1.3 |
| Exact host (`mail.google.com`) | +1.3 |
| Host prefix (`doc.`, `docs.`, `wiki.`, `help.`, `support.`) | +1.05 |
| Domain | +1.0 |
| Title keyword | +0.35 each, max 0.7 |
| URL fragment | +0.3 each, max 0.6 |

Confident when the score ≥ 0.75, or ≥ 0.35 with a lead of 0.25 over the runner-up. Otherwise the model decides.

---

## Auto organize

**New tabs** are classified 0.9 s after load, then batched for 1.2 s — a burst of new tabs becomes one request. Only that tab moves.

**Normal windows** need all three: ≥ 15 tabs, ≥ 3 ungrouped, ≥ 5 minutes since the last run.

**New windows** skip the tab count and are organized with ≥ 2 ungrouped tabs.

**Manual** “Organize this window” re-sorts everything and reuses cached answers.

### Groups are temporary

Chrome restores tab groups with the session, so a restored session would come back pre-sorted. This extension treats grouping as per-session:

- On startup, groups whose title matches a category are dissolved
- Restored groups are watched as they appear, so late session restores are handled too
- The first 8 seconds after startup are quiet; a window whose groups were just dissolved skips one auto run

Hand-made groups are untouched. Settings → Behavior → **Dissolve all category groups now** does it manually.

---

## Privacy

- No site permissions by default; requests start only after you grant the API origin.
- Only tabs the rules cannot place are sent: **title + domain + path** (path truncated to 80 chars, no query string, no page content, no cookies).
- Keys and cache stay in `chrome.storage.local`; the cache can be cleared from Settings. No key is ever written into this repository.

---

## Languages

Follows the browser's UI language, no manual switch.

| Language | Trigger |
| --- | --- |
| Simplified Chinese | `zh-CN` / `zh-Hans` (fallback) |
| Traditional Chinese | `zh-TW` / `zh-HK` / `zh-MO` / `zh-Hant` |
| English | `en-*` and every other language |
| Japanese | `ja-*` |

The extension name and description live in `_locales/`; UI strings in `src/lib/locales/`, keyed by the Simplified Chinese source with a Chinese fallback. Category names are user data: they are created in the language of the first install and are not renamed later. The model prompt stays Chinese.

---

## Layout

```
manifest.json              MV3 manifest
icons/                     generated icons
_locales/                  name and description (zh_CN / zh_TW / en / ja)
src/
  background.js            service worker: messages + scheduling
  lib/
    organize.js            pipeline
    rules.js               local scoring
    llm.js                 OpenAI-compatible calls + fallbacks
    providers.js           provider detection and defaults
    device-ai.js           on-device Gemini Nano
    cache.js               classification cache
    grouping.js            native group read/write
    i18n.js / locales/     translations
    settings.js            defaults + storage
  popup/                   popup
  options/                 settings page
tools/                     icons, logic tests, syntax checks
```

---

## Development

```bash
npm run check      # syntax
npm test           # 82 logic checks, no browser needed
npm run check:dom  # HTML/JS id consistency
npm run icons      # regenerate icons
```

Reload the extension in `chrome://extensions` after changes; there is no build step.

---

## FAQ

**Nothing happens when I click**
The result area says why: everything already grouped / no groupable pages / write failed / API domain not granted.

**Sorting is slow**
The button shows elapsed seconds and the report shows “N model calls · Xs”. 1–3 s per call is normal; 10 s+ means free-tier queueing or the model thinking (check it is `glm-4.7-flash`); a full 45 s is a timeout retry.

**Zhipu 429**
Free-tier rate limit. It retries with backoff three times; if it still fails, wait a minute. Groups already written are not disturbed.

**A doc ended up in “AI tools”**
Google Docs, Feishu, Yuque, Notion and Confluence are in the Docs domain list, and a domain match outranks title keywords. For other platforms add a domain or path.

**Everything went to “Other”**
The model gets one strict second opinion; if it still fails, test the connection and add domains or keywords to the categories.

**On-device says “no built-in AI” or “not downloaded”**
The card explains why (Edge, old Chrome, rollout, VRAM) and offers Download model.

**A single-tab category got no group**
Quick sort needs ≥ 2 tabs; switch to Careful sort.

**Auto organize runs too often / never**
Tune the three thresholds: tabs per window, ungrouped tabs, cooldown.

**Re-classify everything**
Click “Organize this window”; to drop the cache too, use “Clear classification cache”.

**Change the default model**
Edit the provider's `model` field in `src/lib/providers.js`, or type a model name in Settings.

---

## License

[MIT](LICENSE). Use, modify, distribute and sell freely; keep the copyright notice.
