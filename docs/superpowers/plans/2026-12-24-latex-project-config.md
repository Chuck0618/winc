# LaTeX 项目级配置 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修改 `winc.latex`，首次运行自动生成以最新 `.tex` 为主入口的 `.winc/latex.json`，已有配置永不改写，并继续编译和打开 PDF。

**Architecture:** Winc 清单继续提供按钮、菜单、保存和诊断匹配；Bun 辅助程序负责项目扫描、原子生成/只读加载配置、调用 latexmk 以及打开 PDF。项目配置保存主入口、引擎、PDF 和参数，插件级 `bunPath` 只负责定位运行时。

**Tech Stack:** Bun 1.5.0、TypeScript、Bun Test、Winc v1 声明式插件、latexmk、Xvfb/xdotool（GUI 验证）。

**Spec:** `docs/superpowers/specs/2026-12-24-latex-project-config-design.md`

## Global Constraints

- 已有 `.winc/latex.json` 只读取和校验，绝不格式化、修复、更新或原子替换。
- 首次配置严格选择修改时间最新的 `.tex`；并列时优先当前文件，再按相对路径字典序。
- 首版仅支持 latexmk 和 `pdf`、`xelatex`、`lualatex`；不接受任意编译命令或 shell 字符串。
- 必须有 `${project:root}`；未打开项目、无 `.tex`、配置非法或主文件缺失时均报错且不写配置。
- 新脚本使用 Bun TypeScript；测试使用真实文件系统和临时 fake 程序，不用 mock 代替进程行为。
- 不在现有论文项目中自动生成配置；GUI 验证只用隔离项目。
- `gmk` 的 `bunPath` 设为 `/home/gmk/.bun/bin/bun`。

## Review Focus

- 已有配置含格式、字段顺序或错误内容时也应保持字节不变 → Task 1 的有效/无效配置只读测试。
- 最新文件并列、嵌套入口或符号链接可能导致选错文件 → Task 1 的并列、嵌套和符号链接测试。
- latexmk 失败或 PDF 尚未生成时不应打开错误/陈旧页面 → Task 2 的失败与监视首次生成测试。
- Bun 不在图形进程 PATH 时插件应仍能在 `gmk` 使用 → Task 3 的 `bunPath` 接线测试和 Task 4 的真实 GUI 验证。
- 项目外路径或非法引擎不能借配置逃逸 → Task 1 的路径与引擎拒绝测试。

---

### Task 1: 项目配置的生成与只读加载

**Files:**
- Create: `plugins/latex/scripts/config.ts`
- Create: `tests/latex-config.test.ts`
- Create: `tests/latex-helpers.ts`
- Create: `package.json`

**Interfaces:**
- Produces:
  - `type Engine = "pdf" | "xelatex" | "lualatex"`
  - `interface ProjectConfig { version: 1; root: string; engine: Engine; pdf: string; args: string[] }`
  - `interface EnsureInput { projectRoot: string; currentFile?: string; defaultEngine: Engine }`
  - `interface EnsuredConfig { config: ProjectConfig; configPath: string; created: boolean }`
  - `ensureProjectConfig(input: EnsureInput): Promise<EnsuredConfig>`
- 后续 Task 2 只依赖以上导出，不读取扫描内部状态。

- [ ] **Step 1: 写首次生成与最新文件选择的失败测试**

在 `tests/latex-config.test.ts` 中用临时目录和显式 `utimes` 固定 mtime，测试：
- `creates config for newest tex without modifying source files`：生成严格 JSON，最新文件写入 `root`，`pdf` 同目录换后缀，`version=1`，`args` 为三个默认参数。
- `prefers current tex when mtimes tie and otherwise uses lexical order`。
- `does not create config when project has no tex`。
- `supports nested root and skips symlink entries`。
- `rejects missing project root without creating .winc`。

- [ ] **Step 2: 运行测试并确认因实现缺失而失败**

Run: `/home/chuck/.bun/bin/bun test tests/latex-config.test.ts`
Expected: FAIL，原因是 `plugins/latex/scripts/config.ts` 尚不存在或导出缺失。

- [ ] **Step 3: 实现配置生成与扫描**

在 `config.ts` 实现 `ensureProjectConfig`：跳过 `.git`、`.winc`、`node_modules`、`dist`、`build`、`out` 和符号链接；按全局约束选择文件。使用 `mkdir(..., {recursive:true})` 和 `writeFile(..., {flag:"wx"})` 原子创建；`EEXIST` 时转入已有配置读取，不覆盖。

- [ ] **Step 4: 运行生成测试**

Run: `/home/chuck/.bun/bin/bun test tests/latex-config.test.ts`
Expected: 上述生成、并列、嵌套和符号链接测试 PASS。

- [ ] **Step 5: 写已有配置保护的失败测试**

