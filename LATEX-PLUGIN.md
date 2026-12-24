# Winc 官方 LaTeX 插件：实现原理

本仓库的 [`plugins/latex/`](plugins/latex/) 是 `gmk` 实际使用的 **Winc LaTeX 插件 1.1.1**（插件 ID：`winc.latex`）的完整插件目录。官方源码仓库为 [DEEIX-AI/winc-plugins](https://github.com/DEEIX-AI/winc-plugins)，插件位于其中的 `plugins/latex/`。

## 一句话原理

**插件只负责声明“何时显示命令、怎样启动 latexmk、成功后打开哪个文件”；`latexmk` 负责编译，Winc 负责进程管理、错误解析和 PDF 阅读。**

它是纯声明式插件，没有自己的后台服务，也没有 TypeScript、Rust 或其他可执行程序。核心文件是 [`plugins/latex/plugin.json`](plugins/latex/plugin.json)。

## 目录各文件的作用

| 文件 | 作用 |
|------|------|
| `plugin.json` | 插件元数据、进程权限、编译命令、按钮、菜单和报错正则 |
| `locales/en-US.json`、`locales/zh-CN.json` | 命令、按钮和设置项的中英文文案 |
| `icons/build.svg` | “编译 PDF”工具栏图标 |
| `README.md`、`README.zh-CN.md` | 安装、使用和限制说明 |
| `CHANGELOG.md` | 版本历史 |
| `LICENSE` | 插件许可证 |

## 启动与显示条件

1. Winc 读取插件清单；用户启用插件并确认权限后，清单中的贡献项生效。
2. `permissions` 只允许插件启动一个程序：`latexmk`。
3. 命令、按钮和菜单都有 `when: { "extensions": ["tex"] }`，所以它们只在 `.tex` 文件上下文中出现。
4. “编译 PDF”出现在插件工具栏、文件/标签/编辑区菜单和命令面板中。

这里的权限不是任意 shell 权限。清单为编译命令设置了 `shell: false`，Winc 直接启动 `latexmk` 并逐项传递参数，不经过 shell 拼接。

## 编译 PDF 的执行流程

`build-pdf` 命令声明的关键字段如下：

```json
{
  "command": "latexmk",
  "args": [
    "-${setting:engine}",
    "-interaction=nonstopmode",
    "-file-line-error",
    "-synctex=1",
    "./${file:name}"
  ],
  "cwd": "${file:dir}",
  "in": "background",
  "save": "all",
  "output": {
    "to": "open",
    "path": "${file:dir}/${file:stem}.pdf"
  },
  "problemPattern": "build"
}
```

执行顺序：

1. **保存文件**：`save: "all"` 先保存全部打开的文档，避免编译旧内容。
2. **替换变量**：`engine` 默认为 `pdf`，所以引擎参数为 `-pdf`；也可在插件设置中改为 `-xelatex` 或 `-lualatex`。
3. **确定目录和输入文件**：在当前 `.tex` 文件所在目录运行，输入为 `./当前文件名`。本插件编译的是当前文件；多文件项目应从主文件执行。
4. **后台编译**：Winc 启动 `latexmk`。`latexmk` 根据依赖关系自动重复调用 TeX 引擎，并按需运行 BibTeX/Biber，直到引用和交叉引用稳定。
5. **解析错误**：`-file-line-error` 让 TeX 输出 `文件:行: 内容`；清单中的 `problemPatterns.build` 用正则把文件、行号和消息提取为 Winc 诊断。
6. **生成同步数据**：`-synctex=1` 生成 `.synctex.gz`，供支持 SyncTeX 的预览功能使用。
7. **打开 PDF**：只有命令成功后，Winc 才根据 `output` 打开同目录、同主文件名的 `.pdf`。例如 `main.tex` 对应 `main.pdf`。

在本例中，对 `main.tex` 使用默认引擎时，实际命令等价于：

```bash
cd /home/gmk/latex/minimal
latexmk -pdf -interaction=nonstopmode -file-line-error -synctex=1 ./main.tex
```

## 监视与清理

- **监视并重新编译**：在 Winc 终端中执行 `latexmk -pvc -view=none ...`。`latexmk` 监视依赖文件并自动重编；Winc 会重新载入已打开的 PDF。
- **清理辅助文件**：执行 `latexmk -c ...`，删除辅助文件但保留 PDF。
- `-c` 与 `-C` 不同：`-C` 会进一步删除 PDF 等最终产物，因此它不是“编译”命令。

## 插件不负责什么

- **不负责 TeX 排版**：实际排版由 pdfLaTeX、XeLaTeX 或 LuaLaTeX 完成。
- **不负责 PDF 渲染**：PDF 页面由 Winc 内置预览器显示，插件只在成功后发出打开文件的请求。
- **不实现 SyncTeX 跳转**：插件只生成同步数据；预览和跳转由 Winc 内置功能或本仓库的外部阅读器桥完成。
- **不自动寻找主文件**：它不识别 `% !TEX root`，多文件项目需从主文件运行。
- **不替代 latexmk 的安全审查**：`latexmk` 可能读取并执行项目中的 `latexmkrc`/`.latexmkrc` Perl 配置，所以只应编译信任的文档。

## 与本仓库其他 LaTeX 路径的关系

| 路径 | 触发方式 | 输出位置 | 阅读方式 |
|------|----------|----------|----------|
| 官方 LaTeX 插件 | “编译 PDF”按钮或命令 | 当前源文件目录 | 成功后由 Winc 打开项目 PDF |
| Winc 内置 LaTeX 预览 | 打开预览或保存 | Winc 缓存目录 | 内置分栏预览 |
| 本仓库 `run.json` 模板 | 运行配置 | 项目目录 | 可用于 Atril/Evince 与外部 SyncTeX 桥 |

三条路径可以共存，但它们的触发方式和输出目录不要混淆。
