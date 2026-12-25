# LaTeX inline/Evince 阅读与插件管理反向桥 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让每个 LaTeX 项目选择 inline 或 Evince 阅读，并由插件按需启动、单实例管理及显式停用 Evince 反向跳转桥，不再依赖桌面自启。

**Architecture:** 项目配置新增 `viewer`，插件设置 `pdfViewer` 只提供默认值。Bun runner 按 viewer 路由到 Winc 或 Evince；Evince 路由通过 Bun bridge 管理器启动随插件发布的 Python/Gio 监听桥，桥以运行时文件锁保持单实例并记录可核验的进程身份。

**Tech Stack:** Bun 1.5.0、TypeScript、Bun Test、Python 3/Gio/GLib、Winc v1 插件、latexmk、Evince、Xvfb/xdotool。

**Spec:** `docs/superpowers/specs/2026-12-25-latex-evince-integration-design.md`

## Global Constraints

- 已有 `.winc/latex.json` 字节不变；缺少 `viewer` 时只在内存中使用插件默认值，显式 `null` 或非法值必须拒绝。
- `inline` 保持现有 Winc 阅读，不检查 Evince、不启动后台桥。
- `evince` 只在 PDF 完整后启动单实例桥并打开 Evince；编译失败不启动阅读器或桥。
- start/stop 不创建或修改项目配置；stop 只能结束身份核验通过的插件桥 PID，禁止模式杀进程。
- 首版桥只支持 Linux + Python GI；本机旧 Winc 的自启桥暂不移除。
- 新 TypeScript 代码使用 Bun；测试用真实文件系统、私有 D-Bus 和真实/临时子进程，不用 mock 冒充进程结果。
- `gmk` 真实验收使用隔离 Xvfb、私有 D-Bus 和隔离项目，不动现有论文项目。

## Review Focus

- inline 用户不应因未安装 Evince 而失败 → Task 1 的 inline 无 Evince/无桥测试。
- 已有配置缺少 viewer 或显式 null 时的兼容与拒绝 → Task 1 的缺省、覆盖和字节不变测试。
- 重复 Build/start 不得产生多个监听器 → Task 2 的真实文件锁与重复启动测试。
- 陈旧 PID、PID 复用或错误脚本路径不得误杀 → Task 2 的身份核验测试。
- Evince 首次运行不会随 helper 退出而被等待或关闭 → Task 1 的 detached 阅读器测试和 Task 4 的真实点击。
- `gmk` 旧自启与新桥重复会造成重复跳转 → Task 4 先核验并停用旧实例，再验证插件桥。

---

### Task 1: viewer 配置与 inline/Evince 阅读路由

**Files:**
- Modify: `plugins/latex/scripts/config.ts`
- Modify: `plugins/latex/scripts/runner.ts`
- Modify: `tests/latex-config.test.ts`
- Modify: `tests/latex-runner.test.ts`
- Modify: `tests/latex-helpers.ts`

**Interfaces:**
- Produces:
  - `type Viewer = "inline" | "evince"`
  - `ProjectConfig` 增加 `viewer: Viewer`。
  - `EnsureInput` 增加可选 `defaultViewer?: Viewer`，省略时为 `inline`。
  - 现有 `ensureProjectConfig`、`runAction` 签名保持兼容。
- 后续 CLI 通过 `EnsureInput.defaultViewer` 传入插件设置，已有配置 `viewer` 优先。

- [ ] **Step 1: 写 viewer 配置失败测试**

新增或更新测试：
- `generated config defaults viewer to inline`。
- `generated viewer follows defaultViewer without changing the selection algorithm`。
- `existing viewer overrides defaultViewer without changing bytes`。
- `missing viewer uses the default in memory without backfilling`。
- `rejects null or unknown viewer without changing bytes`。
- 原有最新文件、并列、路径和已有配置测试继续通过。

- [ ] **Step 2: 运行配置测试并确认失败**

Run: `/home/chuck/.bun/bin/bun test tests/latex-config.test.ts`
Expected: 因 `viewer` 尚未生成/解析而 FAIL。

- [ ] **Step 3: 实现 viewer 生成与只读解析**

生成配置写入 `viewer`；已有字段优先，缺失只在内存补默认；允许字段增加 `viewer`，严格校验两个枚举值。其他配置行为不变。

- [ ] **Step 4: 写阅读路由失败测试**

用 fake `winc`/`evince` 验证：
- `inline opens winc without evince or bridge`。
- `evince opens the configured pdf through evince`。
- `evince reader is not awaited for its whole viewer lifetime`。
- `build failure starts neither reader`。
- 所有现有 build/watch/clean 和 PDF 完整性测试继续通过。

- [ ] **Step 5: 确认路由测试失败并实现最小分发**

Run: `/home/chuck/.bun/bin/bun test tests/latex-runner.test.ts`
Expected: Evince 路由 FAIL。

