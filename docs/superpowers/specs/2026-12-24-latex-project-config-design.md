# LaTeX 插件项目级配置设计

## 目标

把 `plugins/latex` 改为按项目读取 `.winc/latex.json`：首次运行时生成默认配置，以项目中最新修改的 `.tex` 为主入口；已有配置绝不因插件运行而被修改。继续在编译成功后用 Winc 阅读 PDF。

## 非目标与约束

- 不自动修改、修复、格式化或迁移已有配置。
- 不根据 `\documentclass` 猜测主文件；严格按修改时间选择最新 `.tex`。
- 首版仍由 `latexmk` 编译；可调的是引擎和额外参数，不增加 Tectonic 或任意命令执行。
- 必须打开项目目录，以 `${project:root}` 定位配置；未打开项目时给出明确错误。
- 使用本机与 `gmk` 已有的 Bun 1.5.0 编写辅助程序。声明式清单本身无法扫描文件、生成 JSON 或计算 PDF 路径。
- 新增插件级 `bunPath` 设置，默认 `bun`；`gmk` 的图形进程 PATH 不含 Bun，因此部署时设为 `/home/gmk/.bun/bin/bun`。
- 只在隔离测试项目和临时目录中验证，不给现有论文项目自动写配置。

## 方案选择

- **不采用纯插件级默认设置**：主文件属于项目，全局默认值会污染其他论文项目。
- **采用项目配置 + Bun 辅助程序**：插件清单负责按钮、命令、权限和错误匹配；辅助程序负责配置、编译和打开 PDF。
- 不采用 `latexmkrc` 作为主入口配置：它是可执行 Perl，且与插件显式参数容易互相覆盖。

## 配置格式

首次运行以两空格缩进、末尾换行的严格 JSON 原子创建 `.winc/latex.json`：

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

- `root`：相对项目根目录的主 `.tex` 路径，必须存在且位于项目内。
- `engine`：`pdf`、`xelatex` 或 `lualatex`；首次生成时读取插件现有 `engine` 设置。
- `pdf`：相对项目根目录的 PDF 路径；默认由 `root` 去掉末尾 `.tex` 后加 `.pdf` 得到。
- `args`：传给 `latexmk` 的额外参数数组；默认保留非交互、文件行号错误和 SyncTeX。
- 已有配置缺少可选字段时只在内存中使用默认值，不回写文件。未知字段、错误类型、非法引擎或越界路径会报错。

## 首次生成算法

1. 从 `${project:root}` 获取项目根，从 `${file:path}` 获取当前文件，从 `${setting:engine}` 获取默认引擎。
2. 递归扫描项目中的 `.tex` 文件；跳过符号链接及 `.git`、`.winc`、`node_modules`、`dist`、`build`、`out` 等生成目录。
3. 选择 `mtimeMs` 最大的文件；修改时间相同时优先当前打开的 `.tex`，仍并列则按项目相对路径字典序取第一项，保证结果可重复。
4. 没有 `.tex` 时不创建 `.winc/latex.json`，直接报错。
5. 根据所选 `root` 推导 `pdf`，用 `writeFile(..., { flag: "wx" })` 原子创建；若竞态中配置已存在，则改为读取已有内容，不覆盖。
6. 输出所选主文件及配置路径，便于用户核对。

## 已有配置

- 每次运行只读取并校验，字节级保持不变。
- 配置损坏、主文件不存在或字段非法时停止，不自动修复。
- 后续修改插件的 `engine` 设置不会改动已有项目配置；项目配置优先。

## 编译与阅读

辅助程序支持 `build`、`watch`、`clean` 三个动作，并都从同一配置读取主入口：

- `build`：在主文件所在目录运行 `latexmk -<engine> <args> ./<主文件名>`，成功后直接启动 `winc <PDF绝对路径>`，复用 Winc 内置预览。编译失败时不打开 PDF。
- `watch`：增加 `-pvc -view=none`，在 Winc 终端中持续运行；已有 PDF 可立即打开，不存在时通过文件系统事件在首次生成后打开一次。
- `clean`：运行 `latexmk -c -<engine> ./<主文件名>`，保留 PDF，不执行打开操作。
- 默认把主文件所在目录作为编译工作目录，使命中嵌套入口时也能生成到配置指定的同目录 PDF。若自定义 `-outdir` 等参数，用户需同步调整 `pdf`。

Winc 清单继续用现有 `problemPatterns.build` 将 `文件:行: 内容` 映射为诊断。`build` 在后台运行，`watch` 在终端运行，`clean` 在后台运行。

## 权限与安全

- 插件声明需要 Bun 和 latexmk；Bun 辅助程序会直接启动 latexmk，并在构建成功或首次生成 PDF 时启动 `winc`。
- `bunPath` 允许写绝对路径，因此 Winc 清单需要声明通用 `process` 权限。权限页和文档需明确列出 Bun、latexmk 与 `winc`；Winc 的直接进程审批不能限制辅助程序的子进程，因此只应安装和运行信任的本插件源码。
- `latexmkrc` 仍是可执行 Perl 配置，只编译信任的项目。
- 不接受配置中的任意编译程序、shell 字符串或项目外路径。

## 源码与文档改动

- 新增 `plugins/latex/scripts/latex.ts` 及必要的辅助模块。
- 更新 `plugin.json` 的三个命令、依赖与权限，保留现有按钮、菜单和 `engine` 设置。
- 插件版本升为 `1.2.0`，更新中英文 README 与 CHANGELOG。
- 更新 `LATEX-PLUGIN.md`，说明项目配置和辅助程序边界。
- 以本地修改版插件部署到 `gmk`，新增权限需要重新确认。

## 验证

使用 Bun 测试与 Winc 原生检查：

1. 无配置时选择最新 `.tex` 并生成完整 JSON；同时间并列规则正确。
2. 无 `.tex` 时不创建配置。
3. 已有配置在 build/watch/clean 后字节不变；非法配置同样不变。
4. 编译参数、嵌套主文件工作目录和 PDF 打开路径正确。
5. 编译失败不打开 PDF；监视模式首次生成 PDF 后能打开。
6. 不跟随符号链接，不接受项目外路径或非法引擎。
7. `winc plugin check plugins/latex` 为 0 错误、0 警告。
8. 在 `gmk` 的隔离 Winc/Xvfb 项目中实测首次生成、再次运行不改配置、真实编译及 PDF 阅读，并保存 PNG 截图。
