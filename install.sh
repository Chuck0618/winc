#!/usr/bin/env bash
# 安装 Winc×LaTeX 反向/正向搜索工具（单一来源：本目录 bin/，链接到 ~/.local/bin）
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN="$HOME/.local/bin"
AUTOSTART="$HOME/.config/autostart"
mkdir -p "$BIN" "$AUTOSTART"

for s in winc-evince-backsearch winc-forward; do
  chmod +x "$HERE/bin/$s"
  ln -sfn "$HERE/bin/$s" "$BIN/$s"
  echo "链接 $BIN/$s -> $HERE/bin/$s"
done

cp -f "$HERE/autostart/winc-evince-backsearch.desktop" "$AUTOSTART/"
echo "安装自启 $AUTOSTART/winc-evince-backsearch.desktop"

# 依赖自检
if ! python3 -c "import gi; gi.require_version('Gio','2.0')" 2>/dev/null; then
  echo "警告：缺 python3-gi，反向桥无法运行（策略 A 不受影响）。" >&2
fi

# （重）启动反向桥
pkill -f 'winc-evince-backsearch$' 2>/dev/null || true
sleep 0.5
setsid nohup "$BIN/winc-evince-backsearch" >/tmp/winc-evince-backsearch.log 2>&1 </dev/null & disown || true
sleep 0.5
if pgrep -f 'winc-evince-backsearch$' >/dev/null; then
  echo "反向桥已在运行。日志：/tmp/winc-evince-backsearch.log"
else
  echo "反向桥未能启动（可能缺 python3-gi 或无 D-Bus 会话）。" >&2
fi
echo "完成。策略 A（Winc 内置分栏预览）无需这些脚本，直接在 Winc 里用即可。"
