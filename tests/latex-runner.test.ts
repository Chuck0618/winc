import { expect, test } from "bun:test"
import { readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { runAction } from "../plugins/latex/scripts/runner"
import {
  readFakeLog,
  withFakePrograms,
  withTempDir,
  writeProjectConfig,
  writeTex,
} from "./latex-helpers"

const defaultArgs = ["-interaction=nonstopmode", "-file-line-error", "-synctex=1"]

function config(root = "main.tex", engine = "pdf", pdf = "main.pdf"): string {
  return `${JSON.stringify({ version: 1, root, engine, pdf, args: defaultArgs }, null, 2)}\n`
}

test("build uses root directory and opens configured pdf after success", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "nested/main.tex", 100)
    const configPath = await writeProjectConfig(
      projectRoot,
      config("nested/main.tex", "xelatex", "nested/main.pdf"),
    )
    const before = await readFile(configPath)
    const pdf = join(projectRoot, "nested", "main.pdf")

    await withFakePrograms(projectRoot, { createPdf: pdf }, async ({ latexLog, wincLog }) => {
      expect(await runAction("build", { projectRoot, defaultEngine: "pdf" })).toBe(0)
      const latex = await readFakeLog(latexLog)
      const winc = await readFakeLog(wincLog)
      expect(latex).toEqual([
        {
          argv: ["-xelatex", ...defaultArgs, "./main.tex"],
          cwd: join(projectRoot, "nested"),
        },
      ])
      expect(winc).toEqual([{ argv: [pdf], cwd: projectRoot }])
    })
    expect(await readFile(configPath)).toEqual(before)
  })
})

test("build failure does not open pdf", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config())

    await withFakePrograms(projectRoot, { latexExit: 7 }, async ({ wincLog }) => {
      expect(await runAction("build", { projectRoot, defaultEngine: "pdf" })).toBe(7)
      expect(await readFakeLog(wincLog)).toEqual([])
    })
  })
})

test("clean uses -c and never opens pdf", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "lualatex"))

    await withFakePrograms(projectRoot, {}, async ({ latexLog, wincLog }) => {
      expect(await runAction("clean", { projectRoot, defaultEngine: "pdf" })).toBe(0)
      expect((await readFakeLog(latexLog))[0]?.argv).toEqual(["-c", "-lualatex", "./main.tex"])
      expect(await readFakeLog(wincLog)).toEqual([])
    })
  })
})

test("watch opens an existing pdf even when latexmk does not rewrite it", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config())
    await writeFile(join(projectRoot, "main.pdf"), "%PDF-1.4\n%%EOF\n")

    await withFakePrograms(projectRoot, {}, async ({ latexLog, wincLog }) => {
      expect(await runAction("watch", { projectRoot, defaultEngine: "pdf" })).toBe(0)
      expect((await readFakeLog(latexLog))[0]?.argv).toEqual([
        "-pvc",
        "-view=none",
        "-pdf",
        ...defaultArgs,
        "./main.tex",
      ])
      expect((await readFakeLog(wincLog))[0]?.argv).toEqual([join(projectRoot, "main.pdf")])
    })
  })
})

test("watch opens a newly generated pdf only once", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config())
    const pdf = join(projectRoot, "main.pdf")

    await withFakePrograms(projectRoot, { createPdf: pdf }, async ({ wincLog }) => {
      expect(await runAction("watch", { projectRoot, defaultEngine: "pdf" })).toBe(0)
      const winc = await readFakeLog(wincLog)
      expect(winc.length).toBe(1)
      expect(winc[0]?.argv).toEqual([pdf])
    })
  })
})

test("watch waits for a complete PDF before opening delayed chunk writes", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config())
    const pdf = join(projectRoot, "main.pdf")

    await withFakePrograms(
      projectRoot,
      {
        createPdf: pdf,
        pdfChunks: ["%PDF-1.4\n", "body\n", "%%EOF\n"],
        checkPdf: true,
      },
      async ({ wincLog }) => {
        expect(await runAction("watch", { projectRoot, defaultEngine: "pdf" })).toBe(0)
        const winc = await readFakeLog(wincLog)
        expect(winc.length).toBe(1)
        expect(winc[0]?.complete).toBe(true)
      },
    )
  })
})

test("watch does not open a partial PDF left by a failed producer", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config())

    await withFakePrograms(
      projectRoot,
      {
        latexExit: 1,
        createPdf: join(projectRoot, "main.pdf"),
        pdfContents: "%PDF-1.4\npartial without trailer\n",
        checkPdf: true,
      },
      async ({ wincLog }) => {
        expect(await runAction("watch", { projectRoot, defaultEngine: "pdf" })).toBe(1)
        expect(await readFakeLog(wincLog)).toEqual([])
      },
    )
  })
})

test("all actions leave an existing config byte-for-byte unchanged", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    const raw = `{\n    "pdf": "main.pdf",\n    "args": [],\n    "engine": "pdf",\n    "root": "main.tex",\n    "version": 1\n}\n\n`
    const configPath = await writeProjectConfig(projectRoot, raw)

    await withFakePrograms(
      projectRoot,
      { createPdf: join(projectRoot, "main.pdf") },
      async () => {
        for (const action of ["build", "watch", "clean"] as const) {
          expect(await runAction(action, { projectRoot, defaultEngine: "xelatex" })).toBe(0)
          expect(await readFile(configPath, "utf8")).toBe(raw)
        }
      },
    )
  })
})

test("invalid action or missing project returns nonzero without running latexmk", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    const cli = resolve(import.meta.dir, "../plugins/latex/scripts/latex.ts")

    await withFakePrograms(projectRoot, {}, async ({ latexLog }) => {
      const cases = [
        ["unknown", "--project", projectRoot, "--engine", "pdf"],
        ["build", "--engine", "pdf"],
        ["build", "--project", join(projectRoot, "missing"), "--engine", "pdf"],
      ]
      for (const args of cases) {
        const child = Bun.spawn([globalThis.process.execPath, cli, ...args], {
          env: globalThis.process.env,
          stdout: "pipe",
          stderr: "pipe",
        })
        expect(await child.exited).not.toBe(0)
      }
      expect(await readFakeLog(latexLog)).toEqual([])
    })
  })
})
