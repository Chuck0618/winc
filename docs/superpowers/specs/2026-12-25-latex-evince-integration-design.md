# LaTeX 插件：可选 Evince 阅读与插件管理反向跳转桥设计

## 背景与目标

项目配置版插件目前只用 Winc inline 预览。用户选择“方案 1”：去掉对桌面自启的依赖，由插件在需要时启动并管理 Evince 反向跳转桥；同时允许每个项目选择 inline 或 Evince 阅读。

`gmk` 已有 Evince 48.6、Python GI/Gio、Bun 和 latexmk。Evince 实际点击此前只在本机验证，本设计必须在 `gmk` 补做真实端到端验证。

## 已选方案

采用**插件按需启动并管理后台桥**：首次进入 Evince 阅读流程时启动，重复启动保持单实例；提供显式启用/停用命令。桥持续运行到用户停用或退出登录，不再依赖桌面 autostart。

未采用“仅随 Watch 运行”，因为普通 Build 后也应能 Ctrl+点击跳回源码。监听进程无法完全取消，因为 Evince 的 SyncSource 是 D-Bus 广播，必须有人订阅。

## 非目标

- 不把反向桥合并进 latexmk，也不修改 Evince 或 Winc 核心。
- 不支持 Windows/macOS 的后台桥；首版仍针对有 Evince、Python GI 的 Linux。
- 不自动停止其他程序的进程，不使用 `pkill -f` 或按模糊命令行杀进程。
- 不修改已有 `.winc/latex.json`，包括增加 `viewer` 字段；缺字段只在内存中使用默认值。
- 不改变 inline 模式的现有阅读路径，不让 inline 用户承担 Evince 依赖或后台进程。

## 配置与设置

插件新增 `pdfViewer` 选项设置：`inline`（默认）或 `evince`。它只用于首次生成项目配置，以及已有配置缺少 `viewer` 时的内存默认值。

首次生成的 `.winc/latex.json` 增加：

```json
{
  "version": 1,
  "root": "main.tex",
  "engine": "pdf",
  "pdf": "main.pdf",
  "viewer": "inline",
  "args": [
    "-interaction=nonstopmode",
    "-file-line-error",
    "-synctex=1"
  ]
}
```

已有配置中的 `viewer` 优先于插件设置；已有配置字节不变。`viewer` 只接受 `inline` 或 `evince`，显式 `null` 和其他类型仍拒绝。

Winc 清单的 build/watch/clean 命令额外传入 `--viewer ${setting:pdfViewer}`。新增 `evince-start` 与 `evince-stop` 两个仅命令面板使用的命令，不增加工具栏按钮或 `.tex` 条件；它们不要求项目、当前文件、引擎或 viewer 参数，只管理桥，不创建或修改项目配置。

## 阅读路由

- `inline`：沿用当前实现，build 成功后通过 `winc <PDF>` 打开；watch 对已有或首次生成的有效 PDF 打开一次。
- `evince`：确认 PDF 完整后，先确保后台桥正在运行，再启动 `evince <PDF绝对路径>`。watch 使用同样的单次打开规则，由 Evince 自己处理之后的内容更新。
- inline 模式不检查 Evince，也不启动桥。Evince 模式缺少 Evince 或 Python GI 时给出明确错误。
- `viewer` 只改变阅读器，不改变主入口、编译参数、配置只读保证或 PDF 完整性检查。

## 后台桥实现

将旧版独立桥（`winc-evince-legacy`）的 Python/Gio 反向桥逻辑收入 `plugins/latex/scripts/evince_backsearch.py`，继续订阅：

- `org.gnome.evince.Window.SyncSource`
- `org.mate.atril.Window.SyncSource`

桥收到信号后仍调用 `winc --goto 文件:行[:列]`。它继承启动它的 Winc 图形会话环境，因此 inline/Winc 主实例转发与 Evince 信号使用同一环境。

单实例与生命周期：

1. 桥在 `$XDG_RUNTIME_DIR/winc-latex-evince-bridge.lock` 上用 `flock(LOCK_EX|LOCK_NB)` 持有排他锁，不能取得时正常退出，避免重复监听。
2. 启动成功后写入 `$XDG_RUNTIME_DIR/winc-latex-evince-bridge.json`，记录 PID、插件脚本真实路径和进程启动标识。
3. Bun helper 的 `evince-start` 先尝试已有服务；不存在时启动 detached Python 桥，并等待锁/元数据确认，而不是固定 sleep 后假定成功。
4. `evince-stop` 读取元数据，核对 PID、脚本真实路径及 `/proc` 中的进程身份后，仅对该 PID 发 SIGTERM；等待桥退出并清理元数据。PID 复用或身份不符时不杀进程，只报告并清理自己的陈旧元数据。
5. 桥的日志写入 `$XDG_STATE_HOME/winc/evince-backsearch.log`（未设置时为 `~/.local/state/winc/`）。启动失败要保留诊断，不让 helper 静默成功。

Winc 对 Bun 的通用 process 审批仍不能约束其子进程；文档需列出 Python 桥、latexmk、winc 和 Evince，并要求只使用信任的插件源码与项目。

## 迁移自启方案

- 在 `gmk` 上备份旧 autostart desktop 文件后将其改为不再自动启用，并只停止经过 PID/命令行核验的旧桥进程。
- 验证新插件能自行启动桥后，保留插件桥运行供用户使用；不需要系统自启。
- 本机 Winc 0.2.991 不满足修改版插件的 `>=0.3.978`，所以本机现有自启桥暂不移除，避免反向跳转失效。
- 不删除旧桥源码或用户备份；停用操作必须可恢复。

## 测试与 gmk 验收

### 配置与阅读路由

- 新配置包含 `viewer: "inline"`；插件默认改为 Evince 时只影响新配置。
- 已有 `viewer: "evince"` 覆盖插件默认 inline，文件字节不变。
- 显式 `null`、非法 viewer 和未知字段均报错且不改文件。
- inline 只调用 winc，不调用 Evince、不启动桥。
- Evince 路由先启动单实例桥，再打开正确 PDF；重复 Build 不增加桥实例。
- 编译失败或 PDF 不完整时不启动阅读器；已有配置在 build/watch/clean 后保持字节不变。
- start/stop 幂等；陈旧 PID、PID 复用和错误脚本身份不得误杀其他进程。

### 真实 GUI

在 `gmk` 的隔离 Xvfb + 私有 D-Bus + 私有 runtime 项目中：

1. 停用旧自启桥，确认没有它参与本次私有会话。
2. 用插件 Build 打开 Evince，并确认桥由插件启动且只有一个。
3. 对含唯一标记的 PDF 执行真实 Ctrl+点击，确认日志产生 `winc --goto .../main.tex:8`，Winc 跳回对应源码。
4. 再次 Build，桥数量不增加；已有配置 SHA-256 不变。
5. 执行停用命令，确认插件桥退出；再执行启用命令，确认可恢复。
6. 保存 Evince 与 Winc 跳转结果的 PNG 截图，并在文档中记录版本与验证范围。

## 完成条件

- 新功能测试先失败后通过，完整 Bun 套件全绿。
- `winc plugin check` 为 0 错误、0 警告。
- `gmk` 不再依赖旧自启项，真实 Evince 点击能跳回 Winc，停用/启用命令均有效。
- 文档明确 inline/Evince 配置、后台进程生命周期、迁移范围及本机旧 Winc 限制。
