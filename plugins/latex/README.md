# LaTeX

[简体中文](README.zh-CN.md) · English

Build the LaTeX entry point configured by a project's `.winc/latex.json`, read the PDF in Winc inline or in Evince, watch for rebuilds, clean auxiliary files, and use Evince reverse search without desktop autostart.

## Requirements

- Winc `0.3.978` or later.
- Bun `1.5` or later. The `bunPath` setting defaults to `~/.bun/bin/bun` (Winc expands `~/`) and also accepts any absolute path such as `/usr/bin/bun`, `/opt/bun/bin/bun`, or `/home/gmk/.bun/bin/bun`.
- `latexmk` and a TeX distribution containing the selected engine.
- Evince mode additionally requires Linux, Evince, Python 3, and Python GI/Gio. Inline mode needs none of these and starts no background bridge.

The Bun helper starts `latexmk`, `winc`, Evince, and the bundled Python reverse-search bridge as configured. Install and run only copies of this plugin whose source you trust.

## Project configuration

With a project folder open, the first LaTeX command creates `.winc/latex.json`. This file supports `//` and `/* */` comments; the plugin strips them when reading and never rewrites the existing file.

```json
{
  "version": 1,
  "root": "path/to/main.tex",
  "engine": "pdf",
  "pdf": "path/to/main.pdf",
  "viewer": "inline",
  "args": [
    "-interaction=nonstopmode",
    "-file-line-error",
    "-synctex=1"
  ]
}
```

On first creation, the plugin recursively finds `.tex` files and chooses the one with the **latest modification time** as `root`. It prefers the currently open `.tex` on equal mtimes, then uses relative-path lexical order. Initial `engine` and `viewer` come from the `engine` and `pdfViewer` plugin settings, and `pdf` defaults to `root` with a `.pdf` extension. Set `viewer` to `evince` for Evince and reverse search.

The scan skips `.git`, `.winc`, `node_modules`, `dist`, `build`, `out`, and symbolic links. It creates no config when the project has no `.tex` or no project folder is open.

**An existing `.winc/latex.json` is never modified by running the plugin.** It is not formatted, repaired, backfilled, or migrated; invalid content only produces an error. Changing the default engine later does not overwrite a project config.

| Field | Meaning |
| ---- | ---- |
| `root` | Required project-relative path to the main `.tex` file. |
| `engine` | `pdf`, `xelatex`, or `lualatex`. |
| `pdf` | Project-relative PDF path; derived from `root` when omitted. |
| `viewer` | `inline`, `evince`, `skim`, or `sioyek`; an omitted value uses the plugin default in memory without backfilling. |
| `args` | String arguments passed to latexmk by build/watch; the defaults above are used when omitted. Clean does not read this field. |
| `version` | Currently fixed at `1`. |

## Commands

| Command | Behavior |
| ---- | ---- |
| LaTeX: Build PDF | Saves all documents, builds in the root file's directory, and opens an existing, complete PDF in the configured Winc inline or Evince viewer after success. |
| LaTeX: Watch and Rebuild | Saves all documents and runs `-pvc -view=none`; opens an existing valid PDF in the configured viewer immediately, or waits for a newly generated PDF to be complete and stable. |
| LaTeX: Clean Auxiliary Files | Runs `latexmk -c` in the root file's directory, preserving the PDF. |
| LaTeX: Enable Evince Reverse Search | Manually starts or reuses the plugin-managed singleton bridge without creating a project config. |
| LaTeX: Disable Evince Reverse Search | Verifies PID, script realpath and start identity before stopping the plugin bridge, without creating a project config. |
| LaTeX: Forward Search to PDF | Calls Evince `SyncView` for `evince` (Linux), Skim `displayline` for `skim` (macOS), or Sioyek's SyncTeX CLI for `sioyek` (all platforms). Toolbar button + `F8` (use `Fn+F8` or rebind on macOS media-key keyboards). |
| LaTeX: Initialize Project Config (.winc/latex.json) | Create/check `.winc/latex.json` without compiling. Any LaTeX command also creates it when missing. |

## GUI interface

| Entry | Contents |
| ---- | ---- |
| Toolbar buttons (with `.tex` open) | Build PDF, Watch and Rebuild, Forward Search to PDF (`F8`, Linux/macOS) |
| Context menus (file / tab / editor) | Build PDF, Watch and Rebuild, Clean Auxiliary Files |
| Command palette (`Ctrl+Shift+P`) | All commands above |
| Plugin settings page | `engine` (default engine), `pdfViewer` (default viewer), `bunPath` (Bun path) |

Evince mode starts the bridge automatically before opening the PDF, so no desktop autostart is needed. The bridge remains until the disable command or logout; repeated builds do not create duplicates. Inline mode never starts it. Start/stop do not require a current TeX file. On `Ctrl+click` reverse search, the bridge runs `winc --highlight` to select and highlight the whole target line (falling back to `winc --goto` on Winc builds without `--highlight`).

With `-file-line-error`, output such as `./main.tex:12: Undefined control sequence.` becomes an editor diagnostic or a terminal link.


## Reverse-Search Highlight and Winc Version

