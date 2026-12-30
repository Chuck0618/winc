#!/usr/bin/env python3
"""Evince/Atril SyncTeX bridge using only Python stdlib + gdbus/dbus-monitor."""
import fcntl
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.parse

RUNTIME_DIR = os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}"
STATE_DIR = os.environ.get("XDG_STATE_HOME") or os.path.expanduser("~/.local/state/winc")
LOCK_PATH = os.path.join(RUNTIME_DIR, "winc-latex-evince-bridge.lock")
METADATA_PATH = os.path.join(RUNTIME_DIR, "winc-latex-evince-bridge.json")
LOG_PATH = os.path.join(STATE_DIR, "evince-backsearch.log")
DEDUP_SECONDS = 1.0


def log(msg):
    with open(LOG_PATH, "a", encoding="utf-8") as handle:
        handle.write(msg + "\n")
        handle.flush()


def find_winc():
    return shutil.which("winc") or "/usr/bin/winc"


def uri_to_path(uri):
    if uri.startswith("file://"):
        uri = uri[len("file://"):]
    uri = uri.split("#", 1)[0].split("?", 1)[0]
    return urllib.parse.unquote(uri)


def path_to_uri(path):
    return "file://" + urllib.parse.quote(os.path.abspath(path), safe="%/:=&?~#+!$,;'@()*[]")


def process_start_time(pid=None):
    pid = pid or os.getpid()
    with open(f"/proc/{pid}/stat", "r", encoding="utf-8") as handle:
        return int(handle.read().rsplit(")", 1)[1].split()[19])


def acquire_lock():
    os.makedirs(RUNTIME_DIR, mode=0o700, exist_ok=True)
    handle = open(LOCK_PATH, "a+")
    try:
        fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        handle.close()
        return None
    return handle


def write_metadata():
    metadata = {
        "pid": os.getpid(),
        "scriptPath": os.path.realpath(__file__),
        "startTime": process_start_time(),
    }
    tmp = f"{METADATA_PATH}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(metadata, handle)
        handle.write("\n")
    os.replace(tmp, METADATA_PATH)


def remove_own_metadata():
    try:
        with open(METADATA_PATH, "r", encoding="utf-8") as handle:
            if json.load(handle).get("pid") != os.getpid():
                return
        os.unlink(METADATA_PATH)
    except (FileNotFoundError, json.JSONDecodeError):
        pass


def winc_running():
    for entry in os.listdir("/proc"):
        if not entry.isdigit():
            continue
        try:
            with open(f"/proc/{entry}/comm", "r", encoding="utf-8") as handle:
                if handle.read().strip() == "winc":
                    return True
        except (FileNotFoundError, PermissionError):
            continue
    return False


