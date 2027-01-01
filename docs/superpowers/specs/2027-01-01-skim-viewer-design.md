# Skim 阅读器支持（macOS）设计说明

## 意图与原因
用户已在 macmini（Apple M4 / macOS 27）安装补丁版 Winc（v0.4.0 + `--highlight` 整行高亮，路径 `/Applications/winc.app`）。插件原先的外部阅读器只有 Linux Evince（依赖 D-Bus + `kdotool` + `dbus-monitor` 桥），在 macOS 上无法工作。现新增 `skim` 阅读器选项，复用 macOS 原生 Skim（已安装 `/Applications/Skim.app`），正向走官方 `displayline`，反向利用 Skim 原生「自定义命令同步」直接调 `winc --highlight`，**零后台桥进程、零 D-Bus**。

## 目标与非目标
- 目标：
  - `viewer: "skim"` 下「编译 PDF / 监视重编 / 清理」正常执行，编译成功后在 Skim 打开 PDF（Skim 自带磁盘变化自动刷新）。
  - 正向搜索（`forward-search` 命令/按钮/`F8`）在 macOS（`darwin`）可用：当项目 `viewer` 为 `skim` 时调 Skim `displayline -r <line> <pdf> <tex>` 跳到对应行并选中、切到前台；`evince`/`inline` 原有 Linux 行为完全不变。
  - 修复 macOS GUI 启动 Winc 时 PATH 缺少 `/opt/homebrew/bin`、`/usr/local/bin`、`/Library/TeX/texbin` 导致找不到 `latexmk`/`winc` 的问题（追加到子进程 PATH 末尾，不覆盖已有 PATH 顺序）。
  - Skim 反向同步配置指向补丁版 Winc：`SKTeXEditorPreset=""`、`SKTeXEditorCommand=/Applications/winc.app/Contents/MacOS/winc`、`SKTeXEditorArguments=--highlight "%file:%line"`（Skim 源码已确认 `%file` 仅转义 `$ " \` \`、不转义空格，专为双引号内使用）。
  - macmini 安装 `~/.bun/bin/bun`、部署插件到 `~/.config/winc/plugins/chuck.winc-latex`，完成真实编译 + Skim 打开 + 正向跳转 + Skim `edit` 反向触发的端到端实测。
- 非目标：不改 Winc 编辑器本体源码；不为 Skim 编写后台守护桥；不强改 Skim 已有的反向点击手势偏好；不改 Linux 既有行为。
- 反目标：skim 模式下绝不启动 Evince 桥或 `evince` 进程。

## 备选方案回顾
- 方案 A（选用）：Skim + 插件新增 `skim` viewer。原生 Mac 体验、Skim 原生调命令反向跳 `winc --highlight`，最贴合补丁版 Winc。
- 方案 B（未选）：直接用 Winc 编辑器内置 LaTeX 预览（不走插件 `latexmk` 参数/配置，外部 `winc file.pdf` 接不上内置 `builds` 关联）。
- 方案 C（未选）：Sioyek 等第三方阅读器（Skim 已装好且原生 PDFKit 渲染，无需多装）。

## 接口与结构
- `config.ts`：`Viewer = "inline" | "evince" | "skim"`；校验与模板注释支持 `skim`。
- 新增 `scripts/skim.ts`：
  - `childEnv(base = process.env)`：把 `/opt/homebrew/bin`、`/usr/local/bin`、`/Library/TeX/texbin` 按序追加到 PATH（已存在的跳过）。
  - `openSkimPdf(pdfPath, cwd)`：默认执行 `/usr/bin/open -a Skim <pdf>`；支持 `LATEX_PLUGIN_SKIM_OPEN` 覆盖可执行文件（保留 `-a Skim <pdf>` 参数，用于测试）并 `await child.exited`（非 0 抛错）。
  - `skimForwardSearch(projectRoot, pdfPath, texPath, line)`：执行 `displayline -r <line> <pdf> <tex>`（默认 `/Applications/Skim.app/Contents/SharedSupport/displayline`，支持 `LATEX_PLUGIN_SKIM_DISPLAYLINE` 覆盖，或 `~/Applications/...` 回退），返回退出码。
- `runner.ts`：`openPdf` 分支 `skim` 调 `openSkimPdf`；`runForwardSearch` 按 `config.viewer === "skim"` 调 `skimForwardSearch`；`latexmk`/`winc` spawn 使用 `childEnv()`；CLI `--viewer` 接受 `skim`。
- `plugin.json`：版本升 `1.9.0`，`pdfViewer.options` 加 `skim`；`forward-search` 命令、工具栏按钮与 `F8` 快捷键 `platforms` 加 `darwin`；中英文文案标题改为阅读器中性的「正向搜索到 PDF / Forward Search to PDF」并补充 Skim 说明。
- 文档：`README.md`、`USER-GUIDE.md`、`README.en.md`、`USER-GUIDE.en.md` 及插件内自带 README 补充 Skim 安装、配置和快捷键说明。
