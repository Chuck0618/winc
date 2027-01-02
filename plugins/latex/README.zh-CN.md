# LaTeX

[English](README.md) · 简体中文

使用 `latexmk` 编译项目级 `.winc/latex.json` 中配置的 LaTeX 主入口，可选择 Winc 内置预览（inline）、Evince（Linux）、Skim（macOS）或 Sioyek（跨平台）阅读 PDF，并支持监视重编、清理辅助文件和正反向跳转。

## 所需程序

- Winc `0.3.978` 或更高版本。
- Bun `1.5` 或更高版本。插件设置 `bunPath` 默认为 `~/.bun/bin/bun`（Winc 会展开 `~/`），也可写其他绝对路径，例如 `/usr/bin/bun`、`/opt/bun/bin/bun` 或 `/home/gmk/.bun/bin/bun`。
- `latexmk` 及包含所选引擎的 TeX 发行版。
- 仅 Evince 模式需要 Linux、Evince、Python 3 与 Python GI/Gio。`inline`、`skim` 和 `sioyek` 模式都不需要 Python GI 或后台桥；`skim` 模式需要 macOS 与 Skim（正向用其自带 `displayline`，反向用 Skim 原生自定义命令）；`sioyek` 模式跨平台，正反向都走 Sioyek 原生 SyncTeX 能力。

Bun 辅助程序按需启动 `latexmk`、`winc`、Evince 和随插件发布的 Python 反向跳转桥。请只安装和运行你信任的本插件源码。

## 项目配置

在 Winc 中打开项目目录后，首次执行任一 LaTeX 命令会创建 `.winc/latex.json`。该文件支持 `//` 和 `/* */` 注释，插件读取时会忽略它们，且不会改写已有文件：

```json
{
  "version": 1,
  "root": "path/to/main.tex",
  "engine": "pdf",
  "pdf": "path/to/main.pdf",
  "viewer": "inline",
  "args": [
    "-interaction=nonstopmode",
    "-file-line-error",
    "-synctex=1"
  ]
}
```

首次生成时，插件递归查找项目中的 `.tex` 文件，选择**修改时间最新**的文件作为 `root`。修改时间相同时优先当前打开的 `.tex`；仍并列时按相对路径字典序选择。`engine` 和 `viewer` 来自插件的 `engine`、`pdfViewer` 默认设置，`pdf` 默认由 `root` 换扩展名得到。把 `viewer` 改为 `evince` 即可使用 Evince 与反向跳转。

扫描跳过 `.git`、`.winc`、`node_modules`、`dist`、`build`、`out` 和符号链接。没有 `.tex` 或未打开项目目录时不会创建配置。

**已有 `.winc/latex.json` 绝不因运行插件而修改。** 插件不会格式化、修复、补齐或迁移它；配置无效时只报错。之后修改插件的默认引擎也不会覆盖项目配置。

字段：

| 字段 | 含义 |
| ---- | ---- |
| `root` | 必填，项目内的主 `.tex` 相对路径。 |
| `engine` | `pdf`、`xelatex` 或 `lualatex`。 |
| `pdf` | 项目内的 PDF 相对路径；省略时由 `root` 推导。 |
| `viewer` | `inline`、`evince`、`skim` 或 `sioyek`；省略时读取插件默认设置，不回写文件。 |
| `args` | build/watch 传给 latexmk 的参数字符串数组；省略时使用上图默认值。clean 不读取此字段。 |
| `version` | 当前固定为 `1`。 |

## 命令

| 命令 | 行为 |
| ---- | ---- |
| LaTeX：编译 PDF | 保存全部文档，在主文件目录编译；成功后用配置的 Winc inline 或 Evince 阅读器打开存在且完整的 PDF。 |
| LaTeX：监视并重新编译 | 保存全部文档，以 `-pvc -view=none` 持续监视；已有有效 PDF 在配置的阅读器中立即打开，否则等首次生成的 PDF 完整且写入稳定后打开。 |
| LaTeX：清理辅助文件 | 在主文件目录执行 `latexmk -c`，保留 PDF。 |
| LaTeX：启用 Evince 反向跳转 | 手动启动或复用插件管理的单实例后台桥，不创建项目配置。 |
| LaTeX：停用 Evince 反向跳转 | 核验 PID、脚本真实路径和启动标识后停止插件桥，不创建项目配置。 |
| LaTeX：正向搜索到 PDF | `evince` 时调 Evince `SyncView`（Linux），`skim` 时调 Skim `displayline`（macOS），`sioyek` 时调 Sioyek 原生 SyncTeX 命令行（跨平台）；工具栏按钮 + 默认 `F8`（macOS 媒体键键盘可用 `Fn+F8` 或改绑）。 |
| LaTeX：初始化项目配置 (.winc/latex.json) | 只创建/检查 `.winc/latex.json`，不编译。所有 LaTeX 命令在配置缺失时也会自动创建。 |

