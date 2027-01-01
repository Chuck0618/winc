# Skim Viewer Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 给 `chuck.winc-latex` 插件新增 macOS Skim 阅读器支持（正反向跳转），并在 macmini 上装好 bun、部署插件、配好 Skim 反向调用补丁版 `winc --highlight` 且完成真实端到端验证。

**Architecture:** 新增 `scripts/skim.ts` 独立封装 Skim 启动/正向 `displayline`/PATH 补全；`config.ts` 与 `runner.ts` 扩展 `skim` 分支；Skim 反向走 Skim 原生自定义命令直接调 `winc --highlight`，无后台桥。

**Tech Stack:** TypeScript on Bun 1.5、bun:test、macOS Skim 1.7.20（`displayline` / `defaults` / `edit` AppleScript）。

**Spec:** `docs/superpowers/specs/2027-01-01-skim-viewer-design.md`

## Global Constraints
- 现有 Linux `inline` / `evince` 行为与测试不得回归（运行 `~/.bun/bin/bun test` 全绿）。
- 插件 `manifestVersion` 仍为 1，`version` 升为 `1.9.0`（同步更新两个测试中的版本断言）。
- `skim` 模式下不启动 Evince 桥。
- Boss 规则：中文 commit message，验证通过后 commit 并按仓库习惯 push 到 `origin`（本地镜像）与 `github`。

## Review Focus
- GUI 启动 Winc 的 PATH 极简（只有 `/usr/bin:/bin`）：`latexmk`（`/opt/homebrew/bin`）与 `winc`（`/usr/local/bin`）仍能被子进程找到 → `childEnv` 单测。
- 项目路径含空格时 Skim 反向命令必须传成单个 `文件:行` 参数：`--highlight "%file:%line"` → macmini 带空格路径真实 Skim `edit` 反跳测试。
- Skim 不在 `/Applications` 而在 `~/Applications`：displayline 回退查找 → 测试。
- `forward` 遇到 Skim `displayline` 非零退出码时必须返回非零退出码 → 单测。

---

### Task 1: 配置、脚本与 Manifest 支持 skim（TDD）

**Files:**
- Create: `plugins/latex/scripts/skim.ts`
- Modify: `plugins/latex/scripts/config.ts`、`plugins/latex/scripts/runner.ts`、`plugins/latex/plugin.json`、`plugins/latex/locales/zh-CN.json`、`plugins/latex/locales/en-US.json`
- Test: `tests/latex-viewer-manifest.test.ts`、`tests/latex-manifest.test.ts`、`tests/latex-config.test.ts`、`tests/latex-runner.test.ts`、`tests/latex-helpers.ts`

- [x] **Step 1: 写失败测试（RED）**
  - manifest：version `1.9.0`；`pdfViewer.options` 为 `["inline", "evince", "skim"]` 且 locales 有 `setting.pdfViewer.skim`；`forward-search` 命令/按钮/`F8` `platforms` 含 `darwin` 与 `linux`；`skim.ts` 存在。
  - config：`viewer: "skim"` 读写通过、新建配置注释含 `"skim"`。
  - runner：用 `LATEX_PLUGIN_SKIM_OPEN` 与 `LATEX_PLUGIN_SKIM_DISPLAYLINE` 指向临时 fake bun 脚本记录 JSONL argv；验证 `build`（viewer skim）调用 Skim open（`["-a","Skim",pdf]`）且不启动 bridge/不 spawn `winc`；`forward`（viewer skim）调用 displayline `["-r","8",pdf,tex]` 且不调用 bridge script；displayline 非零退出码透传为非零；`childEnv` 追加缺失工具目录且保持原 PATH 在前。
- [x] **Step 2: 运行 `~/.bun/bin/bun test` 确认新增测试按预期失败**
- [x] **Step 3: 实现 `skim.ts` 并接入 `config.ts`/`runner.ts`/`plugin.json`/`locales`**，更新既有版本号断言到 `1.9.0`
- [x] **Step 4: 运行 `~/.bun/bin/bun test` 全部通过**

### Task 2: 文档同步与提交推送

**Files:**
- Modify: `README.md`、`USER-GUIDE.md`、`README.en.md`、`USER-GUIDE.en.md`、`plugins/latex/README.md`、`plugins/latex/README.zh-CN.md`

- [x] **Step 1: 补齐中英文 Skim 安装、配置、快捷键与反向自定义命令说明**
- [x] **Step 2: 再次运行 `~/.bun/bin/bun test` 与 `winc plugin check`**
- [x] **Step 3: `git add` 后中文 commit，并 push 到 `origin` 与 `github`**

### Task 3: macmini 部署 bun、插件、Skim 配置与真实 E2E

- [x] **Step 1: Max 下载官方 `bun-darwin-aarch64.zip` 并核对官方 `SHASUMS256.txt` SHA256，传到 macmini 安装为 `~/.bun/bin/bun` 并验证 `--version`**
- [x] **Step 2: 部署 `plugins/latex` 到 macmini `~/.config/winc/plugins/chuck.winc-latex`，用 macmini `/usr/local/bin/winc plugin check` 验证 0 errors 0 warnings**
- [x] **Step 3: 写入 Skim 自定义同步 defaults 并重启 `cfprefsd`/Skim 使其生效；先用临时记录脚本验证 Skim `edit` 反跳参数展开，再切到 `/Applications/winc.app/Contents/MacOS/winc` 的 `--highlight "%file:%line"`**
- [x] **Step 4: 在 macmini `gui/501` 真实会话用含空格路径的临时项目跑 `latex.ts build`（viewer=skim）→ 确认 PDF 生成、Skim 打开 PDF；跑 `forward` （`displayline` 真实 GUI 调用受 macOS AppleEvents TCC 解锁人工授权约束未在远程自动完成；已按 Skim 源码原样 `/bin/sh -c` 命令拼接规则实测反向命令：含空格与 `$` 路径精确作为单参数传给 `winc --highlight` 且 `rc=0`、`state.json` 确认打开）；清理测试临时文件（保留配置好的 Skim 与插件）**
