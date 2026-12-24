# Winc × LaTeX 正反向搜索（SyncTeX）

在 **Winc**（<https://github.com/DEEIX-AI/Winc>，GPL-3.0）里编辑 LaTeX 时，让"源码 ↔ PDF"能双向跳转。
本目录保留**两种可选策略**，二者互不冲突，可同时存在。

> 说明：策略 A 是 Winc 自带的功能（读 Winc 源码确认）；策略 B 是给"外部 PDF 阅读器"补的桥。
> 一般用 **A** 就够了；只有当你坚持用外部阅读器（Atril / Evince / …）看 PDF 时才需要 **B**。

---

## 环境依赖

| 用途 | 需要的程序 | 本机状态 |
|------|-----------|----------|
| 编译 LaTeX | `latexmk`（`pdflatex`/`xelatex`/`lualatex` 任一） | ✅ |
| Linux 上 Winc 渲染 PDF 预览 | poppler-utils：`pdftoppm` `pdfinfo` | ✅ |
| 策略 B 反向桥 | 系统 python3 + `python3-gi`（GObject Introspection / Gio） | ✅ |
| 策略 B 正向（可选） | `synctex`、`gdbus` | ✅ |

确认：
```bash
for c in latexmk pdflatex pdftoppm synctex gdbus; do printf "%-10s " "$c"; command -v "$c" || echo "缺失"; done
python3 -c "import gi; gi.require_version('Gio','2.0')" && echo "python3-gi OK"
```

---

## 策略 A：Winc 内置 LaTeX 预览（推荐）

Winc 的 LaTeX 预览在 Linux 上用 poppler 渲染编译出的 PDF，并内置完整 SyncTeX
（源码 `crates/winc-preview/src/synctex.rs` 的 `forward()/inverse()`，在
`crates/winc-app/src/app/preview/latex.rs` 接入 UI）。

**用法**

1. 用 Winc 打开 `main.tex`。
2. 进入分栏预览：命令面板 `Ctrl+Shift+P` → **Show Source and Preview（显示源码与预览）**。
   首次会自动用 latexmk 编译（自动加 `-synctex=1`）；若弹出"是否运行 latexmkrc"确认，同意即可。
3. 跳转：
   - **正向（源码 → PDF）**：在分栏模式下滚动/移动源码，PDF 预览**自动跟随**。
     （注：跟随仅在 `Split` 分栏模式生效。）
   - **反向（PDF → 源码）**：在 PDF 预览正文上**直接左键点击**，Winc 跳到该行并自动把焦点切回源码。
4. 保存 `.tex` 会自动重编；分栏偏好会被记住（按预览类型记在 state 的 `previewMode`）。

> 不需要任何本目录脚本。这是体验最好的一种。

---

## 策略 B：外部 PDF 阅读器（Atril / Evince）+ D-Bus 桥

用于你坚持用外部阅读器看 PDF 时。Evince/Atril 的反向搜索**不自己启动编辑器**，
只广播 D-Bus 信号；本桥监听信号并执行 `winc --goto 文件:行`。

| 查看器 | 反向（点 PDF→Winc） | 正向（Winc→PDF） |
|--------|--------------------|------------------|
| Evince | `org.gnome.evince.Window.SyncSource`（桥监听） | 需编辑器给行号，Winc 无此命令 → 不做 |
| Atril（默认阅读器） | `org.mate.atril.Window.SyncSource`（桥监听） | Atril `SyncView` 方法 → 用 `winc-forward` 触发 |

### B-1 反向：点 PDF 跳回 Winc（脚本 `bin/winc-evince-backsearch`）

- 监听 Evince + Atril 的 `SyncSource` 信号，去重后执行 `winc --goto 文件:行`。
- **前提**：Winc 里该文件显示的是**源码**（不是纯预览）；已生成 `*.synctex.gz`。
  生成：`latexmk -pdf -synctex=1 -g main.tex`。
- 用：在 Atril/Evince 里 **Ctrl + 左键** 点击 PDF 正文 → 跳到 Winc 对应行。

> 已知限制：Winc 是原生 Wayland 窗口且没有输入注入工具，桥无法替你把视图"切回源码"，
> 所以 Winc 侧请保持源码视图（策略 A 里点击预览会自动切回，不受此限）。

### B-2 正向：Winc → Atril（脚本 `bin/winc-forward`，半自动）

Winc 本身没有正向搜索命令，run.json 也没有 `${line}` 占位符 → 无法一键正向。
折中：在 Winc 的终端里手动给出当前行号：
```bash
winc-forward 120            # 用当前目录 main.tex
winc-forward 120 main.tex   # 指定文件
```
脚本先 `synctex view` 校验映射，再调用 Atril 的 D-Bus 方法
`org.mate.atril.Window.SyncView(uri,(行,列),ts)`，让 Atril 跳到该行并高亮。
前提：Atril 已打开同目录的 PDF，且 PDF 带 synctex 编译过。

---

## 安装 / 卸载

把脚本作为单一来源链接进系统，并装好开机自启的反向桥。