- Requires Winc `>=0.3.978` with `process` permission only. If the official `winc.latex` plugin is also installed, enable only this plugin in Settings to avoid duplicate menus.
- Reverse search calls `winc --highlight` to select and highlight the whole target line, falling back to `winc --goto` (caret jump only) on official Winc builds without `--highlight`. Forward search (`F8`) and Build/Watch behave identically on both binaries.
- Official Winc 0.4.0 does not ship `--highlight` yet. For whole-line highlight, install the custom binary with `--highlight` (recommended at `/usr/local/bin/winc` rather than overwriting package-managed `/usr/bin/winc`) and **restart Winc** so it owns `winc-app.sock`. Verify with `winc --help | grep -- --highlight`. If you see `未找到终端组件` (terminal component not found), `winc-pty` is missing next to the custom `winc` binary (`helper_path` checks only the executable's directory or `WINC_PTY`; also `cargo build --release` alone builds only `winc` due to `default-members` — use `-p winc -p winc-pty`) — place a matching `winc-pty` beside `winc`. `Watch and Rebuild` runs in Winc's built-in terminal; if the terminal module is disabled in Winc settings, Winc prints `终端模块未启用，正在后台运行` and runs it in the background automatically.


## macOS Skim Mode (`viewer` = `"skim"`)

- Set `"viewer": "skim"` in `.winc/latex.json`. Build/Watch open the PDF with `open -a Skim` (Skim reloads changed files automatically) — **no background bridge or D-Bus is started**. Child processes get `/opt/homebrew/bin`, `/usr/local/bin`, and `/Library/TeX/texbin` appended to PATH so `latexmk` works even when Winc is launched from Dock/Finder.
- Forward search (`F8` / toolbar button) runs Skim's `displayline -r <line> <pdf> <tex>`.
- Reverse search is handled natively by Skim: in **Skim → Settings → Sync**, set Preset to **Custom**, Command to `/Applications/winc.app/Contents/MacOS/winc` (a `--highlight`-patched Winc), and Arguments to `--highlight "%file:%line"`. Alternatively run:
  ```bash
  defaults write net.sourceforge.skim-app.skim SKTeXEditorPreset -string ""
  defaults write net.sourceforge.skim-app.skim SKTeXEditorCommand -string "/Applications/winc.app/Contents/MacOS/winc"
  defaults write net.sourceforge.skim-app.skim SKTeXEditorArguments -string '--highlight "%file:%line"'
  ```
  Restart Skim once after `defaults write`. Using Skim's reverse-click gesture then invokes `winc --highlight <file>:<line>`, highlighting the whole line in your running Winc. If toolbar buttons duplicate with official `winc.latex`, disable `winc.latex` in Winc settings.

## Sioyek Mode (`viewer` = `"sioyek"`, cross-platform)

- Set `"viewer": "sioyek"` in `.winc/latex.json`. Build/Watch open the PDF with Sioyek (macOS: `/Applications/sioyek.app` auto-detected; elsewhere `sioyek` on PATH) — Sioyek is single-instance and reloads changed PDFs in place, so **no background bridge is started**.
- Forward search (`F8` / toolbar button) runs Sioyek's native SyncTeX CLI `sioyek --forward-search-file <tex> --forward-search-line <line> <pdf>`; Sioyek opens the PDF automatically when it is not open yet.
- Reverse search is handled natively by Sioyek: add `inverse_search_command /Applications/winc.app/Contents/MacOS/winc --highlight "%1:%2"` to `~/.config/sioyek/prefs_user.config` (`%1` file, `%2` line, `%3` column). The default reverse gesture is `F4` (toggle synctex mode) then right-click; you can also bind `synctex_under_cursor` in `keys_user.config` or set `control_click_command synctex_under_cursor` in `prefs_user.config`.

## Security and limitations

- Because `bunPath` accepts an absolute path, the plugin requires general `process` permission. The helper starts `latexmk`, `winc`, Evince, and the Python bridge as configured; Winc's approval of Bun cannot constrain its child processes.
- `latexmk` may read executable Perl configuration from `latexmkrc` or `.latexmkrc`. Build only projects you trust.
- `root` and `pdf` must be project-relative. Absolute paths, `..` escapes, and main-file/PDF symlinks resolving outside the project are rejected. `.winc` itself must not be a symlink.
- This version supports latexmk only, not arbitrary build commands or Tectonic.
- Builds run in the root file's directory. If `args` changes the output location with `-outdir` or similar, update `pdf` accordingly. Clean does not infer custom output directories; clean those manually.
- This modified version supports local projects only. For automatic PDF opening from SSH remote projects, use the official 1.1.1 plugin.
- `-c` preserves the PDF; `-C` removes final outputs including the PDF. They are not interchangeable.

## Troubleshooting

- **No `.winc/latex.json` is created:** open a project folder, ensure it contains a `.tex` file, and check that the project root is writable. Existing configs are never repaired or replaced.
- **The wrong root was selected:** first creation follows the latest mtime. Edit `root` and adjust `pdf` accordingly; the plugin will not overwrite the file afterward.
- **Evince does not open:** check `viewer: "evince"`, ensure Evince is on PATH, and inspect `$XDG_STATE_HOME/winc/evince-backsearch.log` (by default `~/.local/state/winc/evince-backsearch.log`).
- **Ctrl+click does not jump:** ensure a `.synctex.gz` was produced, run **Enable Evince Reverse Search**, and look for `[jump]` in that log. Disable any older desktop-autostart bridge to avoid duplicate jumps.
- **Forward search does not jump:** ensure the PDF is open in Evince, `viewer` is `evince`, and `gdbus` is installed (GLib tool, usually installed alongside Evince). The command relies on Evince's D-Bus `SyncView` interface.
- **Stop the background bridge completely:** run **Disable Evince Reverse Search**. A later Evince-mode build restarts it on demand; inline builds never start it.
- **Bun is not found:** set `bunPath` to its absolute path (e.g. `/usr/bin/bun` or `~/.bun/bin/bun`).
