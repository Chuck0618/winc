# Winc LaTeX 插件使用指南

本指南面向最终用户，假设你已经安装好 Winc、Bun、latexmk 和一个 TeX 发行版。如果还没有，先看 [README.md](README.md) 的系统要求部分。

---

## 目录

- [安装插件](#安装插件)
- [打开项目](#打开项目)
- [第一次编译](#第一次编译)
- [选择阅读模式](#选择阅读模式)
  - [inline：Winc 内置预览](#inlinewinc-内置预览)
  - [evince：系统 Evince + 反向跳转](#evince系统-evince--反向跳转)
- [日常命令](#日常命令)
- [修改项目配置](#修改项目配置)
- [常见问题与排查](#常见问题与排查)
- [卸载插件](#卸载插件)

---

## 安装插件

> **关于 Winc 版本与整行高亮**：用官网原版 Winc 也能正常使用本插件（反向跳转自动回退 `--goto` 定位光标，且没有“慢一拍”问题）；要获得反向跳转后**整行选中高亮**，需安装带 `winc --highlight` 的自定义 Winc 二进制（**`winc` 和终端辅助程序 `winc-pty` 两个文件一起装到同一目录**，如 `/usr/local/bin/`，不要覆盖受 pacman 管理的 `/usr/bin/winc` 与 `/usr/bin/winc-pty`），并用 `winc --help | grep -- --highlight` 验证、**重启 Winc**。完整二进制获取与源码编译步骤见 [README.md「安装」章节](README.md#安装)。

### 1. 复制插件到 Winc 插件目录

```bash
mkdir -p ~/.config/winc/plugins
cp -r /path/to/winc/plugins/latex ~/.config/winc/plugins/chuck.winc-latex
```

### 2. 验证插件清单

```bash
winc plugin check ~/.config/winc/plugins/chuck.winc-latex
```

看到 `0 errors, 0 warnings` 表示清单有效。

### 3. 在 Winc 里启用

打开 Winc → **Settings → Plugins**，找到 `chuck.winc-latex`，勾选启用。若同时存在官方 `winc.latex` 插件，建议禁用 `winc.latex` 以避免工具栏/菜单重复。

首次运行插件命令时，Winc 会弹出 `process` 权限请求，请允许；插件需要启动 `latexmk`、阅读器和反向跳转桥。

---

## 打开项目

**必须在 Winc 中打开一个目录**，而不是单个 `.tex` 文件。插件依赖项目根目录来存放 `.winc/latex.json`。

推荐项目结构：

```
my-paper/
├── main.tex
├── refs.bib
├── figures/
└── .winc/          ← 插件会自动创建
```

---

## 第一次编译

1. 在 Winc 中打开任意 `.tex` 文件。
2. 按 `Ctrl+Shift+P` 打开命令面板。
3. 输入并选择 **LaTeX：编译 PDF**（英文界面为 **LaTeX: Build PDF**）。
4. 插件会：
   - 保存所有打开的文档。
   - 递归查找项目中的 `.tex` 文件，选出修改时间最新的作为主文件。
   - 在项目根创建 `.winc/latex.json`。
   - 调用 `latexmk` 编译。
   - 成功后按默认阅读器（`inline`）打开 PDF。

![inline 模式流程](screenshots/latex-inline-flow.gif)

> 第一次生成 `.winc/latex.json` 后，插件不会再改动它；如果主文件选错，请手动编辑。

---

## 选择阅读模式

插件支持两种 PDF 阅读方式，按项目配置。在 `.winc/latex.json` 中修改 `viewer` 字段：

```json
{
  "viewer": "inline"
}
```

或

```json
{
  "viewer": "evince"
}
```

### inline：Winc 内置预览

- 不需要 Evince，不需要 Python GI。
- 编译成功后，Winc 会以内置分栏预览打开 PDF。
- **正向跳转**：在分栏模式下滚动源码，PDF 预览自动跟随到对应位置。
- **反向跳转**：用鼠标左键点击 PDF 预览中的文字，Winc 跳回对应源码行。

### evince：系统 Evince + 反向跳转

- 需要 Linux + Evince + Python 3（标准库即可，**无需 `python3-gi`**）+ `gdbus` / `dbus-monitor`。
- 编译成功后，插件会启动 Evince 打开 PDF，同时按需启动反向跳转桥。
- **反向跳转**：在 Evince 中按住 **Ctrl** 并用鼠标左键点击 PDF 正文，Winc 会立即跳转到对应源码位置；支持 `--highlight` 的自定义 Winc 会同时**选中并高亮整行**，官方原版 Winc 自动回退为光标定位。

![Evince 反向跳转流程](screenshots/latex-evince-flow.gif)

> 如果点击后没有反应，检查 Evince 桥是否运行：在 Winc 命令面板运行 **LaTeX：启用 Evince 反向跳转**。
>
> 当 `viewer` 为 `evince` 时，插件会在打开 PDF 前自动启动反向跳转桥。

---

## 日常命令

![工具栏概览](screenshots/toolbar-overview.gif)

| 中文命令 | 英文命令 | 作用 |
|----------|----------|------|
| LaTeX：编译 PDF | LaTeX: Build PDF | 保存、编译、按配置打开 PDF。 |
| LaTeX：监视并重编 | LaTeX: Watch and Rebuild | 持续监听文件改动并自动重编。 |
| LaTeX：清理辅助文件 | LaTeX: Clean Auxiliary Files | 删除 `.aux`、`.log`、`.synctex.gz` 等辅助文件，保留 PDF。 |
| LaTeX：启用 Evince 反向搜索 | LaTeX: Enable Evince Reverse Search | 手动启动 Evince 反向跳转桥。 |
| LaTeX：停用 Evince 反向搜索 | LaTeX: Disable Evince Reverse Search | 安全停止反向跳转桥。 |
| LaTeX：正向搜索到 PDF | LaTeX: Forward Search to PDF | 从当前光标跳到 PDF 对应处（`evince` 走 Evince / `skim` 走 Skim / `sioyek` 走 Sioyek，快捷键 `F8`）。 |
| LaTeX：初始化项目配置 (.winc/latex.json) | LaTeX: Initialize Project Config (.winc/latex.json) | 只创建/检查配置，不编译；缺配置时首次运行任意命令也会自动创建。 |

最常用的就是 **编译 PDF**；写长文档时可用 **监视并重编** 自动刷新。

### GUI 入口速查

- **工具栏按钮**（打开 `.tex` 显示）：编译 PDF、监视并重编、正向搜索到 PDF（支持 Linux 与 macOS）。
- **右键菜单**（文件 / 标签 / 编辑器）：编译 PDF、监视并重编、清理辅助文件。
- **命令面板**（`Ctrl+Shift+P`）：上表全部命令。
- **快捷键**：`F8`（正向搜索）。
- **插件设置页**（Settings → Plugins → `chuck.winc-latex`）：`engine`（默认引擎）、`pdfViewer`（默认阅读器）、`bunPath`（Bun 路径）。

### 正向搜索快捷键

默认快捷键为 **`F8`**（Linux 与 macOS 的 `.tex` 文件内有效；Mac 默认媒体键键盘需 `Fn+F8` 或改绑其他键）。工具栏也提供 **正向搜索到 PDF** 按钮。

在 `.tex` 文件里把光标放到目标行，按一下 `F8`，Evince 就会跳转到 PDF 对应位置。

如果 `F8` 冲突，可在 Winc 设置 → **Keybindings** 里搜索 **LaTeX：正向搜索到 PDF** 自行修改。


---

## 修改项目配置

`.winc/latex.json` 示例：

> 提示：该文件支持 `//` 和 `/* */` 注释，插件读取时会忽略它们，且不会改写文件。

```jsonc
{
  // 主 .tex 相对路径
  "root": "main.tex",

  // 引擎：pdf / xelatex / lualatex
  "engine": "xelatex",

  // 输出 PDF 相对路径
  "pdf": "main.pdf",

  // 阅读器：inline 或 evince
  "viewer": "inline",

  // 传给 latexmk 的参数
  "args": [
    "-interaction=nonstopmode",
    "-file-line-error",
    "-synctex=1"
  ]
}
```

### 常用调整

| 场景 | 修改项 |
|------|--------|
| 需要中文支持 | `"engine": "xelatex"` 或 `"lualatex"` |
| 想用 Evince（Linux） | `"viewer": "evince"` |
| 想用 Skim（macOS） | `"viewer": "skim"`（Skim 里反向点击配 `winc --highlight "%file:%line"`，详见 README 的 `skim` 章节） |
| 想用 Sioyek（跨平台） | `"viewer": "sioyek"`（Sioyek 里反向跳转配 `inverse_search_command` 调 `winc --highlight "%1:%2"`，详见 README 的 `sioyek` 章节） |
| 主文件不是最新 `.tex` | 修改 `"root"` 和 `"pdf"` |
| 需要额外参数 | 在 `"args"` 里追加，例如 `"-shell-escape"` |
| 生成的 PDF 文件名不同 | 修改 `"pdf"` |

### 不要做的事

- 不要期望插件会自动修复/补齐/格式化这个文件。
- 不要直接删除 `.winc/latex.json` 后抱怨配置丢失；重新生成会再次按“最新修改”原则选主文件。
- 不要在已有配置时改插件设置里的 `engine` 或 `pdfViewer` 并指望它覆盖项目配置；这两个设置只对**还没有** `.winc/latex.json` 的项目生效。

---

## 常见问题与排查

### 1. 命令面板找不到 LaTeX 命令

- 确认插件已启用（Settings → Plugins → `chuck.winc-latex`）。
- 确认当前打开的是**项目目录**，不是单个文件。
- 确认当前活动文件是 `.tex` 文件（命令的 `when` 条件限制扩展名）。

### 2. 第一次编译报错 "找不到主文件"

- 项目中至少需要一个 `.tex` 文件。
- 如果所有 `.tex` 都在被跳过的目录里（`.git`、`.winc`、`node_modules`、`dist`、`build`、`out`），插件找不到候选文件。

### 3. 编译成功但 PDF 没打开

- 检查 `.winc/latex.json` 中的 `"pdf"` 路径是否正确。
- inline 模式：确认系统有 `pdftoppm` 和 `pdfinfo`（poppler-utils）。
- evince 模式：确认系统有 Evince，并且插件已请求并获得了 `process` 权限。

### 4. Evince 反向跳转没反应

1. 确认 `.winc/latex.json` 中 `"viewer": "evince"`。
2. 在 Winc 命令面板运行 **LaTeX：启用 Evince 反向跳转**。
3. 在终端检查桥是否运行（进程名是 `evince_bridge.py`，本桥只用 Python 标准库，**不需要 `python3-gi`**）：

   ```bash
   pgrep -af evince_bridge.py
   ```

4. 检查日志是否有 `[jump]` 记录与报错：

   ```bash
   tail -n 30 ~/.local/state/winc/evince-backsearch.log
   ```

5. 如果日志里有 `[jump]` 但没高亮整行：先运行 `winc --help | grep -- --highlight` 确认当前二进制是否支持 `--highlight`；不支持则属正常回退（仅跳光标）。若刚替换了二进制，请关闭并重开 Winc 窗口以释放旧进程持有的 `winc-app.sock`。KDE Wayland 下若窗口没切到前台，可安装 `kdotool` 辅助聚焦。

### 5. 提示「未找到终端组件，请重新安装 Winc」或「终端模块未启用」

- **「未找到终端组件，请重新安装 Winc」**：内置终端的辅助进程 `winc-pty` 没找到。主程序只去 **`winc` 所在目录**找 `winc-pty`（或用环境变量 `WINC_PTY` 指定），不会去 `/usr/bin` 或 PATH 找。常见原因是只把自定义 `winc` 拷到了 `/usr/local/bin/`，却没拷 `winc-pty`（另外仓库 `default-members` 只含 `crates/winc`，单独 `cargo build --release` 默认不会编译 `winc-pty`）。
  - 解决：用 `cargo build --release -p winc -p winc-pty` 编出配套的 `target/release/winc-pty`，放到 `/usr/local/bin/winc-pty`（即自定义 `winc` 旁边），**关掉报错的终端标签重新新建终端**（或再点一次「监视并重编」）即可，一般无需重启 Winc。
- **「终端模块未启用，正在后台运行」**：这不是故障。插件「监视并重编」声明在内置终端中运行，但 Winc 设置里的终端模块被关掉了，Winc 自动改在后台执行并在消息栏提示。想看到实时编译终端界面，到 Winc 设置里开启终端模块即可。

---

### 6. 插件提示 "Bun 未找到"

- 先确认系统里实际安装了 Bun，常见位置：
  - `~/.bun/bin/bun`（官方 install 默认）
  - `/usr/bin/bun`（包管理器安装）
  - `/opt/bun/bin/bun`
- 在 Winc 设置里把 `chuck.winc-latex` 的 `bunPath` 改成实际绝对路径，例如 `/usr/bin/bun`。

### 7. 我想从 inline 切换到 evince

直接改 `.winc/latex.json`：

```json
{
  "viewer": "evince"
}
```

然后重新运行 **编译 PDF**。

### 8. 清理时把 PDF 也删了

插件执行的是 `latexmk -c`，默认保留 PDF。如果 PDF 被删，检查你的 `latexmkrc` 或项目级 `latexmk` 配置是否覆盖了 `-c` 的行为。

---

## 卸载插件

```bash
rm -rf ~/.config/winc/plugins/chuck.winc-latex
```

然后重启 Winc。项目里的 `.winc/latex.json` 不会被删除，可以保留或手动清理。

---

## 进一步阅读

- [README.md](README.md) — 仓库总览与系统要求
- [LATEX-PLUGIN.md](LATEX-PLUGIN.md) — 插件实现原理
- [LATEX.md](LATEX.md) — Winc 原生 LaTeX 机制详解
- [plugins/latex/README.zh-CN.md](plugins/latex/README.zh-CN.md) — 插件自带中文说明
