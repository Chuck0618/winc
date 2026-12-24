# LaTeX

[简体中文](README.zh-CN.md) · English

Build the LaTeX entry point configured by a project's `.winc/latex.json`, read the resulting PDF in Winc, watch for rebuilds, and clean auxiliary files with `latexmk`.

## Requirements

- Winc `0.3.978` or later.
- Bun `1.5` or later. The `bunPath` setting defaults to `~/.bun/bin/bun` (Winc expands `~/`) and also accepts another absolute path such as `/home/gmk/.bun/bin/bun`.
- `latexmk` and a TeX distribution containing the selected engine.

The Bun helper starts `latexmk` and starts `winc` when a PDF needs to be opened. Install and run only copies of this plugin whose source you trust.

## Project configuration

With a project folder open, the first LaTeX command creates `.winc/latex.json`:

```json
{
  "version": 1,
  "root": "path/to/main.tex",
  "engine": "pdf",
  "pdf": "path/to/main.pdf",
  "args": [
    "-interaction=nonstopmode",
    "-file-line-error",
    "-synctex=1"
  ]
}
```

On first creation, the plugin recursively finds `.tex` files and chooses the one with the **latest modification time** as `root`. It prefers the currently open `.tex` on equal mtimes, then uses relative-path lexical order. The initial `engine` comes from the plugin setting, and `pdf` defaults to `root` with a `.pdf` extension.

The scan skips `.git`, `.winc`, `node_modules`, `dist`, `build`, `out`, and symbolic links. It creates no config when the project has no `.tex` or no project folder is open.

**An existing `.winc/latex.json` is never modified by running the plugin.** It is not formatted, repaired, backfilled, or migrated; invalid content only produces an error. Changing the default engine later does not overwrite a project config.

| Field | Meaning |
| ---- | ---- |
| `root` | Required project-relative path to the main `.tex` file. |
| `engine` | `pdf`, `xelatex`, or `lualatex`. |
| `pdf` | Project-relative PDF path; derived from `root` when omitted. |
| `args` | String arguments passed to latexmk by build/watch; the defaults above are used when omitted. Clean does not read this field. |
| `version` | Currently fixed at `1`. |

## Commands

| Command | Behavior |
| ---- | ---- |
| LaTeX: Build PDF | Saves all documents, builds in the root file's directory, and opens an existing, complete configured PDF in Winc after success. |
| LaTeX: Watch and Rebuild | Saves all documents and runs `-pvc -view=none`; opens an existing valid PDF immediately, or waits for a newly generated PDF to be complete and stable. |
| LaTeX: Clean Auxiliary Files | Runs `latexmk -c` in the root file's directory, preserving the PDF. |

With `-file-line-error`, output such as `./main.tex:12: Undefined control sequence.` becomes an editor diagnostic or a terminal link.

## Security and limitations

- Because `bunPath` accepts an absolute path, the plugin requires general `process` permission. The helper directly starts `latexmk` and `winc`; Winc's approval of Bun cannot constrain its child processes.
- `latexmk` may read executable Perl configuration from `latexmkrc` or `.latexmkrc`. Build only projects you trust.
- `root` and `pdf` must be project-relative. Absolute paths, `..` escapes, and main-file/PDF symlinks resolving outside the project are rejected. `.winc` itself must not be a symlink.
- This version supports latexmk only, not arbitrary build commands or Tectonic.
- Builds run in the root file's directory. If `args` changes the output location with `-outdir` or similar, update `pdf` accordingly. Clean does not infer custom output directories; clean those manually.
- This modified version supports local projects only. For automatic PDF opening from SSH remote projects, use the official 1.1.1 plugin.
- `-c` preserves the PDF; `-C` removes final outputs including the PDF. They are not interchangeable.