## GUI 接口

| 入口 | 包含内容 |
| ---- | ---- |
| 工具栏按钮（`.tex` 打开时） | 编译 PDF、监视并重编、正向搜索到 PDF（`F8`，Linux/macOS） |
| 右键菜单（文件 / 标签 / 编辑器） | 编译 PDF、监视并重编、清理辅助文件 |
| 命令面板（`Ctrl+Shift+P`） | 上方所有命令 |
| 插件设置页 | `engine`（默认引擎）、`pdfViewer`（默认阅读器）、`bunPath`（Bun 路径） |

> 当 `viewer` 为 `evince` 时，打开 PDF 前会自动启用反向跳转桥，不需要桌面自启。桥持续运行到执行停用命令或退出登录；重复编译不会重复启动。inline 模式不会启动桥。启停命令不依赖当前 TeX 文件，可随时使用。`Ctrl+点击` 反向搜索时，桥优先调用 `winc --highlight` 选中并高亮目标整行（不支持 `--highlight` 的 Winc 自动回退为 `winc --goto` 光标跳转）。

编译使用 `-file-line-error` 时，形如 `./main.tex:12: Undefined control sequence.` 的输出会成为编辑器诊断或终端链接。



## macOS Skim 模式（viewer 设为 "skim"）

- 在 `.winc/latex.json` 中把 `"viewer"` 设为 `"skim"`。编译/监视成功后用 `open -a Skim` 打开 PDF，Skim 会自动随文件变化刷新，**不需要启动任何后台桥**。插件会自动给子进程 PATH 补上 `/opt/homebrew/bin`、`/usr/local/bin`、`/Library/TeX/texbin`，从 Dock/Finder 启动 Winc 也能找到 `latexmk`。
- 正向跳转按 `F8`（或点工具栏「正向搜索到 PDF」），调用 Skim 的 `displayline -r <行> <PDF> <TEX>`。首次调用若弹出「Winc 想要控制 Skim」请点「允许」（一次后永久生效；若误拒可在 macOS 系统设置 → 隐私与安全性 → 自动化 中重新勾选 Winc → Skim）。
- 反向跳转在 Skim → Settings → Sync 里把 Preset 设为 **Custom**：Command 填 `/Applications/winc.app/Contents/MacOS/winc`（带 `--highlight` 的补丁版），Arguments 填 `--highlight "%file:%line"`（或执行 `defaults write net.sourceforge.skim-app.skim SKTeXEditorPreset -string ""`、`SKTeXEditorCommand` 为上述路径、`SKTeXEditorArguments -string '--highlight "%file:%line"'` 后重启 Skim）。在 Skim 里按反跳手势（如 `Shift+Command+点击`）即可让运行中的 Winc 跳到对应 `.tex` 并整行高亮。
- 若与官方 `winc.latex` 出现重复按钮，请在 Winc 设置中禁用官方 `winc.latex`。

## Sioyek 模式（viewer 设为 "sioyek"，跨平台）

- 在 `.winc/latex.json` 中把 `"viewer"` 设为 `"sioyek"`。编译/监视成功后用 Sioyek 打开 PDF（macOS 自动识别 `/Applications/sioyek.app`，其他平台在 PATH 里找 `sioyek`）；Sioyek 是单实例应用，已在运行时新进程经 IPC 转发命令后退出、运行中的实例原位刷新 PDF，**不需要启动任何后台桥**。
- 正向跳转按 `F8`（或点工具栏「正向搜索到 PDF」），调用 Sioyek 原生 SyncTeX 命令行 `sioyek --forward-search-file <TEX> --forward-search-line <行> <PDF>`；PDF 未打开时 Sioyek 会自动打开并跳到对应行。
- 反向跳转由 Sioyek 原生 `inverse_search_command` 完成：在 `~/.config/sioyek/prefs_user.config` 写 `inverse_search_command /Applications/winc.app/Contents/MacOS/winc --highlight "%1:%2"`（`%1` 文件、`%2` 行号、`%3` 列号）。默认反跳手势为 `F4` 切换 synctex 模式后**右键**点击 PDF；也可在 `keys_user.config` 绑定 `synctex_under_cursor <快捷键>`，或在 prefs_user.config 设 `control_click_command synctex_under_cursor` 用 Ctrl+点击反跳。

