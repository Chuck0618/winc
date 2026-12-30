#!/usr/bin/env python3
"""Winc code-plugin main process: provides line-selection highlight via winc/setSelection.

Keeps declarative commands working alongside; started automatically by Winc for .tex files.
"""
import json
import os
import socket
import sys
import threading

RUNTIME_DIR = os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}"
SOCK_PATH = os.path.join(RUNTIME_DIR, "chuck.winc-latex-sel.sock")

write_lock = threading.Lock()
state_lock = threading.Lock()
pending = {}
next_id = 1000
docs = {}  # document id -> {revision, text, path}

STOP = False


def read_message():
    length = None
    while True:
        line = sys.stdin.buffer.readline()
        if not line:
            return None
        line = line.strip()
        if not line:
            break
        name, _, value = line.partition(b":")
        if name.lower() == b"content-length":
            try:
                length = int(value)
            except ValueError:
                return None
    if length is None:
        return None
    data = sys.stdin.buffer.read(length)
    if not data:
        return None
    return json.loads(data)


def send_raw(obj):
    body = json.dumps(obj).encode()
    with write_lock:
        sys.stdout.buffer.write(b"Content-Length: %d\r\n\r\n" % len(body) + body)
        sys.stdout.buffer.flush()


def call_winc(method, params, timeout=2.0):
    global next_id
    with state_lock:
        next_id += 1
        req_id = next_id
        ev = threading.Event()
        pending[req_id] = {"ev": ev, "resp": None}
    send_raw({"jsonrpc": "2.0", "id": req_id, "method": method, "params": params})
    ev.wait(timeout)
    with state_lock:
        entry = pending.pop(req_id, None)
    if entry is None or entry["resp"] is None:
        return None
    return entry["resp"]


def apply_change(text, change):
    start = change.get("start", {})
    end = change.get("end", {})
    new_text = change.get("text", "")
    sl = start.get("line", 1) - 1
    sc = start.get("column", 1) - 1
    el = end.get("line", 1) - 1
    ec = end.get("column", 1) - 1
    lines = text.split("\n")
    sl = max(0, min(sl, len(lines) - 1))
    el = max(sl, min(el, len(lines) - 1))
    sc = max(0, min(sc, len(lines[sl])))
    ec = max(0, min(ec, len(lines[el])))
    prefix = lines[sl][:sc]
    suffix = lines[el][ec:]
    replaced = (prefix + new_text + suffix).split("\n")
    lines[sl:el + 1] = replaced
    return "\n".join(lines)


def handle_notification(method, params):
    if method == "winc/documentOpened":
        doc_id = params.get("document")
        if doc_id is not None:
            docs[doc_id] = {
                "revision": params.get("revision", 1),
                "text": params.get("text", ""),
                "path": params.get("path"),
            }
    elif method == "winc/documentChanged":
        doc_id = params.get("document")
        if doc_id in docs:
            entry = docs[doc_id]
            if "text" in params and params["text"] is not None:
                entry["text"] = params["text"]
            else:
                changes = params.get("changes") or params.get("edits") or []
                text = entry["text"]
                for ch in changes:
                    text = apply_change(text, ch)
                entry["text"] = text
            if "revision" in params:
                entry["revision"] = params["revision"]
    elif method == "winc/documentClosed":
        doc_id = params.get("document")
        docs.pop(doc_id, None)


def highlight_line(line, col):
    # Active document is the one switched to by --goto; fall back to tracked docs.
    resp = call_winc("winc/getEditor", {"text": True})
    result = (resp or {}).get("result")
    if not result or "document" not in result:
        return {"ok": False, "error": "no active editor document"}
    text = result.get("text", "")
    lines = text.split("\n")
    ln = max(1, min(int(line), len(lines)))
    line_text = lines[ln - 1].rstrip("\r")
    start = {"line": ln, "column": 1}
    end = {"line": ln, "column": max(1, len(line_text) + 1)}
    sel_resp = call_winc(
        "winc/setSelection",
        {
            "document": result["document"],
            "revision": result.get("revision", 1),
            "selections": [{"start": start, "end": end, "reversed": False}],
        },
    )
    applied = ((sel_resp or {}).get("result") or {}).get("applied")
    return {"ok": True, "applied": applied}


def socket_server():
    try:
        if os.path.exists(SOCK_PATH):
            os.unlink(SOCK_PATH)
        os.makedirs(os.path.dirname(SOCK_PATH), exist_ok=True)
        srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        srv.bind(SOCK_PATH)
        os.chmod(SOCK_PATH, 0o600)
        srv.listen(8)
        srv.settimeout(1.0)
    except Exception:
        return

    while not STOP:
        try:
            conn, _ = srv.accept()
        except socket.timeout:
            continue
        except Exception:
            break
        with conn:
            try:
                conn.settimeout(3.0)
                buf = b""
                while b"\n" not in buf and len(buf) < 65536:
                    chunk = conn.recv(4096)
                    if not chunk:
                        break
                    buf += chunk
                req = json.loads(buf.decode("utf-8").split("\n")[0])
                resp = highlight_line(int(req.get("line", 1)), int(req.get("col", 1)))
                conn.sendall((json.dumps(resp) + "\n").encode())
            except Exception as error:
                try:
                    conn.sendall((json.dumps({"ok": False, "error": str(error)}) + "\n").encode())
                except Exception:
                    pass
    try:
        srv.close()
    except Exception:
        pass
    try:
        if os.path.exists(SOCK_PATH):
            os.unlink(SOCK_PATH)
    except Exception:
        pass


def main():
    global STOP
    t = threading.Thread(target=socket_server, daemon=True)
    t.start()
    while True:
        try:
            message = read_message()
        except Exception:
            break
        if message is None:
            break
        method = message.get("method")
        if method is None and "id" in message:
            with state_lock:
                entry = pending.get(message["id"])
                if entry is not None:
                    entry["resp"] = message
                    entry["ev"].set()
            continue
        params = message.get("params") or {}
        if method == "winc/exit":
            break
        try:
            handle_notification(method, params)
        except Exception:
            pass
    STOP = True
    try:
        if os.path.exists(SOCK_PATH):
            os.unlink(SOCK_PATH)
    except Exception:
        pass


if __name__ == "__main__":
    main()
