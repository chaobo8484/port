# Contributing

> English summary: fork → branch → commit → pull request. Run `npm test`, `npm run check` and `npm run check:dom` before opening a PR. Never commit API keys.

## 欢迎什么

- 修 bug、补分类规则、增加服务商、改进多语言文案
- 新的整理策略或界面改进，先开 issue 说思路，避免白做
- 文档纠错（包括 README 的四种语言版本）

不接受的：把扩展改成需要自建后端、引入构建工具链、或者把默认服务商换成收费优先。

## 流程

```bash
# 1. fork 到自己的账号，然后
git clone https://github.com/<你>/tab_sorter.git
cd tab_sorter

# 2. 开分支（不要直接改 main，main 有保护）
git checkout -b fix/group-on-navigation

# 3. 改代码 + 跑测试
npm test && npm run check && npm run check:dom

# 4. 提交
git commit -am "fix: move tab to the right group after navigation"
git push -u origin fix/group-on-navigation
```

然后在 GitHub 上开 PR，描述里写清楚：**改了什么、为什么、怎么验证**。有截图更好。

## 分支命名

| 前缀 | 用途 |
| --- | --- |
| `fix/` | 修 bug |
| `feat/` | 新功能 |
| `docs/` | 文档 |
| `i18n/` | 翻译 |

## 代码约定

- **没有构建步骤**：纯 ES modules，`manifest.json` 直接加载。不要引入打包器
- **注释写「为什么」，不写「是什么」**；函数名自解释时不要加注释
- **新的界面文案要四种语言齐全**：中文写进代码，译文加到 `src/lib/locales/{zh_TW,en,ja}.js`，键是简体中文原文
- **带数字的句子用 `{n}` 占位符**，不要拼字符串
- **规则/分类的默认值改动**要同时提升 `SETTINGS_VERSION`，并在 `getSettings()` 里写迁移，否则老用户拿不到
- 版本号在 `manifest.json` 和 `package.json` 里保持同步

## 测试

```bash
npm test           # 逻辑测试，不需要浏览器
npm run check      # 所有 .js 语法检查
npm run check:dom  # HTML 与 JS 的 id 一致性
npm run icons      # 重新生成图标（改了生成逻辑才需要）
```

PR 里的功能改动请**附带测试**。测试是直接 import 真实模块、桩掉 `chrome.*` 和 `fetch`，不用 mock 框架。

## 不要提交

- API Key、Token、任何 `sk-` 开头的字符串
- `.env`、本地设置导出、浏览器配置目录里的文件
- `node_modules/`、打包产物

`.gitignore` 已经覆盖了大部分，提交前建议自查：

```bash
git diff --cached | grep -iE "sk-|secret|apiKey"
```

## 提交信息

用祈使句，一句话说清做了什么：

```
fix: keep the tab in its group when the page has no rule
feat: classify new tabs in one batched request
docs: add CONTRIBUTING
```

不必严格遵守 Conventional Commits，但 `fix:` / `feat:` / `docs:` 前缀有助于看历史。

## 评审

- `main` 受保护：所有改动必须走 PR，直接 push 会被拒绝
- 小改动我会直接合并；涉及行为变化的，我会问「边界情况怎么处理」
- 如果你 fork 后上游有更新，记得 `git pull --rebase upstream main` 再推

## 许可证

提交 PR 即表示同意你的贡献以 [MIT](LICENSE) 发布。