## 反向跳转高亮与 Winc 版本说明

- 插件要求 Winc `>=0.3.978`，只申请 `process` 权限，与官方 `winc.latex` 同时存在时建议在设置里只启用本插件，避免菜单重复。
- 反向桥优先调用 `winc --highlight` 选中并高亮目标整行，遇到不支持 `--highlight` 的官方 Winc 自动回退 `winc --goto`（仅移动光标）。正向搜索 `F8` 与「编译 PDF / 监视并重编」在两种二进制上都完全相同。
- 官方原版 Winc 0.4.0 暂不带 `--highlight`；要获得整行高亮，需安装带该参数的自定义二进制（例如放到 `/usr/local/bin/winc`，不要覆盖受 pacman 管理的 `/usr/bin/winc`），并**重启 Winc** 让新二进制接管 `winc-app.sock`。验证命令：`winc --help | grep -- --highlight`。若遇到「未找到终端组件」，是因为自定义目录里只有 `winc` 而旁边缺了终端辅助程序 `winc-pty`（`helper_path` 只找 `winc` 所在目录或 `WINC_PTY`；且 `cargo build --release` 默认只编 `winc`，需加 `-p winc -p winc-pty`），把配套 `winc-pty` 放到同一目录即可。「监视并重编」默认在 Winc 内置终端中运行，若设置里关掉了终端模块，Winc 会提示「终端模块未启用，正在后台运行」并自动改为后台编译，属正常现象。

## 安全与限制

- `bunPath` 支持绝对路径，因此插件需要通用 `process` 权限。辅助程序会按配置直接启动 `latexmk`、`winc`、Evince 和 Python 桥；Winc 对 Bun 的审批不能限制其子进程。
- `latexmk` 会读取项目中的 `latexmkrc` 或 `.latexmkrc` Perl 配置。只编译你信任的项目。
- `root`、`pdf` 必须是项目内相对路径；插件拒绝绝对路径、`..` 越界，以及真实路径逃到项目外的主文件/PDF 符号链接。`.winc` 本身也不能是符号链接。
- 首版只支持 latexmk，不支持任意编译命令或 Tectonic。
- 默认在主文件所在目录编译。若 `args` 自定义 `-outdir` 等输出参数，请同时正确设置 `pdf`；clean 不推导自定义输出目录，需要手动清理该目录。
- 本修改版只支持本机项目；SSH 远端项目的自动 PDF 打开请使用官方 1.1.1 插件。
- `-c` 保留 PDF；`-C` 会删除 PDF 等最终产物，二者不要混淆。

## 故障排查

- **没有生成 `.winc/latex.json`**：确认已打开项目目录、项目中存在 `.tex`，且当前用户可写项目根目录。已有配置不会被重建或修复。
- **主入口选错**：首次生成按最新 mtime 选择；直接编辑 `root`，并同步调整 `pdf`。插件之后不会再改动该文件。
- **Evince 没有打开**：确认 `viewer` 为 `evince`、Evince 在 PATH 中，并检查 `$XDG_STATE_HOME/winc/evince-backsearch.log`（默认 `~/.local/state/winc/evince-backsearch.log`）。
- **Ctrl+点击没有跳转**：确认已生成 `.synctex.gz`，运行「启用 Evince 反向跳转」，并检查上述日志中的 `[jump]`。如果仍有桌面自启旧桥，请先停用旧桥，避免重复跳转。
- **想完全停用后台桥**：运行「停用 Evince 反向跳转」。下次在 Evince 模式编译会按需重新启用；inline 模式不会启用。
- **Bun 找不到**：把插件设置 `bunPath` 改为实际绝对路径（如 `/usr/bin/bun` 或 `~/.bun/bin/bun`）。
- **正向搜索没反应**：确认 `viewer` 为 `evince`、PDF 已用 Evince 打开，并且系统安装了 `gdbus`（GLib 工具，通常随 Evince 一起安装）。该命令依赖 Evince 的 D-Bus `SyncView` 接口。
