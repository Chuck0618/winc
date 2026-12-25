# Winc 的 LaTeX 工具（详解）

依据 Winc 源码（`github.com/DEEIX-AI/Winc`，分支 `dev`）整理。核心文件：

- `crates/winc-editor/src/tools/latex.rs` —— 找程序、选引擎、定主文件、拼编译命令
- `crates/winc-app/src/app/preview/latex.rs` —— 自动构建、预览、双向 SyncTeX
- `crates/winc-preview/src/synctex.rs` —— 解析 `.synctex.gz`，`forward()/inverse()`
- `crates/winc-config/src/run.rs` —— `.winc/run.json` 运行配置

---

## 1. 三条"编译"路径，别混淆

| 路径 | 触发 | 产物位置 | 用途 |
|------|------|----------|------|
| **项目配置版 LaTeX 插件** | 工具栏或命令面板中的“编译 PDF” | `.winc/latex.json` 指定的项目内 PDF 路径 | 编译成功后按项目 `viewer` 打开 PDF；实现见 `LATEX-PLUGIN.md` |
| **内置预览构建** | 打开 LaTeX 预览 / 保存 `.tex` 时**自动** | Winc 的**缓存目录**（`-outdir=`/`-output-directory=`） | 给内置预览渲染 + 双向同步，不污染项目 |
| **run.json 构建**（手动） | 命令面板"运行配置"/运行按钮 | **项目目录**（`cwd:"."`），生成项目里的 `main.pdf`+`main.synctex.gz` | 插件 Evince 模式或系统默认 PDF 阅读器读的就是这套产物 |

三条路径都使用 `-synctex=1 -interaction=nonstopmode -file-line-error` 这类关键参数，但触发方式、主文件判定和安全处理并不相同。

---

## 2. 工具链怎么找（`find()`，latex.rs 约 71–98 行）

- 设了 `latex.path`（见 §8）→ 按它来：名字含 `tectonic` 用 Tectonic；是 `pdflatex/xelatex/lualatex` 之一就直接用该引擎（不经 latexmk）；其它当 latexmk。
- 没设 → 自动按顺序找 PATH：**`latexmk` → `tectonic` → `pdflatex/xelatex/lualatex`**。都找不到就报"未安装"。

---

## 3. 引擎怎么选（`engine_of()`，latex.rs 约 227–247 行）

对**主文件**文本，按优先级：

1. 前 20 行里的 `% !TEX program=<引擎>` 魔法注释（`MAGIC_LINES=20`）：
   ```latex
   % !TEX program = xelatex
   ```
   程序名可用 `pdflatex`/`xelatex`/`lualatex`（大小写、`-mk` 后缀都识别）。
2. 否则看 `\documentclass` 与 `\usepackage`/`\RequirePackage` 参数：
   出现 `ctex` / `xeCJK` / `fontspec` / `unicode-math` / `xltxtra` 任一 → **XeLaTeX**；否则 **PdfLaTeX**。

用 latexmk 时，若项目 `latexmkrc` 里设了 `$pdf_mode` **且该 rc 已被你同意执行**，则按 `$pdf_mode` 定引擎而不再加引擎参数：

| `$pdf_mode` | 引擎 |
|---|---|
| 1 | pdflatex（`-pdf`） |
| 4 | lualatex（`-lualatex`） |
| 5 | xelatex（`-xelatex`） |

---

## 4. 主文件怎么定（`root_of()`，latex.rs 约 180–190 行；`MAGIC_LINES=20`）

编译"当前文件所属的那一篇"，判定顺序：

1. 当前文件前 20 行里的 `% !TEX root = main.tex` —— **多文件项目首选**，写在各子文件里；
2. 当前文件自身（若是完整文档，即含 `\documentclass`）；
3. 项目里 `\input`/`\include`/`\subfile` 引入了当前文件的那个文档。

> 子文件里加一行 `% !TEX root = main.tex`，在子文件里编译/预览也会走 `main.tex`。

---

## 5. `latexmkrc` 的安全模型（latex.rs 约 270–378 行）

项目 `latexmkrc`（主文件同目录）是一段 **Perl**，由 latexmk 启动时执行 —— 属"项目自带的可执行内容"，Winc **未经你同意不运行**：

- **未同意**：加 `-norc`（跳过项目 rc 与默认查找），再用 `-r` 显式加载**系统级与用户级** rc（`/usr/local/share/latexmk/…`、`$XDG_CONFIG_HOME/latexmk/latexmkrc`、`~/.latexmkrc` 等），保证你自己的配置仍生效。
- **已同意**：正常让 latexmk 读 rc（含项目 rc）。预览里会弹 `latex-rc-confirm` 提示征求同意；rc 内容/命令/参数/目录/env 变化会**重新询问**。