新增测试：
- `reads existing config without changing a single byte`：已有 `engine` 必须覆盖不同的 `defaultEngine`，运行两次并比较读取前后 Buffer。
- `accepts missing optional fields in memory without backfilling the file`。
- `rejects malformed JSON without changing it`。
- `rejects absolute or parent-escaping root and pdf`。
- `rejects a configured root symlink whose real path escapes the project`。
- `rejects invalid engine and unknown fields without changing the file`。

- [ ] **Step 6: 确认新增测试按预期失败**

Run: `/home/chuck/.bun/bin/bun test tests/latex-config.test.ts`
Expected: 已有配置解析、默认值或校验相关测试 FAIL，而不是测试语法错误。

- [ ] **Step 7: 实现只读解析与校验**

严格解析 JSON；只允许 `version/root/engine/pdf/args`，`root` 必填，其余字段在内存中补默认值。路径必须是项目内相对路径，`root` 必须是已存在文件且扩展名为 `.tex`，其 `realpath` 也必须在项目内；任何失败均不写配置。`package.json` 设为私有包并提供 `"test": "bun test"`。

- [ ] **Step 8: 跑完整配置测试并提交**

Run: `/home/chuck/.bun/bin/bun test tests/latex-config.test.ts`
Expected: 全部 PASS。

```bash
git add package.json tests/latex-helpers.ts tests/latex-config.test.ts plugins/latex/scripts/config.ts
git commit -m "新增 LaTeX 项目配置生成与只读校验"
```

### Task 2: 编译、清理、监视与 PDF 打开