在 runner 中把“打开 PDF”改为按 `config.viewer` 分发；inline 保留当前 awaited `winc` CLI。Evince 使用 `Bun.spawn`、忽略 stdio 并 `unref`，只确认启动调用已建立，不等待阅读器退出。此任务可用空桥函数占位，但真正桥管理由 Task 2 的失败测试驱动。

- [ ] **Step 6: 跑全套测试并提交**

Run: `/home/chuck/.bun/bin/bun test`
Expected: 全部 PASS。

```bash
git add plugins/latex/scripts/config.ts plugins/latex/scripts/runner.ts tests/latex-config.test.ts tests/latex-runner.test.ts tests/latex-helpers.ts
git commit -m "新增 LaTeX 项目 inline 与 Evince 阅读路由"
```

### Task 2: 插件后台桥的单实例、启动与身份核验停用

**Files:**
- Create: `plugins/latex/scripts/evince_backsearch.py`
- Create: `plugins/latex/scripts/bridge.ts`
- Modify: `plugins/latex/scripts/runner.ts`
- Modify: `plugins/latex/scripts/latex.ts`
- Create: `tests/latex-bridge.test.ts`

**Interfaces:**
- Produces:
  - `interface BridgeOptions { runtimeDir: string; stateDir: string; scriptPath: string }`
  - `defaultBridgeOptions(): BridgeOptions`
  - `ensureEvinceBridge(options?: BridgeOptions): Promise<{ pid: number; alreadyRunning: boolean }>`
  - `stopEvinceBridge(options?: BridgeOptions): Promise<boolean>`，无桥时返回 false。
  - runner 在 Evince 阅读前调用 `ensureEvinceBridge()`。
  - CLI 增加 `evince-start`、`evince-stop`，不调用 `ensureProjectConfig`，也不要求 `--project`、`--current`、`--engine` 或 `--viewer`。
- 运行时文件：`winc-latex-evince-bridge.lock` 与 `winc-latex-evince-bridge.json`。

- [ ] **Step 1: 写桥生命周期失败测试**

使用私有 runtime/state 和真实 Python 子进程，测试：
- `start creates one bridge and repeated start reuses it`。
- `stop is idempotent and removes only the verified bridge`。
- `stale metadata is handled without killing another process`。
- `wrong script path or process start identity is never killed`。
- `failed startup returns an error and leaves no live metadata`。
- `start and stop never create or modify .winc/latex.json`。

- [ ] **Step 2: 运行桥测试并确认失败**

Run: `/home/chuck/.bun/bin/bun test tests/latex-bridge.test.ts`
Expected: 因 bridge manager/桥脚本尚不存在而 FAIL。

- [ ] **Step 3: 实现 Python 监听桥**

从旧版独立桥（已迁移到 `winc-evince-legacy`）保留 URI 解码、Evince/Atril 信号订阅、去重和 `winc --goto`。新增：
- 在 runtime 锁文件上持有 `fcntl.flock(LOCK_EX|LOCK_NB)`；已锁定时退出 0。
- 启动后写 PID、脚本 realpath 和 `/proc/self/stat` 启动时间到元数据 JSON。
- 日志写入 stateDir 的 `evince-backsearch.log`，退出时释放锁； stale 元数据由管理器处理。

- [ ] **Step 4: 实现 Bun bridge manager 与 CLI**

`ensureEvinceBridge` 先核验已有元数据/进程；需要启动时以 detached、忽略 stdio 的方式运行 Python 桥，并用条件循环等待锁和元数据就绪。`stopEvinceBridge` 只在 PID、脚本 realpath 和启动标识全部匹配时发送 SIGTERM，并等待退出；不匹配时绝不发送信号。

`main` 将 `evince-start/stop` 路由到 manager，其他动作仍走 `runAction`。runner 的 Evince 打开路径先确保桥，再启动 Evince。

- [ ] **Step 5: 运行桥测试及全套测试**

Run: `/home/chuck/.bun/bin/bun test`
Expected: 全部 PASS，测试结束后没有测试桥残留进程。

- [ ] **Step 6: 提交**

```bash
git add plugins/latex/scripts/bridge.ts plugins/latex/scripts/evince_backsearch.py plugins/latex/scripts/runner.ts plugins/latex/scripts/latex.ts tests/latex-bridge.test.ts
git commit -m "由 LaTeX 插件管理 Evince 反向跳转桥生命周期"
```

### Task 3: 清单、版本与中英文迁移文档

**Files:**
- Modify: `plugins/latex/plugin.json`
- Modify: `plugins/latex/locales/en-US.json`
- Modify: `plugins/latex/locales/zh-CN.json`
- Modify: `plugins/latex/README.md`
- Modify: `plugins/latex/README.zh-CN.md`
- Modify: `plugins/latex/CHANGELOG.md`
- Modify: `LATEX-PLUGIN.md`
- Modify: `README.md`
- Create: `tests/latex-viewer-manifest.test.ts`