def run_goto(source_path, line, col):
    winc = find_winc()
    if line and line > 0:
        arg = f"{source_path}:{line}" + (f":{col}" if col and col > 0 else "")
        subprocess.Popen([winc, "--goto", arg], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        subprocess.Popen([winc, source_path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    log(f"[jump] {winc} --goto {source_path}:{line}:{col}")
    if line and line > 0:
        import threading
        threading.Thread(target=_request_highlight, args=(source_path, line, col), daemon=True).start()


def _request_highlight(source_path, line, col):
    """Ask the code-plugin main process to select/highlight the line inside Winc."""
    runtime_dir = os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}"
    sock_path = os.path.join(runtime_dir, "chuck.winc-latex-sel.sock")
    deadline = time.time() + 6.0
    time.sleep(0.4)
    while time.time() < deadline:
        try:
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
                sock.settimeout(2.5)
                sock.connect(sock_path)
                payload = json.dumps({"line": line, "col": col}).encode() + b"\n"
                sock.sendall(payload)
                buf = b""
                while b"\n" not in buf:
                    chunk = sock.recv(4096)
                    if not chunk:
                        break
                    buf += chunk
            log(f"[highlight] line {line} via main: {buf.decode(errors='replace').strip()}")
            return
        except (FileNotFoundError, ConnectionRefusedError, socket.timeout, OSError):
            time.sleep(0.4)
    log(f"[highlight] main socket not available for line {line}")


def focus_winc_window(source_path):
    kdotool = shutil.which("kdotool")
    if not kdotool:
        return
    basename = os.path.basename(source_path)
    project = os.path.basename(os.path.dirname(source_path))
    try:
        kenv = dict(os.environ, KDE_SESSION_VERSION="6", KDE_FULL_SESSION="true", XDG_CURRENT_DESKTOP="KDE")
        result = subprocess.run([kdotool, "search", "--class", "winc"], capture_output=True, text=True, timeout=2, env=kenv)
        if result.returncode != 0:
            return
        window_ids = [line.strip() for line in result.stdout.splitlines() if line.strip()]
        fallback = None
        for wid in window_ids:
            title = subprocess.run([kdotool, "getwindowname", wid], capture_output=True, text=True, timeout=2, env=kenv).stdout.strip()
            if basename in title or project in title:
                _activate(kdotool, wid, title)
                return
            if fallback is None:
                fallback = (wid, title)
        if fallback:
            _activate(kdotool, *fallback)
    except Exception as error:
        log(f"[warn] could not focus Winc window: {error}")


def _activate(kdotool, wid, title):
    env = dict(os.environ, KDE_SESSION_VERSION="6", KDE_FULL_SESSION="true", XDG_CURRENT_DESKTOP="KDE")
    subprocess.run([kdotool, "windowstate", "--add", "DEMANDS_ATTENTION", wid], capture_output=True, timeout=2, env=env)
    subprocess.run([kdotool, "windowraise", wid], capture_output=True, timeout=2, env=env)
    subprocess.run([kdotool, "windowactivate", wid], capture_output=True, timeout=2, env=env)
    log(f"[focus] activated Winc window {wid} ({title})")


def parse_signal_block(lines):
    """Extract (uri, line, col) from a SyncSource signal block."""
    uri = None
    ints = []
    for line in lines:
        m = re.search(r'string "([^"]*)"', line)
        if m and uri is None:
            uri = m.group(1)
            continue
        m = re.search(r'int32 (\d+)', line)
        if m:
            ints.append(int(m.group(1)))
    if uri and ints:
        line = ints[0]
        col = ints[1] if len(ints) > 1 else 0
        return uri, line, col
    return None


def reverse_search():
    if not os.path.exists(find_winc()):
        log("winc executable not found")
        return 2
    os.makedirs(STATE_DIR, exist_ok=True)
    lock = acquire_lock()
    if lock is None:
        return 0
    write_metadata()
    log(f"Listening for SyncSource; metadata {METADATA_PATH}")

    stop = False

    def _stop(signum, frame):
        nonlocal stop
        stop = True

    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)

    monitor = subprocess.Popen(
        [
            "dbus-monitor", "--session",
            "type='signal',interface='org.gnome.evince.Window',member='SyncSource'",
            "type='signal',interface='org.mate.atril.Window',member='SyncSource'",
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        bufsize=0,
    )

    last_seen = {}
    block = []
    in_signal = False
    pending = ""

    def flush_block():
        nonlocal block, in_signal
        if in_signal and block:
            if "member=SyncSource" in block[0]:
                parsed = parse_signal_block(block)
                if parsed:
                    uri, line, col = parsed
                    source_path = uri_to_path(uri)
                    key = (source_path, line)
                    now = time.monotonic()
                    if now - last_seen.get(key, 0.0) >= DEDUP_SECONDS:
                        last_seen[key] = now
                        run_goto(source_path, line, col)
                        time.sleep(0.3)
                        focus_winc_window(source_path)
        block = []
        in_signal = False

    def feed(text):
        nonlocal block, in_signal
        for raw in text.split("\n"):
            line = raw.rstrip("\r")
            if not line:
                continue
            if line.startswith("signal ") or line.startswith("method call") or line.startswith("method return") or line.startswith("error "):
                flush_block()
                in_signal = line.startswith("signal ")
                block = [line] if in_signal else []
            elif in_signal:
                block.append(line)

    try:
        last_winc_check = time.time()
        while not stop:
            if time.time() - last_winc_check > 5.0:
                last_winc_check = time.time()
                if not winc_running():
                    log("Winc is no longer running; exiting bridge")
                    break
            import select
            ready, _, _ = select.select([monitor.stdout.fileno()], [], [], 0.5)
            if not ready:
                continue
            chunk = os.read(monitor.stdout.fileno(), 65536)
            if not chunk:
                break
            pending += chunk.decode("utf-8", errors="replace")
            if "\n" in pending:
                head, pending = pending.rsplit("\n", 1)
                feed(head + "\n")
        feed(pending)
        flush_block()
    finally:
        monitor.terminate()
        try:
            monitor.wait(timeout=2)
        except subprocess.TimeoutExpired:
            monitor.kill()
        remove_own_metadata()
        fcntl.flock(lock.fileno(), fcntl.LOCK_UN)
        lock.close()
    return 0


DAEMON_CANDIDATES = [
    ("org.gnome.Evince.Daemon", "/org/gnome/Evince/Daemon", "org.gnome.Evince.Daemon", "/org/gnome/Evince/Window/0", "org.gnome.Evince.Window"),
    ("org.gnome.evince.Daemon", "/org/gnome/evince/Daemon", "org.gnome.evince.Daemon", "/org/gnome/evince/Window/0", "org.gnome.evince.Window"),
]


def find_evince_window(pdf_uri):
    """Return (dbus_name, window_path, window_iface) if the PDF is open in Evince."""
    for daemon_name, daemon_path, daemon_iface, window_path, window_iface in DAEMON_CANDIDATES:
        try:
            result = subprocess.run(
                ["gdbus", "call", "--session", "-d", daemon_name, "-o", daemon_path,
                 "-m", f"{daemon_iface}.FindDocument", pdf_uri, "true"],
                capture_output=True, text=True, timeout=5,
            )
            if result.returncode != 0:
                continue
            m = re.search(r"'([^']+)'", result.stdout)
            if m and m.group(1):
                return m.group(1), window_path, window_iface
        except Exception:
            continue
    return None


def ensure_synctex(pdf_path, tex_path):
    """Ensure .synctex.gz exists next to the PDF; build once if missing."""
    base, _ = os.path.splitext(pdf_path)
    synctex = base + ".synctex.gz"
    if os.path.exists(synctex):
        return
    tex_dir = os.path.dirname(tex_path) or "."
    print(f"[forward] synctex missing, running latexmk -synctex=1 ...", flush=True)
    try:
        subprocess.run(
            ["latexmk", "-pdf", "-synctex=1", "-interaction=nonstopmode", "-file-line-error", os.path.basename(tex_path)],
            cwd=tex_dir,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=120,
        )
    except Exception as error:
        print(f"[forward] synctex build failed: {error}", file=sys.stderr)


def forward_search(pdf_path, tex_path, line, col):
    pdf_path = os.path.abspath(pdf_path)
    pdf_uri = path_to_uri(pdf_path)
    source = os.path.abspath(tex_path)

    if not os.path.exists(pdf_path):
        print(f"[forward] PDF not found: {pdf_path}", file=sys.stderr)
        return False

    ensure_synctex(pdf_path, tex_path)

    found = find_evince_window(pdf_uri)
    if found is None:
        # PDF is not open in Evince yet; open it and wait for its window.
        print(f"[forward] opening PDF in Evince: {pdf_path}", flush=True)
        subprocess.Popen(["evince", pdf_path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        deadline = time.time() + 12
        while time.time() < deadline and found is None:
            time.sleep(0.4)
            found = find_evince_window(pdf_uri)

    if found is None:
        print("[forward] could not find the PDF window in Evince", file=sys.stderr)
        return False

    dbus_name, window_path, window_iface = found
    # Call SyncView twice with a small gap to ensure Evince scrolls and highlights.
    for attempt in range(2):
        timestamp = str(int(time.time()))
        result = subprocess.run(
            ["gdbus", "call", "--session", "-d", dbus_name, "-o", window_path,
             "-m", f"{window_iface}.SyncView", source, f"({line}, {col})", timestamp],
            capture_output=True, text=True, timeout=5,
        )
        if result.returncode == 0:
            print(f"[forward] {pdf_path} -> {source}:{line}:{col} via {dbus_name}", flush=True)
            if attempt == 0:
                time.sleep(0.15)
            continue
        print(f"[forward] SyncView failed via {dbus_name}: {result.stderr.strip()}", file=sys.stderr)
        return False
    return True


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "--forward":
        if len(sys.argv) != 6:
            print("Usage: evince_bridge.py --forward <pdf> <tex> <line> <col>", file=sys.stderr)
            return 2
        return 0 if forward_search(sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]) else 1
    return reverse_search()


if __name__ == "__main__":
    sys.exit(main())