**Files:**
- Create: `plugins/latex/scripts/runner.ts`
- Create: `plugins/latex/scripts/latex.ts`
- Modify: `tests/latex-helpers.ts`
- Create: `tests/latex-runner.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `EnsureInput`、`EnsuredConfig`、`ensureProjectConfig`。
- Produces:
  - `type LatexAction = "build" | "watch" | "clean"`
  - `runAction(action: LatexAction, input: EnsureInput): Promise<number>`
  - `main(argv: string[]): Promise<number>`
  - CLI：`bun scripts/latex.ts <build|watch|clean> --project <绝对路径> [--current <文件>] --engine <pdf|xelatex|lualatex>`。

- [ ] **Step 1: 用 fake 程序写真实进程边界测试**

测试辅助器在临时 `bin/` 中创建可执行 fake `latexmk` 和 `winc`，记录 argv/cwd；fake latexmk 可按测试需要创建 PDF 或返回非零。测试名称与断言：
- `build uses root directory and opens configured pdf after success`。
- `build failure does not open pdf`。
- `clean uses -c and never opens pdf`。
- `watch opens an existing pdf immediately and a newly generated pdf only once`。
- `all actions leave an existing config byte-for-byte unchanged`。
- `invalid action or missing project returns nonzero without running latexmk`。

- [ ] **Step 2: 确认进程测试失败**

Run: `/home/chuck/.bun/bin/bun test tests/latex-runner.test.ts`
Expected: FAIL，原因是 runner/CLI 尚不存在。

- [ ] **Step 3: 实现 runner 与 CLI**

`runAction` 调用 `ensureProjectConfig`。编译工作目录取 `dirname(root)`，输入固定为 `./<basename>`；build 使用 `-<engine> <args>`，成功后启动 `winc <项目内PDF绝对路径>`。watch 增加 `-pvc -view=none`，已有 PDF 立即打开，否则通过 `fs.watch` 在首次生成有效 PDF 后打开一次；clean 使用 `-c` 且不打开。所有子进程继承输出，返回 latexmk 的真实退出码。

`main` 只解析上述固定参数，错误写 stderr 并返回非零；`latex.ts` 在 `import.meta.main` 时设置 `process.exitCode`。

- [ ] **Step 4: 跑进程与配置全套测试**

Run: `/home/chuck/.bun/bin/bun test tests/latex-config.test.ts tests/latex-runner.test.ts`
Expected: 全部 PASS，无残留 fake 进程。

- [ ] **Step 5: 提交**

```bash
git add plugins/latex/scripts/latex.ts plugins/latex/scripts/runner.ts tests/latex-helpers.ts tests/latex-runner.test.ts
git commit -m "实现 LaTeX 项目配置驱动的编译监视与 PDF 打开"
```

### Task 3: Winc 清单接线与中英文文档

**Files:**
- Modify: `plugins/latex/plugin.json`
- Modify: `plugins/latex/locales/en-US.json`
- Modify: `plugins/latex/locales/zh-CN.json`
- Modify: `plugins/latex/README.md`
- Modify: `plugins/latex/README.zh-CN.md`
- Modify: `plugins/latex/CHANGELOG.md`
- Modify: `LATEX-PLUGIN.md`
- Create: `tests/latex-manifest.test.ts`

**Interfaces:**
- 三个现有命令 ID 保持 `build-pdf`、`watch`、`clean`，按钮和菜单无需改目标。
- 新增插件设置 `bunPath: file`，默认 `~/.bun/bin/bun`；现有 `engine` 保持默认 `pdf`。
- 插件版本升为 `1.2.0`。

- [ ] **Step 1: 写清单接线失败测试**

断言三个命令均以 `${setting:bunPath}` 为程序，并传递对应 action，以及分别独立的 `--project`、`${project:root}`、`--current`、`${file:path}`、`--engine`、`${setting:engine}` 参数；build/clean 在后台，watch 在终端；保留 `save: all`（clean 除外）和 `problemPattern: build`。断言版本为 `1.2.0`、声明通用 `process` 权限，并同时检查 Bun 路径设置和 latexmk 依赖。

- [ ] **Step 2: 确认清单测试失败**

Run: `/home/chuck/.bun/bin/bun test tests/latex-manifest.test.ts`
Expected: 因旧命令仍直接调用 latexmk 而 FAIL。

- [ ] **Step 3: 修改清单和语言文件**

将命令接到 Task 2 CLI；`bunPath` 通过 `${setting:bunPath}` 同时用于程序和 `requires.program`，其 fallback 为 `bun`。移除旧的静态 `output.open`，由 runner 打开配置指定的 PDF。补充 `bunPath` 中英文设置文案。

- [ ] **Step 4: 更新文档**

中英文 README 写明首次生成、最新文件与并列规则、已有配置只读、字段格式、Bun/latexmk/winc 子进程和信任要求；CHANGELOG 增加 `1.2.0`。`LATEX-PLUGIN.md` 改为描述项目配置架构，并保留 `-c`/`-C` 区别。

- [ ] **Step 5: 验证清单与全套测试**

Run: `/home/chuck/.bun/bin/bun test`
Expected: 全部 PASS。

把 `plugins/latex` 复制到 `gmk:/tmp/opencode/latex-plugin-check` 后运行：
`ssh gmk 'winc plugin check /tmp/opencode/latex-plugin-check'`
Expected: `0 errors, 0 warnings`。

- [ ] **Step 6: 提交**

```bash
git add plugins/latex LATEX-PLUGIN.md tests/latex-manifest.test.ts
git commit -m "为 LaTeX 插件接入项目配置并补充中英文说明"
```

### Task 4: gmk 隔离 GUI 验证与部署

**Files:**
- Modify: `README.md`
- Create: `screenshots/gmk-latex-project-config.png`
- Create: `screenshots/gmk-latex-project-pdf.png`

**Interfaces:**
- 使用 Task 3 的完整插件目录，不修改现有论文项目。
- `gmk` 开发插件路径：`/home/gmk/.config/winc/dev/winc.latex`。

- [ ] **Step 1: 部署开发插件并设置运行时**

备份 `gmk:~/.config/winc/config.json` 后：
- 将插件同步到 `/home/gmk/.config/winc/dev/winc.latex`。
- 在 `plugins.dev` 中追加该路径，保留 OpenCode 等其他开发插件。
- 设置 `plugins.active["winc.latex"]=true`。
- 设置 `plugins.settings["winc.latex"].bunPath="/home/gmk/.bun/bin/bun"`，保留已有 `engine` 等设置。
- 再次运行 `winc plugin check`，要求 0 错误、0 警告。

- [ ] **Step 2: 建立隔离 LaTeX 项目**

在 `/tmp/opencode/latex-e2e` 创建两个可独立编译的最小 `.tex` 文档，以 `utimes` 保证 `latest.tex` 最新。用 Xvfb 启动独立 Winc，打开该项目目录及 `main.tex`，在设置中确认开发版 LaTeX 为 On，并完成新增进程权限确认。

- [ ] **Step 3: 首次运行并验证自动配置**

通过 Winc 命令面板运行 `LaTeX: Build PDF`。验证：
- 生成 `/tmp/opencode/latex-e2e/.winc/latex.json`。
- `root` 为 `latest.tex`，`pdf` 为 `latest.pdf`。
- 真实 latexmk 返回 0，PDF 存在且可由 `pdfinfo` 读取。
- Winc 自动打开 `latest.pdf`。
- 保存 PDF 截图为 `screenshots/gmk-latex-project-pdf.png`。

- [ ] **Step 4: 验证已有配置不改写**

记录配置 SHA-256，再运行一次 Build PDF；断言 SHA-256 不变。打开 `.winc/latex.json`，保存清晰显示配置内容的 `screenshots/gmk-latex-project-config.png`。

- [ ] **Step 5: 更新索引并完成最终验证**

在 `README.md` 增加项目配置文档和两张截图链接。运行：
- `/home/chuck/.bun/bin/bun test`
- `git diff --check`
- `git status --short --branch`
- `ssh gmk 'winc plugin check /home/gmk/.config/winc/dev/winc.latex'`

清理本次启动的 Xvfb、Winc 和子进程时只使用已核对的具体 PID，不使用模式杀进程。

- [ ] **Step 6: 提交并推送**

```bash
git add README.md screenshots/gmk-latex-project-config.png screenshots/gmk-latex-project-pdf.png
git commit -m "记录 LaTeX 项目配置在 gmk 的端到端验证"
git push origin main
```
