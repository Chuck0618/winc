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


def path_to_uri(path):
    return "file://" + urllib.parse.quote(os.path.abspath(path), safe="%/:=&?~#+!$,;'@()*[]")


def build_command(uri, line, col):
    path = uri_to_path(uri)
    win = find_winc()
    if line and line > 0:
        arg = f"{path}:{line}" + (f":{col}" if col and col > 0 else "")
        return [win, "--goto", arg]
    return [win, path]


def _kdotool_activate(kdotool, wid):
    """Activate a window, working around KWin focus-stealing prevention."""
    import subprocess
    # 1. Mark as demanding attention so KWin is more likely to allow activation.
    subprocess.run(
        [kdotool, "windowstate", "--add", "DEMANDS_ATTENTION", wid],
        capture_output=True,
        timeout=2,
    )
    # 2. Raise to the top of the stacking order.
    subprocess.run(
        [kdotool, "windowraise", wid],
        capture_output=True,
        timeout=2,
    )
    # 3. Activate it.
    subprocess.run(
        [kdotool, "windowactivate", wid],
        capture_output=True,
        timeout=2,
    )


def focus_winc_window(source_path):
    """Raise and focus the Winc window showing the given source file."""
    kdotool = shutil.which("kdotool")
    if kdotool is None:
        return
    basename = os.path.basename(source_path)
    project = os.path.basename(os.path.dirname(source_path))
    try:
        import subprocess
        result = subprocess.run(
            [kdotool, "search", "--class", "winc"],
            capture_output=True,
            text=True,
            timeout=2,
        )
        if result.returncode != 0:
            return
        window_ids = [line.strip() for line in result.stdout.splitlines() if line.strip()]
        fallback = None
        for wid in window_ids:
            title = subprocess.run(
                [kdotool, "getwindowname", wid],
                capture_output=True,
                text=True,
                timeout=2,
            ).stdout.strip()
            if basename in title or project in title:
                _kdotool_activate(kdotool, wid)
                print(f"[focus] activated Winc window {wid} ({title})", flush=True)
                return
            if fallback is None:
                fallback = (wid, title)
        # No title match: raise the first Winc window as a best effort.
        if fallback is not None:
            wid, title = fallback
            _kdotool_activate(kdotool, wid)
            print(f"[focus] activated fallback Winc window {wid} ({title})", flush=True)
    except Exception as error:
        print(f"[warn] could not focus Winc window: {error}", file=sys.stderr, flush=True)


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
            # Give Winc a moment to open/switch the tab before focusing it.
            GLib.timeout_add(300, lambda: focus_winc_window(source_path) or False)
        except Exception as error:
            print(f"[error] could not launch {argv}: {error}", file=sys.stderr, flush=True)


def forward_search(pdf_path, tex_path, line, col):
    import gi
    gi.require_version("Gio", "2.0")
    gi.require_version("GLib", "2.0")
    from gi.repository import Gio, GLib

    bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    pdf_uri = path_to_uri(pdf_path)
    source = os.path.abspath(tex_path)
    line = int(line)
    col = int(col)

    # Evince 49+ capitalizes the D-Bus name; older versions use lowercase.
    candidates = [
        (
            "org.gnome.Evince.Daemon",
            "/org/gnome/Evince/Daemon",
            "org.gnome.Evince.Daemon",
            "/org/gnome/Evince/Window/0",
            "org.gnome.Evince.Window",
        ),
        (
            "org.gnome.evince.Daemon",
            "/org/gnome/evince/Daemon",
            "org.gnome.evince.Daemon",
            "/org/gnome/evince/Window/0",
            "org.gnome.evince.Window",
        ),
    ]
    for daemon_name, daemon_path, daemon_iface, window_path, window_iface in candidates:
        try:
            daemon = Gio.DBusProxy.new_sync(
                bus,
                Gio.DBusProxyFlags.NONE,
                None,
                daemon_name,
                daemon_path,
                daemon_iface,
                None,
            )
            result = daemon.call_sync(
                "FindDocument",
                GLib.Variant("(sb)", (pdf_uri, True)),
                Gio.DBusCallFlags.NONE,
                -1,
                None,
            )
            dbus_name = result.unpack()[0]
            if not dbus_name:
                continue
            window = Gio.DBusProxy.new_sync(
                bus,
                Gio.DBusProxyFlags.NONE,
                None,
                dbus_name,
                window_path,
                window_iface,
                None,
            )
            window.call_sync(
                "SyncView",
                GLib.Variant("(s(ii)u)", (source, (line, col), 0)),
                Gio.DBusCallFlags.NONE,
                -1,
                None,
            )
            print(f"[forward] {pdf_path} -> {source}:{line}:{col} via {dbus_name}", flush=True)
            return True
        except Exception as error:
            print(f"[forward] {daemon_name} failed: {error}", file=sys.stderr, flush=True)
            continue
    print("[forward] could not connect to Evince daemon", file=sys.stderr, flush=True)
    return False


def selftest():
    samples = [
        ("file:///home/chuck/GitDir/minimal/main.tex", 42, 3),
        ("file:///tmp/a%20b/c%20d.tex", 100, 0),
    ]
    for uri, line, col in samples:
        print("uri=%r line=%s col=%s -> %r" % (uri, line, col, build_command(uri, line, col)))


def winc_process_running():
    """Return True if any Winc editor process is still running."""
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


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "--forward":
        if len(sys.argv) != 6:
            print("Usage: evince_backsearch.py --forward <pdf> <tex> <line> <column>", file=sys.stderr)
            return 2
        ok = forward_search(sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5])
        return 0 if ok else 1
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
        print(
            f"Python GI/Gio unavailable: {error} "
            f"(executable={sys.executable}, path={sys.path}, PATH={os.environ.get('PATH')})",
            file=sys.stderr,
            flush=True,
        )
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

    def _check_winc_alive():
        if not winc_process_running():
            print("Winc is no longer running; exiting bridge", flush=True)
            loop.quit()
            return False
        return True

    # Check every 5 seconds whether Winc is still running. The first check is
    # delayed so that a freshly launched Winc instance has time to start.
    GLib.timeout_add_seconds(5, _check_winc_alive)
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