---

## 6. 实际执行的命令与产物（`compile_command`，latex.rs 约 340–430 行）

主文件名写成 `./名字`（防以 `-` 开头的文件名被当选项；各平台统一用 `/`）。

- **latexmk**：
  `latexmk [-pdf|-xelatex|-lualatex] -synctex=1 -interaction=nonstopmode -file-line-error -outdir=<缓存目录> ./main.tex`
- **各引擎直编**：
  `<engine> -synctex=1 -interaction=nonstopmode -file-line-error -output-directory=<缓存目录> ./main.tex`
- **Tectonic**：
  `tectonic -Z continue-on-errors --synctex --keep-logs --outdir <缓存目录> ./main.tex`

产物（都在输出目录）：`<stem>.pdf`、`<stem>.synctex.gz`、`<stem>.log`。
`-synctex=1` 保证有 `.synctex.gz` → 预览才能双向同步；`-file-line-error` 让报错形如 `文件:行:`，供错误列表解析。

---

## 7. 双向 SyncTeX（在内置预览里，preview/latex.rs）

- **自动构建**：`advance_latex` 每帧检查——当前是 LaTeX 且预览不是纯源码，就（在源文件变脏时）后台编译；`latex_saved` 在保存后自动重编。
- **正向（源码→PDF）**：`latex_forward`（约 665–700 行）。把源码可见顶部行经 `Synctex::forward` 映射成页+纵向位置，滚动 PDF 到该处。**仅在分栏 `PreviewMode::Split` 生效。**
- **反向（PDF→源码）**：`latex_source_at`（约 709–749 行）。在预览里**左键点击** → `Synctex::inverse` → `show_source_line`（`set_focus(Editor)` + `scroll_to_line`），即跳回并聚焦源码。

---

## 8. 配置项

`.winc/config.json`（项目）或 `~/.config/winc/config.json`（全局）：

```json
{ "latex": { "path": "xelatex" } }
```

- 省略 `latex.path` → 自动查找（§2）。
- 值可为程序名或可执行文件路径（`~` 指主目录）。
见 `config.json.example`。

---

## 9. 用 run.json 一键编译（本目录 `run.json.example`）

复制到项目根：

```bash
mkdir -p .winc && cp ~/GitDir/winc/run.json.example .winc/run.json
```

字段（源码 `run.rs` 的 `RunConfig`，约 23–34 行；文件位置 `.winc/run.json`）：

| 字段 | 说明 |
|------|------|
| `name` | 必填，文件内唯一 |
| `command` | 必填，**交给 shell 执行**的命令行（`&&`、管道可用） |
| `args` | 追加在 `command` 后的参数，**逐项加引号**原样传 |
| `cwd` | 工作目录，相对打开的目录；省略即打开目录 |
| `env` | 对象 `{"键":"值"}` 附加环境变量 |

- 顶层**只允许** `configurations` 这一个键。
- 执行：在**集成终端**里用你的 shell `-c "<command> <带引号的 args>"`（`terminal/run.rs` 约 282、373–375 行）。
- **首次运行/内容改动会弹确认**（`RunConfig::approval`）。
- 自动检测**不含 LaTeX**，所以 LaTeX 配置需手写（本模板即给出编译/增量/打开/清理/字数等常用项）。

> 注意 run.json 是"项目目录内"构建：产物 `main.pdf`+`main.synctex.gz` 落在项目里，正好供插件 Evince 模式或系统默认 PDF 阅读器使用；与内置预览的缓存构建互不影响。

---

## 10. 常见场景

- **中文文档**：`\usepackage{ctex}` 或 `xeCJK` → 自动选 XeLaTeX；也可 `% !TEX program=xelatex` 或 `latex.path:"xelatex"` 强制。
- **多文件**：子文件首行加 `% !TEX root = main.tex`。
- **需要项目 `latexmkrc`**：首次预览点同意即可（或 `latex.path` 指你自己的 latexmk 并自备用户级 rc）。
- **要"干净目录 + 外部阅读器"**：用 run.json 的编译项在目录内构建；Winc 预览的产物不写在目录里。

## 11. 常见问题

- **找不到 TeX**：装 TeX Live（含 `latexmk`）或 Tectonic；或用 `latex.path` 指定。
- **预览 PDF 不更新**：保存触发重编；或确认预览模式不是纯源码。
- **外部阅读器点不动**：若使用插件 Evince 模式，需项目里有 `.synctex.gz`，并执行 **LaTeX: Enable Evince Reverse Search** 启动插件桥（见 `LATEX-PLUGIN.md`）。
- **只想外部构建别生成一堆缓存**：run.json 构建在项目目录，可再用清理项 `latexmk -c` 收。
