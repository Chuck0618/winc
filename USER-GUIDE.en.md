# Winc LaTeX Plugin User Guide

This guide is for end users. It assumes Winc, Bun, `latexmk`, and a TeX distribution are already installed. If not, see the [README.md](README.md) system requirements first.

---

## Table of Contents

- [Install the Plugin](#install-the-plugin)
- [Open a Project](#open-a-project)
- [First Build](#first-build)
- [Choose a Viewer Mode](#choose-a-viewer-mode)
  - [inline: Winc Built-in Preview](#inline-winc-built-in-preview)
  - [evince: System Evince + Reverse Search](#evince-system-evince--reverse-search)
- [Daily Commands](#daily-commands)
- [Edit the Project Configuration](#edit-the-project-configuration)
- [Troubleshooting](#troubleshooting)
- [Uninstall the Plugin](#uninstall-the-plugin)

---

## Install the Plugin

> **Winc version and whole-line highlight**: the official Winc release works fully for building and jumping (reverse search falls back to `--goto` with no lag). For **whole-line selection highlight** on reverse search, install a custom Winc binary with `winc --highlight` together with its terminal helper **`winc-pty` in the same directory** (e.g. both in `/usr/local/bin/`, rather than overwriting package-managed `/usr/bin/winc` and `/usr/bin/winc-pty`), verify with `winc --help | grep -- --highlight`, and **restart Winc**. Full binary and source-build steps: [README.en.md — Installation](README.en.md#installation).

### 1. Copy the plugin into Winc's plugin directory

```bash
mkdir -p ~/.config/winc/plugins
cp -r /path/to/winc/plugins/latex ~/.config/winc/plugins/chuck.winc-latex
```

### 2. Verify the plugin manifest

```bash
winc plugin check ~/.config/winc/plugins/chuck.winc-latex
```

You should see `0 errors, 0 warnings`.

### 3. Enable it in Winc

Open Winc → **Settings → Plugins**, find `chuck.winc-latex`, and enable it. If the official `winc.latex` plugin is also present, disable `winc.latex` to avoid duplicate toolbar buttons and menus.

The first time you run a plugin command, Winc will ask for the `process` permission. Please approve it; the plugin needs this to start `latexmk`, the viewer, and the reverse-search bridge.

---

## Open a Project

**You must open a directory in Winc**, not a single `.tex` file. The plugin needs a project root to store `.winc/latex.json`.

Recommended project layout:

```
my-paper/
├── main.tex
├── refs.bib
├── figures/
└── .winc/          ← created automatically by the plugin
```

---

## First Build

1. Open any `.tex` file in Winc.
2. Press `Ctrl+Shift+P` to open the command palette.
3. Type and select **LaTeX: Build PDF**.
4. The plugin will:
   - Save all open documents.
   - Recursively find `.tex` files in the project and pick the most recently modified one as the root.
   - Create `.winc/latex.json` at the project root.
   - Run `latexmk` to build the PDF.
   - Open the PDF in the default viewer (`inline`) on success.

![inline mode flow](screenshots/latex-inline-flow.gif)

> After `.winc/latex.json` is created, the plugin will never modify it again. If the wrong root file was chosen, edit it manually.

---

## Choose a Viewer Mode

The plugin supports two PDF viewers, configured per project in `.winc/latex.json`:

```json
{
  "viewer": "inline"
}
```

or

```json
{
  "viewer": "evince"
}
```

### inline: Winc Built-in Preview

- No Evince or Python GI needed.
- On success, Winc opens the PDF in its built-in split preview.
- **Forward search**: In split mode, scrolling the source automatically scrolls the PDF preview to the matching location.
- **Reverse search**: Left-click text in the PDF preview and Winc jumps to the corresponding source line.

### evince: System Evince + Reverse Search

- Requires Linux + Evince + Python 3 (stdlib only, **no `python3-gi` needed**) + `gdbus` / `dbus-monitor`.
- On success, the plugin starts Evince to open the PDF and starts the reverse-search bridge on demand.
- **Reverse search**: Hold **Ctrl** and left-click text in Evince; Winc immediately jumps to the corresponding source line and selects/highlights the whole line on custom Winc builds with `--highlight` (official Winc falls back to caret jump).

![Evince reverse-search flow](screenshots/latex-evince-flow.gif)

> If nothing happens on click, check that the bridge is running by running **LaTeX: Enable Evince Reverse Search** from the command palette.
>
> When `viewer` is `evince`, the plugin starts the reverse-search bridge automatically before opening the PDF.

---

## Daily Commands

![Toolbar overview](screenshots/toolbar-overview.gif)

| Command | Action |
|---------|--------|
| **LaTeX: Build PDF** | Save, build, and open the PDF using the configured viewer. |
| **LaTeX: Watch and Rebuild** | Continuously watch files and rebuild on change. |
| **LaTeX: Clean Auxiliary Files** | Remove `.aux`, `.log`, `.synctex.gz`, etc., while keeping the PDF. |
| **LaTeX: Enable Evince Reverse Search** | Manually start the Evince reverse-search bridge. |
| **LaTeX: Disable Evince Reverse Search** | Safely stop the reverse-search bridge. |
| **LaTeX: Forward Search to PDF** | Jump from the current LaTeX cursor position to the PDF location (`evince` → Evince / `skim` → Skim / `sioyek` → Sioyek, `F8`). |
| **LaTeX: Initialize Project Config (.winc/latex.json)** | Create/check the config only, without compiling. Any LaTeX command also creates it when missing. |

The most commonly used command is **Build PDF**. Use **Watch and Rebuild** when writing a longer document for automatic refresh.

### GUI entry points at a glance

- **Toolbar buttons** (with `.tex` open): Build PDF, Watch and Rebuild, Forward Search to PDF (Linux and macOS).
- **Context menus** (file / tab / editor): Build PDF, Watch and Rebuild, Clean Auxiliary Files.
- **Command palette** (`Ctrl+Shift+P`): all commands in the table above.
- **Keybindings**: `F8` (Forward Search).
- **Plugin settings page** (Settings → Plugins → `chuck.winc-latex`): `engine`, `pdfViewer`, `bunPath`.

### Forward search shortcut

The default shortcut is **`F8`** (Linux and macOS, valid inside `.tex` files; on Mac media-key keyboards press `Fn+F8` or rebind). A **Forward Search to PDF** toolbar button is also available.

Place the cursor on the target line in a `.tex` file and press `F8`; Evince will jump to the corresponding PDF location.

If `F8` conflicts with another binding, change it in Winc settings → **Keybindings** by searching for **LaTeX: Forward Search to PDF**.


---

## Edit the Project Configuration

Example `.winc/latex.json`:

> Tip: this file supports `//` and `/* */` comments. The plugin strips them when reading and never rewrites the file.

```jsonc
{
  // Relative path to the main .tex file
  "root": "main.tex",

  // Engine: pdf / xelatex / lualatex
  "engine": "xelatex",

  // Relative path to the output PDF
  "pdf": "main.pdf",

  // Viewer: inline or evince
  "viewer": "inline",

  // Arguments passed to latexmk
  "args": [
    "-interaction=nonstopmode",
    "-file-line-error",
    "-synctex=1"
  ]
}
```

### Common Adjustments

| Scenario | Change |
|----------|--------|
| Need CJK or Unicode fonts | `"engine": "xelatex"` or `"lualatex"` |
| Want to use Evince (Linux) | `"viewer": "evince"` |
| Want to use Skim (macOS) | `"viewer": "skim"` (configure Skim reverse command `winc --highlight "%file:%line"`; see the `skim` section in README) |
| Want Sioyek (cross-platform) | `"viewer": "sioyek"` (configure `inverse_search_command` to call `winc --highlight "%1:%2"`; see the `sioyek` section in README) |
| Root file is not the newest `.tex` | Edit `"root"` and `"pdf"` |
| Need extra arguments | Append to `"args"`, e.g. `"-shell-escape"` |
| PDF output name differs | Edit `"pdf"` |

### Do Not

- Expect the plugin to auto-repair, auto-fill, or format this file.
- Delete `.winc/latex.json` and expect the previous root choice to be remembered; regeneration picks the newest `.tex` again.
- Change the plugin settings `engine` or `pdfViewer` and expect them to override an existing project config; those defaults only apply to projects that do **not** yet have `.winc/latex.json`.

---

## Troubleshooting

### 1. LaTeX commands are missing from the command palette

- Make sure the plugin is enabled (Settings → Plugins → `chuck.winc-latex`).
- Make sure a **project directory** is open, not a single file.
- Make sure the active editor is a `.tex` file (commands are gated by extension).

### 2. First build fails with "cannot find root file"

- The project needs at least one `.tex` file.
- If all `.tex` files live inside skipped directories (`.git`, `.winc`, `node_modules`, `dist`, `build`, `out`), the plugin cannot pick a candidate.

### 3. Build succeeds but PDF does not open

- Check that `"pdf"` in `.winc/latex.json` points to the correct file.
- For inline mode: ensure `pdftoppm` and `pdfinfo` (poppler-utils) are installed.
- For evince mode: ensure Evince is installed and that the plugin was granted the `process` permission.

### 4. Evince reverse search does nothing

1. Confirm `"viewer": "evince"` in `.winc/latex.json`.
2. Run **LaTeX: Enable Evince Reverse Search** from the command palette.
3. Check whether the bridge is running (script name is `evince_bridge.py`; it uses Python stdlib only and **does not require `python3-gi`**):

   ```bash
   pgrep -af evince_bridge.py
   ```

4. Check the log for `[jump]` entries and errors:

   ```bash
   tail -n 30 ~/.local/state/winc/evince-backsearch.log
   ```

5. If `[jump]` appears in the log but the line is not highlighted: run `winc --help | grep -- --highlight`. If unsupported, the plugin is intentionally falling back to `--goto`. If you just replaced the binary, close and reopen Winc so the new binary owns `winc-app.sock`. On KDE Wayland, install `kdotool` if window raising needs extra help.

### 5. `未找到终端组件` (terminal component not found) or `终端模块未启用` (terminal module disabled)

- **`未找到终端组件，请重新安装 Winc`**: Winc cannot find the terminal helper `winc-pty`. `helper_path()` only checks `WINC_PTY` or a file named `winc-pty` **in the same directory as the running `winc` executable** (it does not search `PATH` or `/usr/bin`). Also note Winc's Cargo `default-members` is only `crates/winc`, so a plain `cargo build --release` builds only `winc` and skips `winc-pty`. Common cause: copying only `winc` into `/usr/local/bin/`.
  - Fix: build both with `cargo build --release -p winc -p winc-pty` and place `target/release/winc-pty` at `/usr/local/bin/winc-pty` (beside `winc`). Close the errored terminal tab and open a new terminal (or click **Watch and Rebuild** again); usually no Winc restart needed.
- **`终端模块未启用，正在后台运行`**: this is not an error. `Watch and Rebuild` is declared to run in the built-in terminal, but the terminal module is disabled in Winc settings, so Winc runs it in the background automatically and shows this notice. Enable the terminal module in Winc settings if you want an interactive terminal tab.

---

### 6. Plugin reports "Bun not found"

- First confirm Bun is actually installed. Common locations:
  - `~/.bun/bin/bun` (official install default)
  - `/usr/bin/bun` (package-manager install)
  - `/opt/bun/bin/bun`
- In Winc settings, set the `chuck.winc-latex` `bunPath` to the actual absolute path, e.g. `/usr/bin/bun`.

### 7. Switching from inline to evince

Edit `.winc/latex.json`:

```json
{
  "viewer": "evince"
}
```

Then run **LaTeX: Build PDF** again.

### 8. Clean removed the PDF too

The plugin runs `latexmk -c`, which normally preserves the PDF. If the PDF was removed, check your `latexmkrc` or project-level `latexmk` configuration for overrides to the `-c` behavior.

---

## Uninstall the Plugin

```bash
rm -rf ~/.config/winc/plugins/chuck.winc-latex
```

Then restart Winc. The project-level `.winc/latex.json` files are not removed; keep or delete them manually as desired.

---

## Further Reading

- [README.md](README.md) — Repository overview and system requirements
- [LATEX-PLUGIN.md](LATEX-PLUGIN.md) — Plugin implementation details
- [LATEX.md](LATEX.md) — Deep dive into Winc's native LaTeX mechanisms
- [plugins/latex/README.md](plugins/latex/README.md) — Plugin's built-in English documentation
