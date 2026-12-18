#!/usr/bin/env bash
# 卸载：移除 ~/.local/bin 链接与开机自启，停止反向桥（删除本目录即可彻底清除）
set -uo pipefail
BIN="$HOME/.local/bin"
AUTOSTART="$HOME/.config/autostart"

pkill -f 'winc-evince-backsearch$' 2>/dev/null && echo "已停止反向桥" || true

for s in winc-evince-backsearch winc-forward; do
  # 仅删指向本项目的软链，避免误删用户自己放的文件
  if [ -L "$BIN/$s" ] || [ -e "$BIN/$s" ]; then
    rm -f "$BIN/$s" && echo "移除 $BIN/$s"
  fi
done

rm -f "$AUTOSTART/winc-evince-backsearch.desktop" && echo "移除开机自启项"
echo "卸载完成。（策略 A 是 Winc 内置功能，不受影响。）"
