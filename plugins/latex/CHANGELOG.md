# Changelog

## 1.10.0

- Add a fourth PDF viewer option `sioyek` (cross-platform: Linux / macOS / Windows). Build/Watch open the PDF with Sioyek (macOS: auto-detect `/Applications/sioyek.app/Contents/MacOS/sioyek`; other platforms: `sioyek` on the augmented PATH). Sioyek is single-instance: a running instance receives the command over IPC and reloads the PDF in place — no background bridge. Forward Search (`F8` / toolbar) runs Sioyek's native SyncTeX CLI `sioyek --forward-search-file <tex> --forward-search-line <line> [--forward-search-column <col>] <pdf>`, which opens the PDF automatically when not open yet; a missing binary exits 127 with a clear error. Reverse search needs no bridge: set `inverse_search_command` in `~/.config/sioyek/prefs_user.config` to `winc --highlight "%1:%2"` (`%1` file, `%2` line, `%3` column). Existing `inline`/`evince`/`skim` behavior is unchanged; `sioyek` never starts the Evince bridge.

## 1.9.1

- Fix `未找到「latexmk」` blocking command execution when Winc is launched from Dock / Finder (`open`): macOS gives GUI-launched apps `SHELL=/bin/sh`, so Winc's `requires` login-shell lookup queried `/bin/sh` and got a minimal PATH missing Homebrew (`/opt/homebrew/bin`). The `latexmk` entry is removed from host `requires` and the plugin helper now resolves `latexmk` itself (explicit `LATEX_PLUGIN_LATEXMK` override, augmented `PATH` including `/opt/homebrew/bin`, `/usr/local/bin` and `/Library/TeX/texbin`, then common fallback absolute paths) and invokes it by absolute path, returning a clear error (exit 127) only when truly absent. Verified in a simulated GUI environment (`PATH=/usr/bin:/bin`, `SHELL=/bin/sh`).

## 1.9.0

- Add a third PDF viewer option `skim` for macOS (Skim.app, SyncTeX): Build/Watch open the PDF in Skim (`open -a Skim`), and Forward Search (`forward-search` command, toolbar button, and `F8`) is now enabled on both `linux` and `macos` (manifest schema platform value `macos`), running Skim's bundled `displayline -r <line> <pdf> <tex>` when the project viewer is `skim`. Existing Linux `inline`/`evince` behavior is unchanged and `skim` never starts the Evince bridge.
- Forward-search command/button labels are now viewer-neutral (`LaTeX：正向搜索到 PDF` / `LaTeX: Forward Search to PDF`).
- Child processes (`latexmk`, `winc`, Skim helpers) inherit an augmented PATH that appends `/opt/homebrew/bin`, `/usr/local/bin`, and `/Library/TeX/texbin` if missing, so launching Winc from Dock/Finder on macOS still finds Homebrew TeX and a `/usr/local/bin/winc` wrapper.
- Reverse search on Skim needs no background bridge: Skim's native Custom TeX editor sync command calls `winc --highlight "%file:%line"`, which on a patched `--highlight` Winc jumps and highlights the whole target line.

## 1.8.3

- Documentation update: the custom `--highlight` patch is now based on the exact official **`v0.4.0` release tag** (`4b1a55ec`, branch `feat/highlight-on-v0.4.0`, commit `b3e2ce363`) instead of the `dev` branch. Official `v0.4.0` and `dev` use different `winc-pty` protocol versions (15 vs 17) and `dev` includes newer Git panel changes; using `v0.4.0` guarantees the UI, Git module, and terminal protocol match official Winc 0.4.0 exactly (verified on gmk with pixel-identical `AE=0` comparisons against pure official Winc, and official `winc-pty` alongside custom `winc`). Also document that Git sidebar/branch indicators appear only inside a git repository (`git.root` present), matching official behavior. Plugin code unchanged.

## 1.8.2

