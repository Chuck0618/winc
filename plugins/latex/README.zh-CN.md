# LaTeX

[English](README.md) · 简体中文

使用 `latexmk` 编译项目级 `.winc/latex.json` 中配置的 LaTeX 主入口，在 Winc 中阅读生成的 PDF，并支持监视重编与清理辅助文件。

## 所需程序

- Winc `0.3.978` 或更高版本。
- Bun `1.5` 或更高版本。插件设置 `bunPath` 默认为 `~/.bun/bin/bun`（Winc 会展开 `~/`），也可写其他绝对路径，例如 `/home/gmk/.bun/bin/bun`。
- `latexmk` 及包含所选引擎的 TeX 发行版。

Bun 辅助程序会启动 `latexmk`，并在需要阅读时启动 `winc`。请只安装和运行你信任的本插件源码。

## 项目配置

在 Winc 中打开项目目录后，首次执行任一 LaTeX 命令会创建 `.winc/latex.json`：

```json
{
  "version": 1,
  "root": "path/to/main.tex",
  "engine": "pdf",
  "pdf": "path/to/main.pdf",
  "args": [
    "-interaction=nonstopmode",
    "-file-line-error",
    "-synctex=1"
  ]
}
```

首次生成时，插件递归查找项目中的 `.tex` 文件，选择**修改时间最新**的文件作为 `root`。修改时间相同时优先当前打开的 `.tex`；仍并列时按相对路径字典序选择。`engine` 来自插件设置，`pdf` 默认由 `root` 换扩展名得到。

扫描跳过 `.git`、`.winc`、`node_modules`、`dist`、`build`、`out` 和符号链接。没有 `.tex` 或未打开项目目录时不会创建配置。

**已有 `.winc/latex.json` 绝不因运行插件而修改。** 插件不会格式化、修复、补齐或迁移它；配置无效时只报错。之后修改插件的默认引擎也不会覆盖项目配置。

字段：

| 字段 | 含义 |
| ---- | ---- |
| `root` | 必填，项目内的主 `.tex` 相对路径。 |
| `engine` | `pdf`、`xelatex` 或 `lualatex`。 |
| `pdf` | 项目内的 PDF 相对路径；省略时由 `root` 推导。 |
| `args` | build/watch 传给 latexmk 的参数字符串数组；省略时使用上图默认值。clean 不读取此字段。 |
| `version` | 当前固定为 `1`。 |

## 命令

| 命令 | 行为 |
| ---- | ---- |
| LaTeX：编译 PDF | 保存全部文档，在主文件目录编译；成功后用 Winc 打开存在且完整的配置 PDF。 |
| LaTeX：监视并重新编译 | 保存全部文档，以 `-pvc -view=none` 持续监视；已有有效 PDF 立即打开，否则等首次生成的 PDF 完整且写入稳定后打开。 |
| LaTeX：清理辅助文件 | 在主文件目录执行 `latexmk -c`，保留 PDF。 |

编译使用 `-file-line-error` 时，形如 `./main.tex:12: Undefined control sequence.` 的输出会成为编辑器诊断或终端链接。

## 安全与限制

- `bunPath` 支持绝对路径，因此插件需要通用 `process` 权限。辅助程序会直接启动 `latexmk` 和 `winc`；Winc 对 Bun 的审批不能限制其子进程。
- `latexmk` 会读取项目中的 `latexmkrc` 或 `.latexmkrc` Perl 配置。只编译你信任的项目。
- `root`、`pdf` 必须是项目内相对路径；插件拒绝绝对路径、`..` 越界，以及真实路径逃到项目外的主文件/PDF 符号链接。`.winc` 本身也不能是符号链接。
- 首版只支持 latexmk，不支持任意编译命令或 Tectonic。
- 默认在主文件所在目录编译。若 `args` 自定义 `-outdir` 等输出参数，请同时正确设置 `pdf`；clean 不推导自定义输出目录，需要手动清理该目录。
- 本修改版只支持本机项目；SSH 远端项目的自动 PDF 打开请使用官方 1.1.1 插件。
- `-c` 保留 PDF；`-C` 会删除 PDF 等最终产物，二者不要混淆。
