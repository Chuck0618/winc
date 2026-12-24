# Changelog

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