**Interfaces:**
- 插件版本升为 `1.3.0`。
- 新增 `pdfViewer` choice 设置：`inline` 默认、`evince` 可选。
- 新增命令 ID `evince-start`、`evince-stop`，只进入命令面板，不加工具栏按钮，也不加 `.tex` 文件条件，确保可随时停用。

- [ ] **Step 1: 写清单失败测试**

断言 `pdfViewer` 的选项和默认值；build/watch/clean 都追加独立的 `--viewer`、`${setting:pdfViewer}` 参数；start/stop 调用正确 action，不含项目/引擎参数且不带 `.tex` 条件。断言版本 1.3.0，并检查 Python 桥和 Bun/TS 源文件都被引用且存在。

- [ ] **Step 2: 确认失败并修改清单/文案**

Run: `/home/chuck/.bun/bin/bun test tests/latex-viewer-manifest.test.ts`
Expected: FAIL。

修改清单、设置文案和命令文案；不改变已有按钮目标。top-level requires 不强制 inline 用户安装 Evince。

- [ ] **Step 3: 更新文档**

说明 viewer 默认值和项目覆盖、后台桥生命周期、停用安全、自启迁移、本机旧 Winc 限制、Linux/Python GI 要求。CHANGELOG 增加 1.3.0；README 和 `LATEX-PLUGIN.md` 删除“必须已有自启桥”的旧印象。

- [ ] **Step 4: 验证**

Run: `/home/chuck/.bun/bin/bun test`
Expected: 全部 PASS。

将 `plugins/latex` 复制到 `gmk:/tmp/opencode/latex-evince-plugin-check`，运行 Winc 原生检查。
Expected: `0 errors, 0 warnings`。

- [ ] **Step 5: 提交**

```bash
git add plugins/latex LATEX-PLUGIN.md README.md tests/latex-viewer-manifest.test.ts
git commit -m "增加 LaTeX 阅读器设置与 Evince 桥管理命令"
```

### Task 4: gmk 停用自启与真实 Evince 点击验收

**Files:**
- Modify: `README.md`
- Modify: `LATEX-PLUGIN.md`
- Create: `screenshots/gmk-evince-reverse-search.png`
- Create: `screenshots/gmk-evince-viewer-config.png`

**Interfaces:**
- 使用 Task 3 的插件部署到 `gmk:/home/gmk/.config/winc/dev/winc.latex`。
- 隔离项目仅用于验收，不改现有论文配置。

- [ ] **Step 1: 备份并停用 gmk 旧自启桥**

记录并打印旧桥 PID 和命令行；备份 autostart 文件后禁用它，只停止身份匹配的旧桥 PID。保留旧文件与备份，本机自启不变。

- [ ] **Step 2: 建立隔离 Evince 项目**

在 `/tmp/opencode/latex-evince-e2e` 创建带唯一标记且标记位于第 8 行的最小 `main.tex`，配置 `viewer: "evince"` 并记录配置哈希。用独立 Xvfb、私有 D-Bus、私有 runtime 启动普通主实例 Winc，确认插件 1.3.0 为 On。

- [ ] **Step 3: 验证插件启动阅读器与桥**

运行 Build PDF，验证真实 latexmk 成功、Evince 打开正确 PDF、插件桥恰好一个、配置哈希不变。重复 Build，桥数量不增加。保存配置截图。

- [ ] **Step 4: 真实 Ctrl+点击与跳转**

在 Evince 中定位唯一标记并 Ctrl+点击。验证桥日志产生 `winc --goto .../main.tex:8`，Winc 跳回该行。保存 `gmk-evince-reverse-search.png`。若 Xvfb 下需要虚拟输入，使用受控测试输入设备并在结束后立即清理。

- [ ] **Step 5: 验证停用与恢复**

运行 Evince Stop 命令，确认插件桥退出且没有误杀其他进程；再运行 Start，确认桥恢复。配置哈希仍不变。需要保留使用时，让新桥处于启用状态，旧自启保持停用。

- [ ] **Step 6: 更新文档并最终验证**

记录 `gmk` Evince 48.6 的真实验证范围及截图链接。运行全套 Bun 测试、git diff/status、Winc 原生检查和 PNG 尺寸/非空白校验。清理测试进程只使用打印并核验过的具体 PID。

- [ ] **Step 7: 提交并推送功能分支**

```bash
git add README.md LATEX-PLUGIN.md screenshots/gmk-evince-reverse-search.png screenshots/gmk-evince-viewer-config.png
git commit -m "记录 gmk 插件管理 Evince 反向跳转的端到端验证"
git push origin latex-project-config
```
