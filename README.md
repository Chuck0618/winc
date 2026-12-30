# Winc LaTeX 项目配置版插件

[English README](README.en.md) · 简体中文

本仓库是 [Winc 编辑器](https://github.com/DEEIX-AI/Winc) 的 LaTeX 插件源码（项目配置版）。
它基于官方 `winc.latex` 1.1.1 扩展而来，当前版本 **1.5.3**，核心能力包括：

- 按项目生成并维护 `.winc/latex.json`，首次创建后**只读、不回写、不格式化**。
- 一条命令完成 `latexmk` 编译、监视重编、清理辅助文件。
- 每个项目独立选择 PDF 阅读方式：
  - `inline`：Winc 内置分栏预览，源码 ↔ PDF 双向 SyncTeX 跟随/点击跳转。
  - `evince`：系统 Evince 阅读器，Ctrl+点击反向跳回 Winc 源码。
- Evince 反向跳转桥由插件按需启动、单实例管理，**不再需要桌面自启脚本**。
- 中英文界面、完整单元测试、真实环境验证。

> 如果你只想下载使用，直接看 [使用指南](USER-GUIDE.md)；
> 如果你想了解实现细节，阅读 [LATEX-PLUGIN.md](LATEX-PLUGIN.md)。

---

## 目录

- [功能总览](#功能总览)
- [系统要求](#系统要求)
- [安装](#安装)
- [快速开始](#快速开始)
- [项目配置 `.winc/latex.json`](#项目配置-winclatexjson)
- [两种阅读模式](#两种阅读模式)
- [Evince 反向搜索](#evince-反向搜索)
- [可选：`.winc/run.json` 手动编译模板](#可选wincrunjson-手动编译模板)
- [目录说明](#目录说明)
- [开发与测试](#开发与测试)
- [迁移说明](#迁移说明)
- [仓库与同步](#仓库与同步)
- [许可证](#许可证)

---

## 功能总览

| 功能 | 说明 |
|------|------|
| **项目级配置** | 每个 LaTeX 项目拥有独立的 `.winc/latex.json`，记录主文件、引擎、PDF 路径、阅读器和 `latexmk` 参数。 |
| **首次自动生成** | 第一次运行任一 LaTeX 命令（`init-config` / `build` / `watch` / `clean` / `open-pdf` / `forward`）时，若缺少配置会自动生成。 |
| **配置只读保证** | 已有 `.winc/latex.json` 不会被覆盖、修复、补齐或迁移；字段缺失只在内存中使用默认值。 |
| **Build PDF** | 保存全部文档 → `latexmk` 编译 → 成功后按 `viewer` 打开 PDF。 |
| **Watch and Rebuild** | `-pvc -view=none` 持续监听，PDF 就绪后自动在配置的阅读器中打开。 |
| **Clean Auxiliary Files** | 执行 `latexmk -c`，保留 PDF。 |
| **Open/Jump to PDF** | 不编译，直接打开或聚焦项目 PDF（`F9`）。 |
| **Forward Search** | 从 `.tex` 光标位置跳转到 Evince PDF 对应位置（`F8`，仅 Linux）。 |
| **Evince 反向跳转** | evince 模式下自动启动桥；Evince 中 `Ctrl+点击` PDF 跳回 Winc 源码。 |
| **inline 阅读** | 使用 Winc 内置 PDF 预览，支持 SyncTeX 正向/反向跳转，无需 Evince。 |
| **中英双语** | 插件界面文案提供简体中文与英文。 |

## 功能接口清单

### 1. 工具栏按钮（打开 `.tex` 文件时显示）

| 按钮 | 命令 ID | 作用 | 快捷键 |
|------|---------|------|--------|
| 编译 PDF | `chuck.winc-latex.build-pdf` | 保存 → `latexmk` 编译 → 打开 PDF | — |
| 监视并重编 | `chuck.winc-latex.watch` | 持续监听重编并自动打开 PDF | — |
| 正向搜索到 Evince | `chuck.winc-latex.forward-search` | 从源码光标跳转到 Evince PDF 对应处（仅 Linux） | `F8` |
| 打开/跳转到 PDF | `chuck.winc-latex.open-pdf` | 不编译，打开或聚焦 PDF | `F9` |

### 2. 命令面板（`Ctrl+Shift+P`）

| 中文名称 | 英文名称 | 命令 ID | 说明 |
|----------|----------|---------|------|
| LaTeX：编译 PDF | LaTeX: Build PDF | `chuck.winc-latex.build-pdf` | 编译并打开 PDF |
| LaTeX：监视并重新编译 | LaTeX: Watch and Rebuild | `chuck.winc-latex.watch` | 持续监视重编 |
| LaTeX：清理辅助文件 | LaTeX: Clean Auxiliary Files | `chuck.winc-latex.clean` | `latexmk -c` 清理辅助文件 |
| LaTeX：启用 Evince 反向跳转 | LaTeX: Enable Evince Reverse Search | `chuck.winc-latex.evince-start` | 手动启动反向跳转桥（evince 模式下通常自动启动） |
| LaTeX：停用 Evince 反向跳转 | LaTeX: Disable Evince Reverse Search | `chuck.winc-latex.evince-stop` | 停止反向跳转桥 |
| LaTeX：正向搜索到 Evince | LaTeX: Forward Search to Evince | `chuck.winc-latex.forward-search` | 源码 → PDF 跳转（Linux，`F8`） |
| LaTeX：打开/跳转到 PDF | LaTeX: Open/Jump to PDF | `chuck.winc-latex.open-pdf` | 不编译打开/聚焦 PDF（`F9`） |
| LaTeX：初始化项目配置 (.winc/latex.json) | LaTeX: Initialize Project Config | `chuck.winc-latex.init-config` | 立即生成 `.winc/latex.json`（不编译） |

### 3. 右键菜单（文件 / 标签 / 编辑器）

- 编译 PDF
- 监视并重编
- 清理辅助文件

### 4. 快捷键

| 快捷键 | 命令 | 生效条件 |
|--------|------|----------|
| `F8` | 正向搜索到 Evince | Linux + 当前 `.tex` 文件 |
| `F9` | 打开/跳转到 PDF | 当前 `.tex` 文件 |

快捷键冲突时可在 **Settings → Keybindings** 中搜索对应命令修改。

### 5. 插件设置项（Settings → Plugins → chuck.winc-latex）

| 设置键 | 名称 | 可选值 | 默认值 | 说明 |
|--------|------|--------|--------|------|
| `engine` | TeX 引擎 | `pdf` / `xelatex` / `lualatex` | `pdf` | 默认编译引擎，可被 `.winc/latex.json` 的 `engine` 覆盖 |
| `pdfViewer` | PDF 阅读器 | `inline` / `evince` | `inline` | 默认阅读器，可被 `.winc/latex.json` 的 `viewer` 覆盖 |
| `bunPath` | Bun 路径 | 文件路径 | `~/.bun/bin/bun` | Bun 可执行文件路径 |

### 6. 项目配置文件 `.winc/latex.json`

| 字段 | 类型 | 说明 |
|------|------|------|
| `version` | `1` | 配置版本号 |
| `root` | string | 主 `.tex` 文件相对路径 |
| `engine` | string | `pdf` / `xelatex` / `lualatex` |
| `pdf` | string | 输出 PDF 相对路径 |
| `viewer` | string | `inline` / `evince` |
| `args` | string[] | 传给 `latexmk` 的参数 |

支持 JSONC 注释；已存在的配置不会被插件覆盖。

---

## 系统要求

### 必需

| 依赖 | 版本/说明 | 用途 |
|------|-----------|------|
| [Winc](https://github.com/DEEIX-AI/Winc) | ≥ 0.3.978 | 加载声明式插件清单。 |
| [Bun](https://bun.sh/) | ≥ 1.5 | 运行插件辅助程序。 |
| `latexmk` | 任一版本 | 驱动编译；实际引擎由配置决定。 |
| TeX 发行版 | 包含 `pdflatex` / `xelatex` / `lualatex` 中至少一个 | 提供排版引擎。 |

### 按阅读模式可选

| 依赖 | inline 模式 | evince 模式 | 说明 |
|------|-------------|-------------|------|
| `pdftoppm`、`pdfinfo`（poppler-utils） | 需要 | 不需要 | Winc 内置预览在 Linux 上渲染 PDF。 |
| Evince | 不需要 | 需要 | 外部 PDF 阅读器。 |
| Python 3（标准库即可，**无需 `python3-gi`**） | 不需要 | 需要 | 监听 Evince `SyncSource` 并执行 `winc --goto`。 |
| `gdbus`、`dbus-monitor`（GLib/dbus 工具） | 不需要 | 需要 | 正向搜索调用 Evince `SyncView`，反向监听 D-Bus 信号。 |

### 快速检查

```bash
# Winc 版本
winc --version

# Bun 版本（也可能是 /usr/bin/bun 等）
bun --version
# 或 ~/.bun/bin/bun --version
# 或 /usr/bin/bun --version

# 编译工具
which latexmk && which pdflatex

# inline 模式需要
which pdftoppm

# evince 模式需要（无需 python3-gi）
which evince
which gdbus
which dbus-monitor
```

---

## 安装

### 1. 获取本仓库

```bash
git clone https://github.com/Chuck0618/winc.git
cd winc
```

### 2. 安装插件到 Winc

将 `plugins/latex/` 复制到 Winc 插件目录：

```bash
mkdir -p ~/.config/winc/plugins
cp -r plugins/latex ~/.config/winc/plugins/chuck.winc-latex
```

### 3. 验证插件

```bash
winc plugin check ~/.config/winc/plugins/chuck.winc-latex
```

期望输出：

```
0 errors, 0 warnings
```

### 4. 配置 Bun 路径（如需要）

如果 Bun 不在默认路径 `~/.bun/bin/bun`，在 `~/.config/winc/config.json` 中指定实际路径：

```json
{
  "plugins": {
    "settings": {
      "chuck.winc-latex": {
        "bunPath": "/usr/bin/bun"
      }
    }
  }
}
```

> `bunPath` 接受任意绝对路径，例如 `/usr/bin/bun`、`/opt/bun/bin/bun`、`/home/gmk/.bun/bin/bun`。Winc 也会展开 `~/`，因此 `~/.bun/bin/bun` 在大多数 Linux 上可直接使用。

### 5. 启用插件

打开 Winc → **Settings → Plugins**，确认 `chuck.winc-latex` 已启用。
首次运行插件命令时，Winc 会请求 `process` 权限，请点击同意；插件需要该权限才能启动 `latexmk`、`winc`、Evince 及 Python 桥。

---

## 快速开始

1. **在 Winc 中打开一个 LaTeX 项目目录**（必须打开目录，而不是单个文件）。
2. 打开任意 `.tex` 文件，按 `Ctrl+Shift+P` 打开命令面板，运行：
   - 中文环境：**LaTeX：编译 PDF**
   - 英文环境：**LaTeX: Build PDF**
3. 插件会在项目根创建 `.winc/latex.json`，然后执行 `latexmk`。
4. 编译成功后，PDF 会在配置的阅读器中打开；默认是 `inline`（Winc 内置预览）。

### 上手动画

以下 GIF 在 `gmk` 的 Winc 0.3.1030 + 插件 1.5.3 上录制：

**inline 模式**

![LaTeX inline 使用流程](screenshots/latex-inline-flow.gif)

**evince 模式**

![LaTeX Evince 反向跳转流程](screenshots/latex-evince-flow.gif)

---


> 提示：声明式插件没有“打开项目即执行”的钩子。本插件采用**首次使用时自动创建**策略：首次点「编译 PDF」「打开/跳转到 PDF」或按 `F8` 正向搜索时若缺少 `.winc/latex.json` 会自动生成。也可在命令面板运行 **LaTeX：初始化项目配置 (.winc/latex.json)** 立即创建。

## 项目配置 `.winc/latex.json`

首次运行任一 LaTeX 命令后，项目根会出现 `.winc/latex.json`：

> 提示：该文件支持 `//` 单行和 `/* */` 块注释；插件读取时会忽略注释，且**不会**改写文件。你可以放心添加说明。

```jsonc
// .winc/latex.json — chuck.winc-latex 项目配置
{
  // 主 .tex 文件相对路径
  "version": 1,
  "root": "path/to/main.tex",

  // 编译引擎：pdf | xelatex | lualatex
  "engine": "pdf",

  // 输出 PDF 相对路径
  "pdf": "path/to/main.pdf",

  // 阅读器：inline | evince
  "viewer": "inline",

  // 传给 latexmk 的参数
  "args": [
    "-interaction=nonstopmode",
    "-file-line-error",
    "-synctex=1"
  ]
}
```

### 字段说明

| 字段 | 必填 | 说明 |
|------|------|------|
| `version` | 是 | 当前固定为 `1`。 |
| `root` | 是 | 项目内主 `.tex` 文件的相对路径。 |
| `engine` | 否 | `pdf`、`xelatex`、`lualatex` 之一；缺失时使用插件默认。 |
| `pdf` | 否 | 项目内 PDF 的相对路径；省略时由 `root` 改扩展名得到。 |
| `viewer` | 否 | `inline` 或 `evince`；省略时只在内存中使用插件 `pdfViewer` 默认值，**不回写文件**。 |
| `args` | 否 | `build`/`watch` 传给 `latexmk` 的字符串数组；省略时使用上图默认值。 |

### 首次选择主文件的规则

插件递归查找项目中的 `.tex` 文件，跳过 `.git`、`.winc`、`node_modules`、`dist`、`build`、`out` 和符号链接：

1. 选择**修改时间最新**的文件。
2. 修改时间相同，优先当前打开的 `.tex`。
3. 仍并列，按相对路径字典序选择。

如果选错，直接编辑 `.winc/latex.json` 的 `root` 并同步调整 `pdf`；插件之后不会再改动该文件。

### 重要原则：配置只读

- 已有 `.winc/latex.json` 不会因为运行插件而被覆盖、格式化、修复或迁移。
- 后续修改插件设置中的 `engine` 或 `pdfViewer`，只影响尚未创建配置的项目，以及已有配置**明确缺少对应字段**时的内存默认值。
- 配置无效时插件只报错，不自动修改文件。

---

## 两种阅读模式

### inline（默认）

- 编译成功后，Winc 使用内置 PDF 预览打开 PDF。
- **正向**：在分栏模式下滚动源码，PDF 预览自动跟随。
- **反向**：在 PDF 预览上直接左键点击，Winc 跳回对应源码行。
- 不需要 Evince，不启动任何后台桥。

### evince

- 编译成功后，插件先确保反向跳转桥运行，再启动系统 Evince 打开 PDF。
- 在 Evince 中按住 **Ctrl + 左键** 点击正文，即可跳回 Winc 源码对应行。
- 桥是单实例的，重复编译不会重复启动。
- 切换方法：把 `.winc/latex.json` 中的 `"viewer"` 改成 `"evince"`，或在插件设置里把 `pdfViewer` 默认值设为 `evince`（仅影响新配置）。

---

## Evince 反向搜索

当 `viewer` 为 `evince` 时，插件会自动管理反向跳转桥；你也可以手动控制：

| 命令 | 作用 |
|------|------|
| **LaTeX: Enable Evince Reverse Search** | 手动启动或复用单实例桥。 |
| **LaTeX: Disable Evince Reverse Search** | 核验 PID、脚本真实路径和进程启动时间后，安全停止桥。 |

> 说明：当 `viewer` 为 `evince` 时，插件在打开 PDF 前**自动**启动反向跳转桥，不需要手动开启；显式启停命令仅在需要手动干预时使用。

### 正向搜索（源码 → Evince PDF）

在 `evince` 模式下，按一下 **`F8`** 即可从当前光标所在的 LaTeX 源码位置跳转到 Evince PDF 的对应位置并高亮。工具栏也提供 **正向搜索到 Evince** 按钮，同样可以按 `Ctrl+Shift+P` 运行命令。

![正向搜索到 Evince 演示](screenshots/forward-search-demo.gif)

该命令会：

1. 读取 `.winc/latex.json` 找到项目 PDF。
2. 通过 D-Bus 调用 Evince 的 `SyncView` 方法。
3. 自动兼容 Evince 49+ 的 `org.gnome.Evince.Daemon` 与旧版的 `org.gnome.evince.Daemon`。

如果 `F8` 与其他快捷键冲突，可在 Winc 设置 → **Keybindings** 中修改。

### 打开/跳转到 PDF

工具栏新增 **打开/跳转到 PDF** 按钮，默认快捷键 **`F9`**。

![打开/跳转到 PDF 演示](screenshots/jump-to-pdf-real.gif)

- `inline` 模式：打开 Winc 内置预览并跳转到项目 PDF。
- `evince` 模式：打开/聚焦 Evince 中的项目 PDF（必要时启动反向跳转桥）。
- 不重新编译，只打开或聚焦已有 PDF。

如果 `F9` 冲突，可在 Winc 设置 → **Keybindings** 中修改。

### 桥的运行机制

- Shell 脚本 `plugins/latex/scripts/evince_bridge.py`（基于 `dbus-monitor`）监听 Evince/Atril 的 D-Bus `SyncSource` 信号。
- 收到信号后执行 `winc --goto 文件:行[:列]`，跳回 Winc。
- 桥持有 `$XDG_RUNTIME_DIR/winc-latex-evince-bridge.lock` 文件锁，保证同一用户会话只有一个监听器。
- 元数据记录 PID、脚本 realpath 和 `/proc` 启动时间，`Disable` 命令只杀身份核验通过的进程。
- 日志默认写入 `~/.local/state/winc/evince-backsearch.log`。

更多实现细节见 [LATEX-PLUGIN.md](LATEX-PLUGIN.md)。

---

## 可选：`.winc/run.json` 手动编译模板

如果你不想使用插件，或者需要完全自定义命令，本仓库提供 `run.json.example`：

```bash
mkdir -p .winc && cp /path/to/winc/run.json.example .winc/run.json
```

然后在 Winc 命令面板运行 **Run Configuration / 运行配置**。

该模板包含：

- `latexmk` 编译（pdf / xelatex / lualatex）
- `-pvc` 持续监听
- 用 `xdg-open` 打开 PDF
- `texcount` 字数统计
- `latexmk -c` / `-C` 清理

> 这是 Winc 原生的运行配置机制，与插件的 `build/watch/clean` 是并行的两条路径。
> Winc 内置预览会自动在缓存目录构建；`run.json` 构建在项目目录内生成 `main.pdf`+`main.synctex.gz`。
> 三条路径的详细对比见 [LATEX.md](LATEX.md)。

---

## 目录说明

```
winc/
├── README.md                 # 本文件（中文主 README）
├── README.en.md              # 英文 README
├── USER-GUIDE.md             # 中文使用指南
├── USER-GUIDE.en.md          # 英文使用指南
├── LATEX.md                  # Winc 原生 LaTeX 机制详解
├── LATEX-PLUGIN.md           # 本项目配置版插件的实现原理
├── plugins/latex/            # 插件 1.5.3 完整源码
│   ├── plugin.json           # 声明式清单
│   ├── scripts/              # Bun/TypeScript 辅助程序
│   ├── scripts/evince_bridge.py      # Evince 反向跳转桥（Python 标准库，无需 python3-gi）
│   ├── locales/              # 中英界面文案
│   ├── README.md             # 插件英文说明
│   ├── README.zh-CN.md       # 插件中文说明
│   └── CHANGELOG.md          # 版本历史
├── tests/                    # Bun 测试（50 项）
├── screenshots/              # 验证截图与上手动画
├── run.json.example          # Winc 运行配置模板
└── config.json.example       # Winc 设置示例
```

---

## 开发与测试

```bash
cd /path/to/winc
bun test
# 如果 bun 不在 PATH，请用完整路径，例如 /usr/bin/bun test
```

当前状态：**50 通过，0 失败，191 个断言**。

测试覆盖：

- 项目配置生成、缺省、覆盖与字节不变性
- inline / evince 阅读路由
- Evince 桥单实例、并发、身份核验与停用
- 插件清单字段与版本
- 无 Evince 环境下 inline 仍正常工作

---

## 迁移说明

### 从旧版独立桥迁移

本仓库早期包含 `bin/winc-evince-backsearch`、`install.sh`、`autostart/*.desktop` 等独立桥脚本，这些已迁出到 `winc-evince-legacy/` 目录（不在本仓库跟踪中）。

- 若你之前通过 `install.sh` 安装了桌面自启桥，建议：
  1. 停用并删除旧自启项。
  2. 改用插件 1.5.3 的 `evince` 模式，桥由插件按需管理。
- 新用户无需关心旧桥，直接安装插件即可。

### 从官方 1.1.1 插件迁移

- 官方 `winc.latex` 1.1.1 使用固定命令直接调用 `latexmk`，无项目配置。
- 本版本命令 ID 保持 `build-pdf`、`watch`、`clean`，因此原有工具栏按钮和菜单继续有效。
- 首次运行会生成 `.winc/latex.json`，之后按项目配置执行。

---

## 仓库与同步

本仓库同时维护两个远端：

- 原 Git 服务：`Git:/home/git/winc`
- GitHub：[https://github.com/Chuck0618/winc.git](https://github.com/Chuck0618/winc)

功能提交与文档更新会同步推送到这两个远端。

---

## 许可证

- 插件源码（`plugins/latex/`）采用 **MIT** 许可证，见 `plugins/latex/LICENSE`。
- 本仓库其余文档与脚本未单独声明许可证，可按仓库惯例使用。