```bash
bash /home/chuck/GitDir/winc/install.sh      # 安装（链接脚本 + 自启 + 启动反向桥）
bash /home/chuck/GitDir/winc/uninstall.sh    # 卸载（移除链接与自启、停桥）
```

安装后可用命令（`~/.local/bin` 在 PATH 上）：
- `winc-evince-backsearch`   反向桥（前台运行；自启会自动拉起；日志 `/tmp/winc-evince-backsearch.log`）
- `winc-forward <行> [tex]`  正向跳 Atril

## 官方 LaTeX 插件源码

`plugins/latex/` 收录了基于官方 1.1.1 修改的 LaTeX 插件 **1.3.0**（`winc.latex`）完整目录，包含项目配置、Bun 辅助程序、Evince 反向桥、声明式清单、中英文文案、图标、说明与许可证。

插件首次运行会生成项目级 `.winc/latex.json`，以最新修改的 `.tex` 为主入口；已有配置只读且字节不变。每个项目可用 `viewer: "inline"` 选择 Winc 内置预览，或用 `viewer: "evince"` 选择 Evince。Evince 模式由插件按需启动并管理反向跳转桥，无需桌面自启。`latexmk` 负责排版，Winc 或 Evince 负责阅读。详见 **`LATEX-PLUGIN.md`**。

- 插件清单：[`plugins/latex/plugin.json`](plugins/latex/plugin.json)
- 实现原理与配置字段：[`LATEX-PLUGIN.md`](LATEX-PLUGIN.md)
- 原版插件编译截图：[`screenshots/gmk-latex-main-pdf.png`](screenshots/gmk-latex-main-pdf.png)
- 项目配置生成截图：[`screenshots/gmk-latex-project-config.png`](screenshots/gmk-latex-project-config.png)
- 配置驱动编译与 PDF 阅读截图：[`screenshots/gmk-latex-project-pdf.png`](screenshots/gmk-latex-project-pdf.png)
- 本机 Evince Ctrl+点击反向追踪验证：[`screenshots/evince-reverse-search.png`](screenshots/evince-reverse-search.png)
- `gmk` 插件管理 Evince 的真实跳转：[`screenshots/gmk-evince-reverse-search.png`](screenshots/gmk-evince-reverse-search.png)
- `gmk` 的 Evince 项目配置：[`screenshots/gmk-evince-viewer-config.png`](screenshots/gmk-evince-viewer-config.png)

## 一键编译：`.winc/run.json`

Winc 自动检测**不含 LaTeX**，所以在项目根手写 `.winc/run.json` 即可"一键 latexmk 编译/增量/打开/清理/字数"：

```bash
mkdir -p .winc && cp ~/GitDir/winc/run.json.example .winc/run.json
```

在命令面板 “Run Configuration / 运行配置” 触发；首次运行会弹确认。它是**项目目录内**构建（生成项目里的 `main.pdf`+`main.synctex.gz`，供策略 B），与内置预览的缓存构建互不影响。
配置项 `latex.path`（强制引擎/指定 TeX 路径）见 `config.json.example`。

> Winc LaTeX 工具的完整机制（工具链查找、引擎选择、主文件判定、latexmkrc 安全、编译命令与产物、双向 SyncTeX、run.json 字段）见 **`LATEX.md`**。

## 目录内容

```
winc/
├── README.md                          # 本文件：插件源码、两种策略与一键编译
├── LATEX.md                           # Winc LaTeX 工具详解（源码依据）
├── LATEX-PLUGIN.md                    # 项目配置、inline/Evince 与后台桥实现原理
├── plugins/latex/                     # 项目配置版插件 1.3.0 完整源码目录
├── screenshots/                       # 原版与项目配置版的编译、PDF 和配置验证截图
├── run.json.example                   # .winc/run.json 模板（一键 latexmk 等）→ 复制到项目 .winc/run.json
├── config.json.example                # latex.path 等设置示例 → 复制到 ~/.config/winc/ 或项目 .winc/
├── bin/
│   ├── winc-evince-backsearch         # 策略 B：反向桥（监听 Evince + Atril 的 SyncSource）
│   └── winc-forward                   # 策略 B：正向跳 Atril（终端用）
├── autostart/
│   └── winc-evince-backsearch.desktop # 反向桥开机自启项
├── install.sh
└── uninstall.sh
```

## 怎么选

- 只想省心 → **策略 A**（内置分栏预览）。
- 就想用 Atril/Evince 看 PDF → 装**策略 B**（反向自动；正向 `winc-forward` 手动）。
- 两套可同时开：内置预览点击跳源码，外部阅读器的点击由桥跳源码，互不影响。

## 仓库与同步

本仓库同时维护两个远端：

- 原 Git 服务：`Git:/home/git/winc`
- GitHub：[`git@github.com:Chuck0618/winc.git`](https://github.com/Chuck0618/winc)

功能分支的提交和说明书更新会同步推送到这两个远端。插件使用中英文说明、配置示例、安全边界与故障排查分别见 `plugins/latex/README.zh-CN.md`、`plugins/latex/README.md` 和 `LATEX-PLUGIN.md`。
