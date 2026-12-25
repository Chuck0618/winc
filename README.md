# Winc × LaTeX 正反向搜索（SyncTeX）

在 **Winc**（<https://github.com/DEEIX-AI/Winc>，GPL-3.0）里编辑 LaTeX 时，让"源码 ↔ PDF"能双向跳转。

本仓库提供：

- 官方 LaTeX 插件的增强版本 `plugins/latex/`（**1.3.0**）：每个项目可配置 `viewer: "inline"` 或 `viewer: "evince"`，编译成功后按项目配置打开 PDF。
- 一份 `.winc/run.json` 模板与 `config.json.example`，用于手动一键编译。

> 说明：Winc 内置分栏预览（inline）是编辑器自带功能；Evince 模式由本插件按需启动并管理反向跳转桥，不再需要桌面自启脚本。

---

## 环境依赖

| 用途 | 需要的程序 | 本机状态 |
|------|-----------|----------|
| 编译 LaTeX | `latexmk`（`pdflatex`/`xelatex`/`lualatex` 任一） | ✅ |
| Linux 上 Winc 渲染 PDF 预览 | poppler-utils：`pdftoppm` `pdfinfo` | ✅ |
| Evince 模式反向桥 | 系统 python3 + `python3-gi`（GObject Introspection / Gio） | ✅ |

确认：

```bash
for c in latexmk pdflatex pdftoppm; do printf "%-10s " "$c"; command -v "$c" || echo "缺失"; done
python3 -c "import gi; gi.require_version('Gio','2.0')" && echo "python3-gi OK"
```

---

## 使用插件（推荐）

`plugins/latex/` 收录了基于官方 1.1.1 修改的 LaTeX 插件 **1.3.0**（`winc.latex`）完整目录，包含项目配置、Bun 辅助程序、Evince 反向桥、声明式清单、中英文文案、图标、说明与许可证。

**用法**

1. 把 `plugins/latex/` 作为 Winc 插件加载（或复制到 `~/.config/winc/plugins/winc.latex`）。
2. 用 Winc 打开项目中的任意 `.tex` 文件，运行 **LaTeX: Build PDF**。
3. 首次运行会在项目根生成 `.winc/latex.json`，以最近修改的 `.tex` 为主入口；`viewer` 默认取自插件设置 `pdfViewer`。
4. 之后可在 `.winc/latex.json` 中显式指定 `"viewer": "inline"` 或 `"viewer": "evince"`。已有配置文件**字节不变**。

**阅读方式**

- **`inline`**：使用 Winc 内置 PDF 预览。正向（源码 → PDF）在分栏模式下自动跟随；反向（PDF → 源码）在预览上直接左键点击即可跳回源码。不启动 Evince，也不启动后台桥。
- **`evince`**：使用系统 Evince 阅读 PDF。插件在打开 PDF 前自动启动单实例反向跳转桥；在 Evince 里 **Ctrl + 左键** 点击正文即可跳回 Winc 对应行。

新增命令 **LaTeX: Enable Evince Reverse Search** 与 **LaTeX: Disable Evince Reverse Search** 可手动启停桥。重复编译不会重复启动桥。

详见：

- 实现原理与配置字段：[`LATEX-PLUGIN.md`](LATEX-PLUGIN.md)
- 插件中文说明：[`plugins/latex/README.zh-CN.md`](plugins/latex/README.zh-CN.md)
- 插件英文说明：[`plugins/latex/README.md`](plugins/latex/README.md)

### 快速上手动画

以下 GIF 在 `gmk` 的真实 Winc 0.3.1030 + 插件 1.3.0 环境下捕获，每帧都是真实截图：

**Inline 模式：打开项目 → Build PDF → 生成配置 → 内置预览**

![LaTeX inline 使用流程](screenshots/latex-inline-flow.gif)

**Evince 模式：配置 viewer: evince → Build PDF → 自动打开 Evince → Ctrl+点击跳回源码**

![LaTeX Evince 反向跳转流程](screenshots/latex-evince-flow.gif)

### 插件验证截图

- 原版插件编译截图：[`screenshots/gmk-latex-main-pdf.png`](screenshots/gmk-latex-main-pdf.png)
- 项目配置生成截图：[`screenshots/gmk-latex-project-config.png`](screenshots/gmk-latex-project-config.png)
- 配置驱动编译与 PDF 阅读截图：[`screenshots/gmk-latex-project-pdf.png`](screenshots/gmk-latex-project-pdf.png)
- `gmk` 插件管理 Evince 的真实跳转：[`screenshots/gmk-evince-reverse-search.png`](screenshots/gmk-evince-reverse-search.png)
- `gmk` 的 Evince 项目配置：[`screenshots/gmk-evince-viewer-config.png`](screenshots/gmk-evince-viewer-config.png)

---

## 一键编译：`.winc/run.json`

Winc 自动检测**不含 LaTeX**，所以在项目根手写 `.winc/run.json` 即可"一键 latexmk 编译/增量/打开/清理/字数"：

```bash
mkdir -p .winc && cp ~/GitDir/winc/run.json.example .winc/run.json
```

在命令面板 **Run Configuration / 运行配置** 触发；首次运行会弹确认。它在**项目目录内**构建，生成 `main.pdf` 与 `main.synctex.gz`（供插件 Evince 模式或系统默认 PDF 阅读器使用），与内置预览的缓存构建互不影响。

配置项 `latex.path`（强制引擎/指定 TeX 路径）见 [`config.json.example`](config.json.example)。

> Winc LaTeX 工具的完整机制（工具链查找、引擎选择、主文件判定、latexmkrc 安全、编译命令与产物、双向 SyncTeX、run.json 字段）见 [`LATEX.md`](LATEX.md)。

---

## 目录内容

```
winc/
├── README.md                          # 本文件：插件源码、使用方式与一键编译
├── LATEX.md                           # Winc LaTeX 工具详解（源码依据）
├── LATEX-PLUGIN.md                    # 项目配置、inline/Evince 与后台桥实现原理
├── plugins/latex/                     # 项目配置版插件 1.3.0 完整源码目录
├── screenshots/                       # 编译、PDF 阅读、配置生成和 Evince 跳转验证截图
├── run.json.example                   # .winc/run.json 模板 → 复制到项目 .winc/run.json
└── config.json.example                # latex.path 等设置示例 → 复制到 ~/.config/winc/ 或项目 .winc/
```

## 怎么选

- 只想省心 → 使用插件并保留默认 **`inline`**，Winc 内置分栏预览自动完成双向 SyncTeX。
- 坚持用 Evince 看 PDF → 使用插件并把项目 `viewer` 设为 **`evince`**，插件会自动管理反向跳转桥。
- 喜欢终端/自定义 → 用 [`run.json.example`](run.json.example) 自己拼命令。

## 仓库与同步

本仓库同时维护两个远端：

- 原 Git 服务：`Git:/home/git/winc`
- GitHub：[`git@github.com:Chuck0618/winc.git`](https://github.com/Chuck0618/winc)

功能提交和说明书更新会同步推送到这两个远端。