- Documentation fix: the custom Winc terminal helper `winc-pty` must be built and installed next to the `winc` binary (Winc's `default-members` only builds `crates/winc` with plain `cargo build --release`, and `helper_path` looks for `winc-pty` next to the running executable or via `WINC_PTY`). Update all custom-binary install/build commands and add FAQ entries distinguishing `未找到终端组件` (missing `winc-pty`) from `终端模块未启用，正在后台运行` (terminal module disabled, which runs plugin commands in the background normally). Plugin code unchanged.

## 1.8.1

- Documentation release: add complete installation guide covering official Winc versus `--highlight` custom Winc (pacman-safe `/usr/local/bin/winc`, source build on any glibc, restarting Winc to hand over `winc-app.sock`), clarify whole-line highlight and fallback in both Chinese and English READMEs, user guides, and bundled plugin READMEs, and fix stale permission, `Open/Jump to PDF` (`F9`), Python-GI troubleshooting, and command-name notes. Plugin code and behavior are unchanged from 1.8.0.

## 1.8.0

- Reverse search now calls `winc --highlight` when available to jump to and select (highlight) the target line, falling back to `winc --goto` on Winc versions without `--highlight`.
- Fix reverse-search bridge delaying each SyncSource jump until the next D-Bus signal arrives: completed signal blocks are now flushed immediately on the blank-line separator emitted by `dbus-monitor`.
- Remove fallback activation of unrelated Winc windows when window title matching fails.

## 1.7.1

- Revert back to declarative plugin host (Winc `>=0.3.978`) because Winc 0.4.0 `main` processes do not auto-start on document open without user interaction.
- Reverse search returns to cursor positioning (`winc --goto`) plus reliable Winc window focus on KDE.

## 1.7.0

- Switch plugin manifest to `type: "code"` (requires Winc `>=0.4.0`) while keeping all declarative commands/buttons unchanged.
- Add `scripts/main.py` background helper: reverse search now highlights (selects) the target line inside Winc via the official `winc/setSelection` API instead of OS-level keyboard simulation.
- New plugin permissions: `commands` (for `winc/setSelection`) and `file` (for `winc/getEditor`).

## 1.6.1

- Pass KDE environment variables (`KDE_SESSION_VERSION=6`, etc.) to `kdotool` so reverse-search window focusing works reliably on KDE Plasma 6.

## 1.6.1

- Remove the **Open/Jump to PDF** toolbar button, command, and `F9` shortcut (toolbar now has 3 buttons).
- Strengthen **Forward Search to Evince**: auto-build `.synctex.gz` if missing, auto-open PDF in Evince if not already open, and call `SyncView` to jump and highlight the cursor line.

## 1.6.1

- Add a comprehensive functional/GUI interface reference (buttons, menus, command palette, keybindings, plugin settings, project config) to both Chinese and English READMEs.

## 1.6.1

- Auto-create `.winc/latex.json` when missing on `open-pdf` and `forward` as well as `build`/`watch`/`clean`; they no longer fail with "config not found".
- Add a standalone command `LaTeX: Initialize Project Config (.winc/latex.json)` (`init-config`) for immediate config creation.

## 1.6.1

- Replace shell-based bridge parser with a Python standard-library bridge (`evince_bridge.py`) that still avoids `python3-gi`; uses `gdbus` for forward search and `dbus-monitor` (parsed via `os.read`) for reverse search.
- Fix reverse-search bridge not receiving signals due to stdout buffering and `nonlocal` state handling.

## 1.6.1

- Remove the `python3-gi` dependency: replace `evince_backsearch.py` with `evince_bridge.py`, using `gdbus` for forward search and `dbus-monitor` for reverse search.
- Forward search and reverse-search bridge now require only `gdbus` and `dbus-monitor` (GLib/dbus tools normally present with Evince).

## 1.6.1

- Use system Python (`/usr/bin/python3`) for the Evince bridge and forward search instead of `python3` from PATH, fixing `No module named 'gi'` when Winc's environment resolves to a Python without PyGObject.

## 1.6.1

- Add diagnostic logging to the Evince bridge startup failure message (executable, sys.path, PATH).

## 1.6.1

- Remove the Evince reverse-search toggle command/button; the bridge now starts automatically in `evince` mode.
- Add an **Open/Jump to PDF** toolbar button and default `F9` shortcut; forward search keeps `F8`.
- Fix forward search on newer PyGObject by using `Gio.DBusProxy.new_sync` instead of the removed `get_sync`.
- Reuse an already-running bridge even when its recorded script path differs from the current plugin directory.
- Focus the Winc window after Evince reverse search using `kdotool` (raise + demand attention + activate).
- Exit the bridge automatically when no Winc processes remain.

## 1.3.0

- Add per-project `viewer: "inline" | "evince"` and the `pdfViewer` default setting.
- Open Evince without waiting for the viewer's whole lifetime; inline behavior is unchanged.
- Bundle the Python/Gio SyncTeX bridge and manage it without desktop autostart.
- Add idempotent Evince start/stop commands with runtime locking and PID/script/start-time verification.
- Use independent process groups for Evince and the bridge, serialize concurrent lifecycle changes, and preserve startup diagnostics for missing GI or Winc.
- Reject invalid viewer values and preserve existing config bytes.
- Document configuration, security, migration, and troubleshooting in English and Simplified Chinese.

## 1.2.0

- Add project-level `.winc/latex.json` for the root file, engine, PDF path, and latexmk arguments.
- Create the config exclusively on first use without overwriting an existing file, choosing the newest modified `.tex` and preferring the current file on equal mtimes.
- Never modify an existing config, including malformed or incomplete configs.
- Move config preparation and process orchestration to a Bun helper; add the `bunPath` setting.
- Build, watch, and clean now share the configured root; build and watch open the configured PDF in Winc.

## 1.1.1

- Adopt the versioned plugin manifest and repository layout.

## 1.1.0

- Plugin toolbar buttons for Build PDF, which opens the PDF when the build succeeds, and Watch and
  Rebuild in `.tex` files.

## 1.0.0

- First release.
- Build PDF with latexmk, with errors shown in the editor and the PDF opened in Winc.
- Watch and Rebuild, and Clean Auxiliary Files.
- TeX engine setting: pdfLaTeX, XeLaTeX or LuaLaTeX.
- English and Simplified Chinese interface text.
