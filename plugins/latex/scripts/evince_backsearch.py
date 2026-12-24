#!/usr/bin/env python3
"""Plugin-managed Evince/Atril SyncTeX reverse-search bridge."""
import fcntl
import json
import os
import shutil
import signal
import sys
import time
import urllib.parse

IFACES = ("org.gnome.evince.Window", "org.mate.atril.Window")
MEMBER = "SyncSource"
DEDUP_SECONDS = 1.0
RUNTIME_DIR = os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}"
STATE_DIR = os.environ.get("XDG_STATE_HOME") or os.path.expanduser("~/.local/state/winc")
LOCK_PATH = os.path.join(RUNTIME_DIR, "winc-latex-evince-bridge.lock")
METADATA_PATH = os.path.join(RUNTIME_DIR, "winc-latex-evince-bridge.json")
LOG_PATH = os.path.join(STATE_DIR, "evince-backsearch.log")


def find_winc():
    return shutil.which("winc") or "/usr/bin/winc"


def uri_to_path(uri):
    if uri.startswith("file://"):
        rest = uri[len("file://"):]
        rest = rest.split("#", 1)[0].split("?", 1)[0]
        return urllib.parse.unquote(rest)
    return urllib.parse.unquote(uri)


def build_command(uri, line, col):
    path = uri_to_path(uri)
    win = find_winc()
    if line and line > 0:
        arg = f"{path}:{line}" + (f":{col}" if col and col > 0 else "")
        return [win, "--goto", arg]
    return [win, path]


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


def redirect_log():
    os.makedirs(STATE_DIR, exist_ok=True)
    log = open(LOG_PATH, "a", encoding="utf-8", buffering=1)
    os.dup2(log.fileno(), sys.stdout.fileno())
    os.dup2(log.fileno(), sys.stderr.fileno())


def write_metadata():
    metadata = {
        "pid": os.getpid(),
        "scriptPath": os.path.realpath(__file__),
        "startTime": process_start_time(),
    }
    temporary = f"{METADATA_PATH}.{os.getpid()}.tmp"
    with open(temporary, "w", encoding="utf-8") as handle:
        json.dump(metadata, handle)
        handle.write("\n")
    os.replace(temporary, METADATA_PATH)


def remove_own_metadata():
    try:
        with open(METADATA_PATH, "r", encoding="utf-8") as handle:
            if json.load(handle).get("pid") != os.getpid():
                return
        os.unlink(METADATA_PATH)
    except (FileNotFoundError, json.JSONDecodeError):
        pass


class Bridge:
    def __init__(self):
        self.bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        self._seen = {}
        for iface in IFACES:
            self.bus.signal_subscribe(
                None,
                iface,
                MEMBER,
                None,
                None,
                Gio.DBusSignalFlags.NONE,
                self._on_signal,
                None,
            )

    def _on_signal(self, conn, sender, path, iface, member, params, _user_data):
        try:
            uri, (line, col), _timestamp = params.unpack()
        except Exception as error:
            print(f"[warn] invalid SyncSource: {error}", file=sys.stderr)
            return
        source_path = uri_to_path(uri)
        now = time.monotonic()
        key = (source_path, line)
        if now - self._seen.get(key, 0.0) < DEDUP_SECONDS:
            return
        self._seen[key] = now
        argv = build_command(uri, line, col)
        try:
            Gio.Subprocess.new(argv, Gio.SubprocessFlags.NONE)
            print(f"[jump] {' '.join(argv)}", flush=True)
        except Exception as error:
            print(f"[error] could not launch {argv}: {error}", file=sys.stderr, flush=True)


def selftest():
    samples = [
        ("file:///home/chuck/GitDir/minimal/main.tex", 42, 3),
        ("file:///tmp/a%20b/c%20d.tex", 100, 0),
    ]
    for uri, line, col in samples:
        print("uri=%r line=%s col=%s -> %r" % (uri, line, col, build_command(uri, line, col)))


def main():
    if "--selftest" in sys.argv:
        selftest()
        return 0
    lock = acquire_lock()
    if lock is None:
        return 0
    redirect_log()
    global Gio, GLib, GLibUnix
    try:
        import gi
        gi.require_version("Gio", "2.0")
        from gi.repository import Gio, GLib, GLibUnix
    except Exception as error:
        print(f"Python GI/Gio unavailable: {error}", file=sys.stderr, flush=True)
        return 1
    if not os.path.exists(find_winc()):
        print("winc executable not found", file=sys.stderr, flush=True)
        return 2
    bridge = Bridge()
    write_metadata()
    loop = GLib.MainLoop()
    print(
        "Listening for " + ", ".join(f"{iface}.{MEMBER}" for iface in IFACES)
        + f"; metadata {METADATA_PATH}",
        flush=True,
    )
    GLibUnix.signal_add(GLib.PRIORITY_DEFAULT, signal.SIGTERM, loop.quit)
    try:
        loop.run()
    finally:
        remove_own_metadata()
        lock.close()
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        pass
