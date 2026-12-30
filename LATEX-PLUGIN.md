# Winc LaTeX 插件：实现原理与项目配置

本仓库的 [`plugins/latex/`](plugins/latex/) 是基于官方 `winc.latex` 1.1.1 修改的项目配置版插件，当前版本为 **1.8.1**，插件标识为 **`chuck.winc-latex`**，以避免与官方 `winc.latex` 冲突。官方基础源码来自 [DEEIX-AI/winc-plugins](https://github.com/DEEIX-AI/winc-plugins) 的 `plugins/latex/`。

## 一句话原理

**Winc 清单负责界面与权限，Bun 辅助程序负责项目配置和进程调度，latexmk 负责编译，Winc 或 Evince 按项目配置负责 PDF 阅读。**

插件入口仍是声明式 `plugin.json`，但“扫描最新文件、生成 JSON、读取配置、计算 PDF 路径”不是声明式清单能完成的工作，因此由 [`scripts/latex.ts`](plugins/latex/scripts/latex.ts) 和它的辅助模块实现。

## 源码结构

| 文件 | 职责 |
|------|------|
| `plugin.json` | 命令、按钮、菜单、设置、依赖、权限和诊断正则 |
| `scripts/config.ts` | 扫描项目、首次排他生成配置、已有配置只读解析与校验（支持 JSONC 注释） |
| `scripts/runner.ts` | build/watch/clean、inline/Evince 阅读路由、正向搜索、CLI 参数解析 |
| `scripts/jsonc.ts` | 安全剥离 `//` 与 `/* */` 注释，尊重字符串转义 |
| `scripts/bridge.ts` | Evince 桥的按需启动、单实例复用、切换与身份核验停用 |
| `scripts/evince_bridge.py` | Evince/Atril SyncSource 监听、`winc --goto` 跳转，以及 Evince `SyncView` 正向搜索（纯 shell + `dbus-monitor` / `gdbus`） |
| `scripts/latex.ts` | Bun 可执行入口，把退出码交给 Winc |
| `locales/*.json` | 插件、命令、设置和依赖的中英文文案 |
| `icons/build.svg` | “编译 PDF”工具栏图标 |
| `README*.md`、`CHANGELOG.md`、`LICENSE` | 使用说明、版本历史与许可证 |

## 项目配置

插件要求在 Winc 中打开项目目录。首次执行 build、watch 或 clean 时，会在项目根生成 `.winc/latex.json`。该文件支持 `//` 和 `/* */` 注释；插件读取时由 `jsonc.ts` 剥离注释，且**不会**改写已有文件。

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

- `root`：项目内的主 `.tex` 相对路径，必须存在。
- `engine`：`pdf`、`xelatex` 或 `lualatex`。
- `pdf`：项目内的 PDF 相对路径；省略时由 `root` 换扩展名得到。
- `viewer`：`inline` 或 `evince`；省略时只在内存中使用插件 `pdfViewer` 默认值。
- `args`：latexmk 参数字符串数组。
- `version`：当前固定为 `1`。

已有配置缺少可选字段时只在内存中补默认值，显式 `null` 仍按错误类型拒绝，不回写。未知字段、错误类型、非法引擎、绝对路径、`..` 越界及真实路径逃到项目外的主文件/PDF 符号链接都会被拒绝；`.winc` 本身也不能是符号链接。

## 首次生成怎样选主文件

1. 从 Winc 的 `${project:root}` 取得项目根，从 `${file:path}` 取得当前文件，从 `${setting:engine}` 和 `${setting:pdfViewer}` 取得默认引擎与阅读器。
2. 递归查找 `.tex`，跳过 `.git`、`.winc`、`node_modules`、`dist`、`build`、`out` 和符号链接。
3. 严格按 `mtimeMs` 选择最新文件；并列时优先当前 `.tex`，再按项目相对路径字典序。
4. 根据 `root` 推导 `pdf`。
5. 使用 `writeFile(..., { flag: "wx" })` 排他创建；如果并发运行中配置已被创建，就读取已有文件而不覆盖。`wx` 保证不覆盖，但不保证完整内容的原子发布；极端并发读者可能看到写入中的文件并报错，后续可用临时文件加硬链接改善。

没有 `.tex` 或项目目录不存在时直接报错，不创建 `.winc` 或配置文件。插件不按 `\documentclass` 猜测主文件，因为用户明确指定的是“最新修改的 `.tex`”。

## 已有配置为什么不会被改

配置路径命中已有文件后，代码只执行读取、JSON 解析和校验。生成路径使用排他的 `wx` 写入，因此重复运行、并发运行、配置损坏或字段缺失都不会触发覆盖、格式化、修复或迁移。

后续修改插件设置中的 `engine` 或 `pdfViewer`，只影响尚未创建配置的项目，以及已有配置**明确缺少对应字段**时的内存默认值；已有字段始终优先，且任何已有文件都不会被回写。

## 编译与 PDF 打开

Winc 的三个编译命令 ID 保持 `build-pdf`、`watch`、`clean`，所以原按钮和菜单不变。它们都直接启动 `bunPath` 指定的 Bun，并把 action、项目根、当前文件、默认引擎和默认阅读器传给辅助程序。另有 `evince-start`、`evince-stop` 两个不带项目或 TeX 条件的命令，只管理桥且不创建配置。

辅助程序从配置计算主文件目录和 PDF 绝对路径：

- **build**：在主文件目录运行 `latexmk -<engine> <args> ./<主文件名>`。退出码为 0 且 PDF 存在并具有 `%PDF-` 头与 `%%EOF` 尾时才阅读；inline 运行 `winc <PDF绝对路径>`，Evince 模式先确保后台桥再启动 `evince <PDF绝对路径>`。失败或 PDF 缺失/不完整时两种阅读器都不打开。
- **watch**：增加 `-pvc -view=none`，使用同一 viewer 路由。已有有效 PDF 立即打开；不存在时用 `fs.watch` 等待首次生成，并要求头部/尾部完整且大小与 mtime 在 75ms 稳定窗口中不变，再打开一次。分段写入或失败后留下的残缺 PDF 不会触发打开。
- **clean**：运行 `latexmk -c -<engine> ./<主文件名>`，保留 PDF，不执行打开操作，也不读取自定义 `args` 或推导自定义输出目录。

把主文件目录作为工作目录，使嵌套入口默认在同目录生成 PDF。若 `args` 使用 `-outdir` 等自定义输出位置，必须同时正确设置 `pdf`。

`-file-line-error` 产生 `文件:行: 内容`，清单中的 `problemPatterns.build` 用正则把文件、行号和消息映射成 Winc 诊断。`-synctex=1` 只负责生成同步数据；PDF 渲染由 Winc 或 Evince 负责，反向 SyncTeX 跳转由插件随附的 Evince/Atril 桥负责。

## 权限与安全

- `bunPath` 默认为 `~/.bun/bin/bun`，Winc 会展开开头的 `~/`；如果 Bun 在其他位置（如 `/usr/bin/bun`、`/opt/bun/bin/bun`），可在插件设置中指定绝对路径。
- 因为运行时设置可以是绝对路径，清单声明通用 `process` 权限。
- Bun 辅助程序会直接启动 latexmk，并按 viewer 启动 `winc` 或 Evince；Evince 模式还会启动 Python 桥。Winc 对 Bun 的审批不能限制这些子进程，所以只应安装和运行信任的本插件源码。
- 配置不能指定任意编译程序或 shell 字符串；编译程序固定为 latexmk。
- `latexmkrc` 是可执行 Perl 配置，只编译信任的项目。`args` 是有意提供的高级 latexmk 参数，不另做允许列表，它与 latexmkrc 一样属于受信任项目的一部分。
- Evince 桥支持 Linux + Python 3（标准库）+ `gdbus` / `dbus-monitor`（无需 `python3-gi`）。SSH 远程项目的 PDF 打开行为未经本插件专门验证，遇到问题时请先使用本地项目排查。

## 与 Evince 反向追踪配合

可以配合。默认 `args` 中的 `-synctex=1` 会在项目 PDF 旁生成 `.synctex.gz`。当 `viewer` 为 `evince` 时，插件在打开 PDF 前自动启动随插件发布的 `evince_bridge.py`，无需桌面自启。Evince Ctrl+点击广播 `org.gnome.evince.Window.SyncSource`，桥解析信号块后立即执行 `winc --highlight 文件:行:列`（在支持 `--highlight` 的自定义 Winc 上选中并高亮整行），不支持时自动回退 `winc --goto 文件:行[:列]`。

当 `viewer` 为 `evince` 时，插件在打开 PDF 前自动启动反向跳转桥，无需手动开启；显式启停命令仅在需要手动干预时使用。

正向搜索通过 `evince_bridge.py --forward <pdf> <tex> <line> <column>` 调用 Evince 的 `SyncView` D-Bus 方法（使用 `gdbus`），自动尝试 `org.gnome.Evince.Daemon`（Evince 49+）和旧版 `org.gnome.evince.Daemon`，从而从源码光标位置跳转到 PDF 对应处。

Evince 与后台桥都以 `detached: true` 的独立进程组运行，终端停止 Watch 不会顺带终止它们。后台桥通过 `$XDG_RUNTIME_DIR/winc-latex-evince-bridge.lock` 的文件锁保持单实例，元数据记录 PID、脚本 realpath 和进程启动时间。另一个 manager 锁串行化 start/stop，元数据只在内容未被其他进程替换时才清理，避免并发启动丢失有效服务。「停用 Evince 反向跳转」只在身份核验通过时向该 PID 发 SIGTERM；「启用」命令可恢复服务。inline 模式不会启动桥，start/stop 也不会创建或修改 `.winc/latex.json`。GI/Gio 缺失、Winc 缺失及其他早期启动错误会写入 `$XDG_STATE_HOME/winc/evince-backsearch.log`（默认 `~/.local/state/winc/evince-backsearch.log`），helper 的错误同时给出日志位置。

2026-12-25 在 `gmk` 以 **Evince 48.6 + Winc 0.3.978 + 插件 1.7.1** 验证：Evince 模式由插件自动启动唯一后台桥，真实 Ctrl+点击跳到 `main.tex:8`；重复 Build 不增加桥，已有配置 SHA-256 不变。启停使用同一真实 CLI 入口验证；命令在清单中的注册由 Bun 测试和 Winc 原生检查覆盖，未把无窗口管理器环境中的命令面板自动化点击列为独立验证范围。截图见 [`screenshots/gmk-evince-reverse-search.png`](screenshots/gmk-evince-reverse-search.png) 与 [`screenshots/gmk-evince-viewer-config.png`](screenshots/gmk-evince-viewer-config.png)。

2026-12-30 在 `gmk` 以 **插件 1.8.0 + 支持 `--highlight` 的自定义 Winc 0.4.0** 验证：在隔离的虚拟 KWin 会话中启动 `evince_bridge.py` 并通过会话总线发送真实 `org.gnome.evince.Window.SyncSource` D-Bus 信号，第 11 行与第 27 行信号各自立即触发 `winc --highlight`，高亮带经像素差分与 OCR 核验精确落在对应整行；对不支持 `--highlight` 的官方 Winc 0.4.0 运行实例，`winc --highlight` 通过单实例协议自动回退为普通跳转。同时修复了 `dbus-monitor` 输出解析忽略空行分隔符导致每次跳转延迟到下一次信号才执行的问题。随后在 gmk **真实桌面会话**中完成 8/8 组端到端测试（真实主 Winc + 真实 Evince + 真实安装插件）：直接 CLI 转发 `--highlight`、插件 `build` 编译并拉起 Evince 与桥、`SyncView` 正向搜索蓝框高亮、真实线格式 `SyncSource (s,(ii),u)` 反向信号即时高亮（日志延迟 `0.008s`）、快速连点后点胜出、桥单实例复用与停止、无副作用不变量全部通过。

插件清单要求 Winc `>=0.3.978`；低于此版本的 Winc 无法加载 1.8.1 插件清单。`evince_bridge.py` 反向桥优先调用 `winc --highlight`（失败回退 `winc --goto`），可独立于 Winc GUI 通过 CLI 验证。

## 与其他 LaTeX 路径的关系

| 路径 | 主入口来源 | 输出位置 | 阅读方式 |
|------|------------|----------|----------|
| 本项目配置版插件 | `.winc/latex.json` | 配置的项目内 PDF 路径 | 按 `viewer` 调用 Winc inline 或 Evince |
| Winc 内置 LaTeX 预览 | `% !TEX root` 等内置判定 | Winc 缓存目录 | 内置分栏预览 |
| 本仓库 `run.json` 模板 | 运行配置中的固定命令 | 项目目录 | 可用于 Atril/Evince 与插件反向跳转桥 |

三条路径可以共存，但配置来源、输出目录和安全模型不要混淆。

## 清理参数区别

- `latexmk -c`：清理辅助文件，保留 PDF。
- `latexmk -C`：进一步删除 PDF 等最终产物，不是编译命令。
