# Winc LaTeX Project-Config Plugin

[简体中文 README](README.md) · English

This repository contains the source code of the **project-config edition** of the LaTeX plugin for the [Winc editor](https://github.com/DEEIX-AI/Winc).

It extends the official `winc.latex` 1.1.1 plugin to version **1.6.1** and provides:

- Per-project `.winc/latex.json` configuration that is generated once and then treated as **read-only**.
- One-command `latexmk` build, watch, and clean operations.
- Per-project PDF reader selection:
  - `inline`: Winc's built-in split preview with SyncTeX forward/reverse navigation.
  - `evince`: System Evince viewer with Ctrl+Click reverse search back to Winc and whole-line highlight (when Winc supports `winc --highlight`; otherwise caret jump).
- Plugin-managed, on-demand Evince reverse-search bridge — **no desktop autostart required**.
- Simplified Chinese and English UI strings, comprehensive tests, and real-environment validation.

> If you just want to download and use the plugin, read the [User Guide](USER-GUIDE.en.md).  
> For implementation details, read [LATEX-PLUGIN.md](LATEX-PLUGIN.md).

---

## Table of Contents

- [Feature Overview](#feature-overview)
- [System Requirements](#system-requirements)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Project Configuration `.winc/latex.json`](#project-configuration-winclatexjson)
- [Two Viewer Modes](#two-viewer-modes)
- [Evince Reverse Search](#evince-reverse-search)
- [Optional: `.winc/run.json` Manual Build Template](#optional-wincrunjson-manual-build-template)
- [Directory Layout](#directory-layout)
- [Development and Tests](#development-and-tests)
- [Migration Notes](#migration-notes)
- [Repository and Sync](#repository-and-sync)
- [License](#license)

---

## Feature Overview

| Feature | Description |
|---------|-------------|
| **Per-project configuration** | Each LaTeX project has its own `.winc/latex.json` with root, engine, PDF path, viewer, and `latexmk` arguments. |
| **First-run auto-generation** | The first run of any LaTeX command creates `.winc/latex.json` if missing. |
| **Read-only config guarantee** | An existing `.winc/latex.json` is never overwritten, repaired, formatted, or migrated; missing fields only get in-memory defaults. |
| **Build PDF** | Save all documents → run `latexmk` → open the PDF in the configured viewer on success. |
| **Watch and Rebuild** | Run `latexmk -pvc -view=none` in Winc's built-in terminal and open the PDF once it becomes valid and stable (requires `winc-pty` beside the `winc` binary; if the terminal module is disabled in Winc settings, it falls back to running in the background). |
| **Clean Auxiliary Files** | Run `latexmk -c` while preserving the PDF. |
| **Forward Search to PDF** | Jump from `.tex` cursor to the configured PDF viewer (`evince` on Linux / `skim` or `sioyek` on macOS, `F8`). |
| **Evince reverse search** | Auto-starts in evince mode; `Ctrl+click` in Evince jumps back to Winc immediately and highlights the whole line on Winc builds with `--highlight` (falls back to `--goto` caret jump otherwise). |
| **Bilingual UI** | Simplified Chinese and English interface strings. |

## GUI Interface Reference

### 1. Toolbar Buttons (shown when a `.tex` file is open)

| Button | Command ID | Action | Shortcut |
|--------|------------|--------|----------|
| Build PDF | `chuck.winc-latex.build-pdf` | Build and open PDF | — |
| Watch and Rebuild | `chuck.winc-latex.watch` | Watch and rebuild | — |
| Forward Search to PDF | `chuck.winc-latex.forward-search` | Source → PDF viewer (Linux / macOS) | `F8` |

### 2. Context Menus (file / tab / editor)

- Build PDF
- Watch and Rebuild
- Clean Auxiliary Files

### 3. Command Palette (`Ctrl+Shift+P`)

All commands are searchable from the palette, including:
- Build PDF / Watch and Rebuild / Clean Auxiliary Files
- Enable Evince Reverse Search / Disable Evince Reverse Search
- Forward Search to Evince
- Initialize Project Config (.winc/latex.json)

### 4. Plugin Settings Page (Settings → Plugins → chuck.winc-latex)

| Setting Key | Label | Options | Default |
|-------------|-------|---------|---------|
| `engine` | TeX engine | `pdf` / `xelatex` / `lualatex` | `pdf` |
| `pdfViewer` | PDF viewer | `inline` / `evince` / `skim` / `sioyek` | `inline` |
| `bunPath` | Bun path | File path | `~/.bun/bin/bun` |

### 5. Keybindings

- `F8` → Forward Search to PDF (Linux / macOS + `.tex`; on macOS press `Fn+F8` for media-key keyboards or rebind)

---

## System Requirements

### Required

| Dependency | Version / Notes | Purpose |
|------------|-----------------|---------|
| [Winc](https://github.com/DEEIX-AI/Winc) | ≥ 0.3.978 | Loads the declarative plugin manifest. |
| [Bun](https://bun.sh/) | ≥ 1.5 | Runs the plugin helper scripts. |
| `latexmk` | Any version | Drives the build; the actual engine is configured per project. |
| TeX distribution | Includes at least one of `pdflatex`, `xelatex`, `lualatex` | Provides the typesetting engine. |

### Optional by Viewer Mode

| Dependency | inline | evince | Notes |
|------------|--------|--------|-------|
| `pdftoppm`, `pdfinfo` (poppler-utils) | Yes | No | Winc uses these on Linux to render the built-in preview. |
| Evince | No | Yes | External PDF viewer. |
| Python 3 (stdlib only, **no `python3-gi` needed**) | No | Yes | Listens to Evince `SyncSource` and runs `winc --highlight` first (fallback `winc --goto`). |
| `gdbus`, `dbus-monitor` (GLib/dbus tools) | No | Yes | Forward search calls `SyncView`; reverse bridge monitors D-Bus signals. |
| `kdotool` (KDE Plasma only) | No | Recommended | Helps raise the matching Winc window on KDE Wayland after reverse search. |

### Quick Check

```bash
# Winc version
winc --version

# Bun version (may also be /usr/bin/bun, etc.)
bun --version
# or ~/.bun/bin/bun --version
# or /usr/bin/bun --version

# Build tools
which latexmk && which pdflatex

# inline mode needs
which pdftoppm

# evince mode needs (no python3-gi required)
which evince
which gdbus
which dbus-monitor
```

---

## Installation

### 0. Prepare Winc: Official build works; `--highlight` custom build enables whole-line selection

The plugin manifest requires Winc `>=0.3.978` and is declarative (it requests **only `process` permission**). The Winc binary determines reverse-search behavior:

| Winc build | Build / 3 toolbar buttons / forward search `F8` | Immediate reverse jump | Whole-line selection highlight |
|------------|-----------------------------------------------|------------------------|-------------------------------|
| Official Winc (website / GitHub Releases) | ✅ | ✅ (falls back to `winc --goto`) | ❌ (caret jump only) |
| Custom Winc with `--highlight` | ✅ | ✅ | ✅ |

The bridge probes automatically: it tries `winc --highlight` first and falls back to `winc --goto` on Winc builds without it, with **no plugin setting to toggle**. If official Winc later adds `--highlight` natively, switching back to official Winc enables whole-line highlight automatically.

To get whole-line highlight on a new Linux x86_64 machine, use either option below:

1. **Copy the prebuilt binary (fastest)**: requires glibc ≥ 2.44 on the target machine (check with `ldd --version | head -1`; the binary links only against `libc/libm/libgcc_s`). It lives at `/home/fx0618/GitDir/Winc/target/release/winc` on the maintainer's primary machine, and the patch is `feat-highlight-cli.patch` in the `winc-highlight` archive repository.
   - Install official Winc normally first (for icons and `.desktop` launchers), then install the custom binary to **`/usr/local/bin/winc`**:
     ```bash
     # Copy BOTH binaries from the primary machine (<IP> = real LAN IP; avoid SSH aliases pointing to 127.0.0.1)
     scp fx0618@<PRIMARY_IP>:/home/fx0618/GitDir/Winc/target/release/winc /tmp/winc
     scp fx0618@<PRIMARY_IP>:/home/fx0618/GitDir/Winc/target/release/winc-pty /tmp/winc-pty
     sudo install -m 755 /tmp/winc /usr/local/bin/winc
     sudo install -m 755 /tmp/winc-pty /usr/local/bin/winc-pty
     ```
   - **`winc` and `winc-pty` must sit in the same directory**: Winc's built-in terminal runs a separate helper binary `winc-pty`. At startup `helper_path()` checks only `WINC_PTY` env var or `winc-pty` next to the running executable — it does **not** search `PATH`. Installing only `winc` without `winc-pty` next to it causes `未找到终端组件` (terminal component not found) when opening a terminal or running `Watch`.
   - **Do not overwrite `/usr/bin/winc` or `/usr/bin/winc-pty`**: on Arch/pacman systems they belong to the `winc` package and are replaced on `pacman -Syu`. `/usr/local/bin/` is upgrade-safe and takes `PATH` precedence.
2. **Build from source on the new machine (any glibc)**: requires Rust (`cargo`/`rustc` ≥ 1.91).
   ```bash
   git clone https://github.com/DEEIX-AI/Winc.git
   cd Winc
   git checkout v0.4.0             # exact official v0.4.0 release tag (not dev)
   git apply /path/to/feat-highlight-cli.patch
   # NOTE: default-members only builds crates/winc; plain `cargo build --release` skips winc-pty!
   cargo build --release -p winc -p winc-pty -j "$(nproc)"
   sudo install -m 755 target/release/winc /usr/local/bin/winc
   sudo install -m 755 target/release/winc-pty /usr/local/bin/winc-pty
   ```
   You can also clone branch `feat/highlight-on-v0.4.0` (commit `b3e2ce363`) from the maintainer's local bare repository `/home/git/Winc` (referenced via SSH alias `Git` on that machine — use the primary machine's real IP/hostname instead of `127.0.0.1` from another machine).
   - **Why the base is pinned to the `v0.4.0` tag rather than `dev`**: `dev` uses `winc-pty` protocol version 17 whereas official `0.4.0` uses **15**, and `dev` contains unreleased Git UI changes. Basing on `v0.4.0` guarantees identical Git UI, menus, and terminal protocol to official 0.4.0 (verified with `AE=0` pixel-identical comparisons against pure official Winc in both git and non-git folders).
   - **"Git tools disappeared" note**: Winc shows the sidebar commit segment only when `git.root.is_some()` (the opened folder is inside a git repository) and the status-bar branch name when a branch `HEAD` exists. Opening a non-git folder (e.g. a LaTeX folder without `.git`) hides them **in official Winc too**; open a git repository folder to restore them.

Verify after installation:
```bash
hash -r
which winc                        # must resolve to your custom binary (typically /usr/local/bin/winc)
winc --help | grep -- --highlight # confirms --highlight support
```
**Close and reopen all already-running Winc windows after replacing the binary**: an older Winc process still running in memory keeps the single-instance socket `winc-app.sock`, which makes forwarded requests fall back to plain jumps without highlight. Restarting hands the socket to the new binary.

### 1. Clone the repository

```bash
git clone https://github.com/Chuck0618/winc.git
cd winc
```

### 2. Install the plugin into Winc

Copy `plugins/latex/` into the Winc plugins directory:

```bash
mkdir -p ~/.config/winc/plugins
cp -r plugins/latex ~/.config/winc/plugins/chuck.winc-latex
```

### 3. Verify the plugin

```bash
winc plugin check ~/.config/winc/plugins/chuck.winc-latex
```

Expected output:

```
0 errors, 0 warnings
```

### 4. Configure the Bun path if needed

If Bun is not at the default path `~/.bun/bin/bun`, specify its actual path in `~/.config/winc/config.json`:

```json
{
  "plugins": {
    "settings": {
      "chuck.winc-latex": {
        "bunPath": "/usr/bin/bun"
      }
    }
  }
}
```

> `bunPath` accepts any absolute path, such as `/usr/bin/bun`, `/opt/bun/bin/bun`, or `/home/gmk/.bun/bin/bun`. Winc also expands `~/`, so `~/.bun/bin/bun` works on most Linux systems.

### 5. Enable the plugin

Open Winc → **Settings → Plugins** and make sure `chuck.winc-latex` is enabled.
The first time you run a plugin command, Winc will ask for the `process` permission; please approve it. The plugin needs this permission to start `latexmk`, `winc`, Evince, and the Python bridge.

---

## Quick Start

1. **Open a LaTeX project directory in Winc** (a directory, not a single file).
2. Open any `.tex` file, press `Ctrl+Shift+P` to open the command palette, and run **LaTeX: Build PDF**.
3. The plugin creates `.winc/latex.json` at the project root and then runs `latexmk`.
4. After a successful build, the PDF opens in the configured viewer; the default is `inline`.

### Getting-started GIFs

Recorded on `gmk` with Winc 0.3.1030 + plugin 1.6.1:

**inline mode**

![LaTeX inline flow](screenshots/latex-inline-flow.gif)

**evince mode**

![LaTeX Evince reverse-search flow](screenshots/latex-evince-flow.gif)

---


> Note: declarative plugins have no "on project open" hook. This plugin creates `.winc/latex.json` automatically on first use of **Build PDF** or **Forward Search**. You can also run **LaTeX: Initialize Project Config (.winc/latex.json)** from the command palette to create it immediately.

## Project Configuration `.winc/latex.json`

After the first LaTeX command, the following file appears at the project root:

> Tip: this file supports `//` line and `/* */` block comments. The plugin strips them when reading and **never** rewrites the file, so you can annotate it freely.

```jsonc
// .winc/latex.json — chuck.winc-latex project configuration
{
  // Relative path to the main .tex file
  "version": 1,
  "root": "path/to/main.tex",

  // Build engine: pdf | xelatex | lualatex
  "engine": "pdf",

  // Relative path to the output PDF
  "pdf": "path/to/main.pdf",

  // Viewer: inline | evince
  "viewer": "inline",

  // Arguments passed to latexmk
  "args": [
    "-interaction=nonstopmode",
    "-file-line-error",
    "-synctex=1"
  ]
}
```

### Field Reference

| Field | Required | Description |
|-------|----------|-------------|
| `version` | Yes | Currently fixed at `1`. |
| `root` | Yes | Project-relative path to the main `.tex` file. |
| `engine` | No | `pdf`, `xelatex`, or `lualatex`; falls back to the plugin default. |
| `pdf` | No | Project-relative PDF path; derived from `root` if omitted. |
| `viewer` | No | `inline`, `evince`, `skim`, or `sioyek`; omitted values use the plugin `pdfViewer` default **in memory only**, without backfilling the file. |
| `args` | No | String array passed to `latexmk` for `build`/`watch`; clean ignores this field. |

### How the Root File Is Selected on First Creation

The plugin recursively searches the project for `.tex` files, skipping `.git`, `.winc`, `node_modules`, `dist`, `build`, `out`, and symbolic links:

1. Pick the **most recently modified** file.
2. On equal modification times, prefer the currently open `.tex`.
3. Still tied? Use lexical order of the project-relative path.

If the wrong root is chosen, edit `.winc/latex.json` directly and adjust `pdf`; the plugin will never overwrite the file afterwards.

### Important: Read-Only Config

- An existing `.winc/latex.json` is never overwritten, formatted, repaired, or migrated by running the plugin.
- Later changes to plugin settings `engine` or `pdfViewer` only affect projects without a config, or provide in-memory defaults for explicitly missing fields.
- Invalid configs produce errors rather than automatic fixes.

---

## Two Viewer Modes

### inline (default)

- On success, Winc opens the PDF in its built-in preview.
- **Forward**: In split mode, scrolling the source automatically scrolls the PDF preview to match.
- **Reverse**: Left-click in the PDF preview jumps back to the corresponding source line.
- No Evince required; no background bridge is started.

### evince

- On success, the plugin ensures the reverse-search bridge is running, then starts system Evince to open the PDF.
- Hold **Ctrl + left-click** in Evince to jump immediately back to the matching Winc source line (whole-line selection highlight when Winc supports `--highlight`, otherwise caret jump).
- The bridge is singleton; repeated builds do not start additional instances.
- Switch by changing `"viewer"` to `"evince"` in `.winc/latex.json`, or set the plugin `pdfViewer` default to `evince` (only affects new configs).

### skim (native Skim on macOS, forward + reverse SyncTeX)

- Requires macOS, [Skim](https://skim-app.sourceforge.io/) (e.g. `/Applications/Skim.app`), `bun` (default `~/.bun/bin/bun`, configurable via `bunPath`), and a `latexmk` TeX distribution.
- Set `"viewer": "skim"` in `.winc/latex.json` (or set plugin `pdfViewer` default to `skim` for new configs).
- **Build / Watch**: opens the built PDF via `open -a Skim`. Skim automatically reloads changed PDFs on disk in place — **no background bridge, no D-Bus, no Python helper daemon**.
- **Forward search (source → PDF)**: press `F8` (`Fn+F8` on Mac media-key keyboards unless you rebind it in Settings → Keybindings) or click **Forward Search to PDF**. The plugin runs Skim's `displayline -r <line> <pdf> <tex>` to jump to and select the line. The plugin appends `/opt/homebrew/bin`, `/usr/local/bin`, and `/Library/TeX/texbin` to child PATH so `latexmk`/`winc` are found even when Winc is launched from Dock/Finder.
- **Reverse search (Skim PDF → Winc source)**: Skim natively executes a custom command on reverse search. Open **Skim → Settings → Sync**, choose **Custom** as the preset, and set:
  - **Command**: `/Applications/winc.app/Contents/MacOS/winc` (use a Winc build that supports `--highlight` for whole-line highlight)
  - **Arguments**: `--highlight "%file:%line"`
  - Equivalent `defaults write` commands (restart Skim once afterwards):
    ```bash
    defaults write net.sourceforge.skim-app.skim SKTeXEditorPreset -string ""
    defaults write net.sourceforge.skim-app.skim SKTeXEditorCommand -string "/Applications/winc.app/Contents/MacOS/winc"
    defaults write net.sourceforge.skim-app.skim SKTeXEditorArguments -string '--highlight "%file:%line"'
    ```
- Use Skim's own configured reverse-click gesture (typically **Shift+Command+click**). Skim then runs `winc --highlight <file>:<line>` per click, forwarding to your running `--highlight`-patched Winc instance so it raises the `.tex` editor and highlights the entire line. Official unpatched Winc without `--highlight` is not compatible with this Skim command preset.

### sioyek (cross-platform Sioyek, forward + reverse SyncTeX)

- Works on Linux / macOS / Windows. On macOS the plugin auto-detects `/Applications/sioyek.app`; elsewhere it looks up `sioyek` on PATH (common install dirs are appended to child PATH). Requires [Sioyek](https://sioyek.info/), `bun` (default `~/.bun/bin/bun`, configurable via `bunPath`), and a `latexmk` TeX distribution.
- Set `"viewer": "sioyek"` in `.winc/latex.json` (or set plugin `pdfViewer` default to `sioyek` for new configs).
- **Build / Watch**: opens the built PDF with Sioyek. Sioyek is single-instance: when already running, the new process forwards the command over IPC and exits, and the running instance opens/reloads the PDF in place — no background bridge.
- **Forward search (source → PDF)**: press `F8` or click **Forward Search to PDF**. The plugin runs Sioyek's native SyncTeX CLI `sioyek --forward-search-file <tex> --forward-search-line <line> <pdf>`; Sioyek opens the PDF automatically when it is not open yet.
- **Reverse search (Sioyek PDF → Winc source)**: Sioyek natively runs `inverse_search_command`. Add to `~/.config/sioyek/prefs_user.config` (the user config dir on macOS and Linux):
  ```
  inverse_search_command /Applications/winc.app/Contents/MacOS/winc --highlight "%1:%2"
  ```
  `%1` is the file, `%2` the line, `%3` the column. The default reverse gesture is `F4` (toggle synctex mode) then **right-click** the PDF; you can also bind `synctex_under_cursor <key>` in `~/.config/sioyek/keys_user.config` or set `control_click_command synctex_under_cursor` in prefs_user.config for a Ctrl+click reverse jump. The running `--highlight`-patched Winc then raises the `.tex` and highlights the whole line.

---


## Evince Reverse Search

When `viewer` is `evince`, the plugin manages the bridge automatically; you can also control it manually:

| Command | Action |
|---------|--------|
| **LaTeX: Enable Evince Reverse Search** | Manually start or reuse the singleton bridge. |
| **LaTeX: Disable Evince Reverse Search** | Stop the bridge after verifying PID, script realpath, and process start time. |

> Note: when `viewer` is `evince`, the plugin **automatically** starts the reverse-search bridge before opening the PDF. The explicit start/stop commands are only for manual intervention.

### Forward Search (Source → Evince PDF)

In `evince` mode, press **`F8`** to jump from the current cursor position in the LaTeX source to the matching location in the Evince PDF. The toolbar also exposes a **Forward Search to PDF** button, and the command is available from `Ctrl+Shift+P`.

![Forward search to Evince demo](screenshots/forward-search-demo.gif)

The command:

1. Reads `.winc/latex.json` to find the project PDF.
2. Calls Evince's `SyncView` method over D-Bus.
3. Works with both Evince 49+ `org.gnome.Evince.Daemon` and the older `org.gnome.evince.Daemon`.

If `F8` conflicts with another shortcut, change it in Winc settings → **Keybindings**.


### How the Bridge Works

- Python script `plugins/latex/scripts/evince_bridge.py` (Python stdlib only, no `python3-gi`) listens to the Evince/Atril D-Bus `SyncSource` signal via `dbus-monitor`.
- Signal blocks are flushed immediately on the blank-line separator emitted by `dbus-monitor`, so jumps never wait for the next signal.
- On signal, it runs `winc --highlight file:line:col` to select and highlight the whole target line, falling back to `winc --goto` on Winc binaries without `--highlight`.
- The bridge holds a file lock at `$XDG_RUNTIME_DIR/winc-latex-evince-bridge.lock` to ensure one listener per user session.
- Metadata records PID, script realpath, and `/proc` start time; the `Disable` command only kills processes that pass identity verification.
- Logs default to `~/.local/state/winc/evince-backsearch.log`.

For more implementation details, see [LATEX-PLUGIN.md](LATEX-PLUGIN.md).

---

## Optional: `.winc/run.json` Manual Build Template

If you prefer not to use the plugin, or need fully custom commands, this repository provides `run.json.example`:

```bash
mkdir -p .winc && cp /path/to/winc/run.json.example .winc/run.json
```

Then trigger it from the Winc command palette via **Run Configuration**.

The template includes:

- `latexmk` builds (pdf / xelatex / lualatex)
- `-pvc` continuous watch
- `xdg-open` to view the PDF
- `texcount` word count
- `latexmk -c` / `-C` cleanup

> This uses Winc's native run-configuration mechanism and runs in parallel with the plugin's `build/watch/clean`.
> Winc's built-in preview builds in a cache directory; `run.json` builds inside the project directory, producing `main.pdf`+`main.synctex.gz`.
> See [LATEX.md](LATEX.md) for a detailed comparison of the three build paths.

---

## Directory Layout

```
winc/
├── README.md                 # This file (Chinese main README)
├── README.en.md              # English README
├── USER-GUIDE.md             # Chinese user guide
├── USER-GUIDE.en.md          # English user guide
├── LATEX.md                  # Deep dive into Winc's native LaTeX mechanisms
├── LATEX-PLUGIN.md           # Implementation notes for this project-config plugin
├── plugins/latex/            # Plugin 1.6.1 full source
│   ├── plugin.json           # Declarative manifest
│   ├── scripts/              # Bun/TypeScript helpers
│   ├── scripts/evince_bridge.py      # Evince reverse-search bridge (Python stdlib, no python3-gi))
│   ├── locales/              # Chinese/English UI strings
│   ├── README.md             # Plugin English docs
│   ├── README.zh-CN.md       # Plugin Chinese docs
│   └── CHANGELOG.md          # Version history
├── tests/                    # Bun tests (50 cases)
├── screenshots/              # Validation screenshots and GIFs
├── run.json.example          # Winc run-configuration template
└── config.json.example       # Winc settings example
```

---

## Development and Tests

```bash
cd /path/to/winc
bun test
# If bun is not on PATH, use the full path, e.g. /usr/bin/bun test
```

Current status: **50 pass, 0 fail, 191 assertions**.

Test coverage includes:

- Project config generation, defaults, overrides, and byte preservation
- inline / evince viewer routing
- Evince bridge singleton, concurrency, identity verification, and disable
- Manifest fields and versioning
- inline still works when Evince is completely absent from PATH

---

## Migration Notes

### From the Old Standalone Bridge

This repository previously shipped standalone bridge scripts such as `bin/winc-evince-backsearch`, `install.sh`, and `autostart/*.desktop`. Those have been moved out to a separate `winc-evince-legacy/` directory and are no longer tracked here.

- If you previously installed the desktop-autostart bridge via `install.sh`:
  1. Disable and remove the old autostart entry.
  2. Use plugin 1.6.1's `evince` mode; the bridge is managed on demand by the plugin.
- New users do not need to know about the old bridge; just install the plugin.

### From the Official 1.1.1 Plugin

- The official `winc.latex` 1.1.1 calls `latexmk` directly with fixed commands and has no per-project config.
- This version keeps the same command IDs (`build-pdf`, `watch`, `clean`), so existing toolbar buttons and menus keep working.
- The first run generates `.winc/latex.json`; subsequent runs follow the project config.

---

## Repository and Sync

This repository is maintained against two remotes:

- Local Git bare repository (`origin`): `Git:/home/git/winc-latex-plugin` (local working copy `/home/fx0618/GitDir/winc-latex-plugin`)
- GitHub: [https://github.com/Chuck0618/winc.git](https://github.com/Chuck0618/winc)

Feature commits and documentation updates are pushed to both remotes.

---

## License

- Plugin source code (`plugins/latex/`) is under the **MIT** license; see `plugins/latex/LICENSE`.
- Other documentation and scripts in this repository are provided without a separate license statement; use them according to repository convention.
