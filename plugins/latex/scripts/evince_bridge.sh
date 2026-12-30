#!/usr/bin/env bash
# Plugin-managed Evince/Atril SyncTeX reverse-search bridge (no Python gi required).
set -u

RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state/winc}"
LOCK_PATH="$RUNTIME_DIR/winc-latex-evince-bridge.lock"
METADATA_PATH="$RUNTIME_DIR/winc-latex-evince-bridge.json"
LOG_PATH="$STATE_DIR/evince-backsearch.log"
DEDUP_SECONDS=1

declare -A last_seen

find_winc() {
  command -v winc 2>/dev/null || echo "/usr/bin/winc"
}

urlencode_path() {
  local path="$1" i ch hex out=""
  for (( i=0; i<${#path}; i++ )); do
    ch="${path:i:1}"
    case "$ch" in
      [a-zA-Z0-9.~_/-]) out+="$ch" ;;
      *) printf -v hex '%%%02X' "'$ch"; out+="$hex" ;;
    esac
  done
  printf 'file://%s' "$out"
}

uri_to_path() {
  local uri="$1" i ch hex out=""
  uri="${uri#file://}"
  uri="${uri%%#*}"
  uri="${uri%%\?*}"
  for (( i=0; i<${#uri}; i++ )); do
    ch="${uri:i:1}"
    if [[ "$ch" == "%" ]]; then
      hex="${uri:i+1:2}"
      printf -v ch "\\x$hex"
      out+="$ch"
      ((i+=2))
    else
      out+="$ch"
    fi
  done
  printf '%s' "$out"
}

process_start_time() {
  local pid="${1:-$$}"
  local stat
  stat=$(cat "/proc/$pid/stat" 2>/dev/null) || return 1
  stat="${stat##*)}"
  set -- $stat
  printf '%s' "${20}"
}

winc_process_running() {
  local p comm
  for p in /proc/[0-9]*; do
    if IFS= read -r comm < "$p/comm" 2>/dev/null && [[ "$comm" == "winc" ]]; then
      return 0
    fi
  done
  return 1
}

acquire_lock() {
  mkdir -p "$RUNTIME_DIR"
  exec 9>"$LOCK_PATH"
  flock -n 9 || return 1
  return 0
}

write_metadata() {
  local pid="$$" script real start_time tmp
  script="$0"
  real=$(readlink -f "$script" 2>/dev/null || printf '%s' "$script")
  start_time=$(process_start_time "$pid" 2>/dev/null || echo 0)
  tmp="${METADATA_PATH}.$$.$RANDOM.tmp"
  printf '{"pid":%s,"scriptPath":"%s","startTime":%s}\n' "$pid" "$real" "$start_time" > "$tmp"
  mv -f "$tmp" "$METADATA_PATH"
}

remove_own_metadata() {
  if [[ -f "$METADATA_PATH" ]]; then
    local pid_in_file
    pid_in_file=$(sed -n 's/.*"pid"\s*:\s*\([0-9][0-9]*\).*/\1/p' "$METADATA_PATH" | head -1)
    if [[ "$pid_in_file" == "$$" ]]; then
      rm -f "$METADATA_PATH"
    fi
  fi
}

focus_winc_window() {
  local source_path="$1"
  local kdotool basename project wid title fallback_wid fallback_title
  kdotool=$(command -v kdotool 2>/dev/null) || return 0
  basename=$(basename "$source_path")
  project=$(basename "$(dirname "$source_path")")

  local window_ids=()
  while IFS= read -r wid; do
    [[ -n "$wid" ]] && window_ids+=("$wid")
  done < <("$kdotool" search --class "winc" 2>/dev/null)

  for wid in "${window_ids[@]}"; do
    title=$("$kdotool" getwindowname "$wid" 2>/dev/null || true)
    if [[ "$title" == *"$basename"* || "$title" == *"$project"* ]]; then
      "$kdotool" windowstate --add DEMANDS_ATTENTION "$wid" >/dev/null 2>&1 || true
      "$kdotool" windowraise "$wid" >/dev/null 2>&1 || true
      "$kdotool" windowactivate "$wid" >/dev/null 2>&1 || true
      printf '[focus] activated Winc window %s (%s)\n' "$wid" "$title" >>"$LOG_PATH"
      return 0
    fi
    if [[ -z "$fallback_wid" ]]; then
      fallback_wid="$wid"
      fallback_title="$title"
    fi
  done

  if [[ -n "$fallback_wid" ]]; then
    "$kdotool" windowstate --add DEMANDS_ATTENTION "$fallback_wid" >/dev/null 2>&1 || true
    "$kdotool" windowraise "$fallback_wid" >/dev/null 2>&1 || true
    "$kdotool" windowactivate "$fallback_wid" >/dev/null 2>&1 || true
    printf '[focus] activated fallback Winc window %s (%s)\n' "$fallback_wid" "$fallback_title" >>"$LOG_PATH"
  fi
}

run_goto() {
  local source_path="$1" line="$2" col="$3"
  local winc arg
  winc=$(find_winc)
  if [[ "$line" =~ ^[0-9]+$ && "$line" -gt 0 ]]; then
    arg="${source_path}:${line}"
    [[ "$col" =~ ^[0-9]+$ && "$col" -gt 0 ]] && arg="${arg}:${col}"
    "$winc" --goto "$arg" >/dev/null 2>&1 &
  else
    "$winc" "$source_path" >/dev/null 2>&1 &
  fi
}

forward_search() {
  local pdf_path="$1" tex_path="$2" line="$3" col="$4"
  local pdf_uri source dbus_name candidate result
  local -a candidates=(
    "org.gnome.Evince.Daemon|/org/gnome/Evince/Daemon|org.gnome.Evince.Daemon|/org/gnome/Evince/Window/0|org.gnome.Evince.Window"
    "org.gnome.evince.Daemon|/org/gnome/evince/Daemon|org.gnome.evince.Daemon|/org/gnome/evince/Window/0|org.gnome.evince.Window"
  )
  pdf_uri=$(urlencode_path "$pdf_path")
  source=$(cd "$(dirname "$tex_path")" 2>/dev/null && printf '%s/%s' "$(pwd)" "$(basename "$tex_path")" || printf '%s' "$tex_path")
  timestamp=$(date +%s)

  for candidate in "${candidates[@]}"; do
    IFS='|' read -r daemon_name daemon_path daemon_iface window_path window_iface <<< "$candidate"
    result=$(gdbus call --session -d "$daemon_name" -o "$daemon_path" -m "${daemon_iface}.FindDocument" "$pdf_uri" true 2>&1) || {
      printf '[forward] %s failed: %s\n' "$daemon_name" "$result" >&2
      continue
    }
    dbus_name=$(printf '%s' "$result" | sed -n "s/.*'\([^']*\)'.*/\1/p" | head -1)
    if [[ -z "$dbus_name" ]]; then
      printf '[forward] %s returned empty bus name: %s\n' "$daemon_name" "$result" >&2
      continue
    fi
    if gdbus call --session -d "$dbus_name" -o "$window_path" -m "${window_iface}.SyncView" "$source" "($line, $col)" "$timestamp" 2>&1; then
      printf '[forward] %s -> %s:%s:%s via %s\n' "$pdf_path" "$source" "$line" "$col" "$dbus_name"
      return 0
    else
      printf '[forward] SyncView failed via %s\n' "$dbus_name" >&2
    fi
  done
  printf '[forward] could not connect to Evince daemon\n' >&2
  return 1
}

reverse_search_main() {
  mkdir -p "$STATE_DIR"
  exec >>"$LOG_PATH" 2>&1

  if ! acquire_lock; then
    exit 0
  fi

  if [[ ! -x "$(find_winc)" ]]; then
    printf 'winc executable not found: %s\n' "$(find_winc)" >&2
    exit 2
  fi

  write_metadata

  CHECK_PID=""
  MONITOR_PID=""
  cleanup() {
    [[ -n "$MONITOR_PID" ]] && kill "$MONITOR_PID" 2>/dev/null || true
    [[ -n "$CHECK_PID" ]] && kill "$CHECK_PID" 2>/dev/null || true
    remove_own_metadata
    flock -u 9 2>/dev/null || true
    exit 0
  }
  trap cleanup TERM INT EXIT

  printf 'Listening for org.gnome.evince.Window.SyncSource, org.mate.atril.Window.SyncSource; metadata %s\n' "$METADATA_PATH"

  # Background checker: exit when no Winc is running.
  (
    while true; do
      sleep 5
      if ! winc_process_running; then
        printf 'Winc is no longer running; exiting bridge\n' >>"$LOG_PATH"
        kill -TERM "$$" 2>/dev/null
        exit 0
      fi
    done
  ) &
  CHECK_PID=$!

  # Read signal blocks: a new block starts at each "signal " line.
  # We use a small awk parser that prints uri<TAB>line<TAB>col per signal.
  dbus-monitor --session \
    "type='signal',interface='org.gnome.evince.Window',member='SyncSource'" \
    "type='signal',interface='org.mate.atril.Window',member='SyncSource'" 2>/dev/null | \
  awk '
    function flush() {
      if (uri != "" && line != "") {
        printf "%s\t%d\t%d\n", uri, line, col
      }
      uri = ""; line = 0; col = 0
    }
    /^signal / { flush(); in_block = 1; next }
    in_block && /string "/ {
      if (uri == "") {
        # extract between first pair of quotes
        s = $0
        sub(/^.*string "/, "", s)
        sub(/".*$/, "", s)
        uri = s
      }
      next
    }
    in_block && /int32 / {
      s = $0
      sub(/^.*int32 /, "", s)
      sub(/ .*/, "", s)
      if (line == 0) line = s + 0
      else if (col == 0) col = s + 0
      next
    }
    END { flush() }
  ' | while IFS=$'\t' read -r uri line col; do
    [[ -z "$uri" || -z "$line" ]] && continue
    source_path=$(uri_to_path "$uri")
    now=$(date +%s)
    key="${source_path}:${line}"
    last="${last_seen[$key]:-0}"
    if (( now - last >= DEDUP_SECONDS )); then
      last_seen[$key]=$now
      run_goto "$source_path" "$line" "$col"
      printf '[jump] %s --goto %s:%s:%s\n' "$(find_winc)" "$source_path" "$line" "$col"
      ( sleep 0.3; focus_winc_window "$source_path" ) &
    fi
  done &
  MONITOR_PID=$!

  wait "$MONITOR_PID"
  return 0
}

if [[ "${1:-}" == "--forward" ]]; then
  if [[ $# -ne 5 ]]; then
    echo "Usage: evince_bridge.sh --forward <pdf> <tex> <line> <col>" >&2
    exit 2
  fi
  forward_search "$2" "$3" "$4" "$5"
  exit $?
fi

reverse_search_main
