import { expect, test } from "bun:test"
import { readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { runAction } from "../plugins/latex/scripts/runner"
import {
  readFakeLog,
  withFakePrograms,
  withFakeSkim,
  withFakeSioyek,
  withTempDir,
  writeProjectConfig,
  writeTex,
} from "./latex-helpers"
import { childEnv } from "../plugins/latex/scripts/skim"
import { resolveLatexmk } from "../plugins/latex/scripts/runner"

const defaultArgs = ["-interaction=nonstopmode", "-file-line-error", "-synctex=1"]

async function currentProcessGroup(): Promise<number> {
  const stat = await readFile("/proc/self/stat", "utf8")
  return Number(stat.slice(stat.lastIndexOf(")") + 1).trim().split(/\s+/)[2])
}

async function eventuallyReadFakeLog(path: string) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const records = await readFakeLog(path)
    if (records.length > 0) return records
    await Bun.sleep(10)
  }
  return readFakeLog(path)
}

function config(
  root = "main.tex",
  engine = "pdf",
  pdf = "main.pdf",
  viewer?: "inline" | "evince" | "skim",
): string {
  const value: Record<string, unknown> = { version: 1, root, engine, pdf, args: defaultArgs }
  if (viewer !== undefined) value.viewer = viewer
  return `${JSON.stringify(value, null, 2)}\n`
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

    await withFakePrograms(projectRoot, { createPdf: pdf }, async ({ latexLog, wincLog, evinceLog }) => {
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
      expect(await readFakeLog(evinceLog)).toEqual([])
    })
    expect(await readFile(configPath)).toEqual(before)
  })
})

test("inline build works when Evince is completely absent from PATH", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "inline"))
    const pdf = join(projectRoot, "main.pdf")

    await withFakePrograms(
      projectRoot,
      { createPdf: pdf, includeEvince: false, isolatedPath: true },
      async ({ wincLog, evinceLog }) => {
        const ensureBridge = async () => {
          throw new Error("inline must never start the Evince bridge")
        }
        expect(await runAction("build", { projectRoot, defaultEngine: "pdf" }, ensureBridge)).toBe(0)
        expect(Bun.spawnSync(["/bin/sh", "-c", "command -v evince"], {
          env: process.env,
        }).exitCode).not.toBe(0)
        expect((await readFakeLog(wincLog))[0]?.argv).toEqual([pdf])
        expect(await Bun.file(evinceLog).exists()).toBe(false)
      },
    )
  })
})

test("build failure does not open pdf", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config())

    await withFakePrograms(projectRoot, { latexExit: 7 }, async ({ wincLog, evinceLog }) => {
      expect(await runAction("build", { projectRoot, defaultEngine: "pdf" })).toBe(7)
      expect(await readFakeLog(wincLog)).toEqual([])
      expect(await readFakeLog(evinceLog)).toEqual([])
    })
  })
})

test("evince opens the configured pdf through evince", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "evince"))
    const pdf = join(projectRoot, "main.pdf")

    await withFakePrograms(projectRoot, { createPdf: pdf }, async ({ wincLog, evinceLog }) => {
      let bridgeStarts = 0
      const ensureBridge = async () => {
        bridgeStarts++
        return { pid: 123, alreadyRunning: true }
      }
      expect(await runAction("build", { projectRoot, defaultEngine: "pdf" }, ensureBridge)).toBe(0)
      expect(bridgeStarts).toBe(1)
      expect(await readFakeLog(wincLog)).toEqual([])
      expect(await eventuallyReadFakeLog(evinceLog)).toEqual([{ argv: [pdf], cwd: projectRoot }])
    })
  })
})

test("evince reader is not awaited for its whole viewer lifetime", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "evince"))
    const pdf = join(projectRoot, "main.pdf")

    await withFakePrograms(
      projectRoot,
      { createPdf: pdf, evinceStayAlive: true },
      async ({ evinceLog }) => {
        const started = Date.now()
        const ensureBridge = async () => ({ pid: 123, alreadyRunning: true })
        expect(await runAction("build", { projectRoot, defaultEngine: "pdf" }, ensureBridge)).toBe(0)
        expect(Date.now() - started).toBeLessThan(900)
        expect((await eventuallyReadFakeLog(evinceLog))[0]?.argv).toEqual([pdf])
      },
    )
  })
})

test("evince reader runs outside the helper process group", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "evince"))
    const pdf = join(projectRoot, "main.pdf")

    await withFakePrograms(
      projectRoot,
      { createPdf: pdf, evinceStayAlive: true, recordPgid: true },
      async ({ evinceLog }) => {
        const ensureBridge = async () => ({ pid: 123, alreadyRunning: true })
        expect(await runAction("build", { projectRoot, defaultEngine: "pdf" }, ensureBridge)).toBe(0)
        const record = (await eventuallyReadFakeLog(evinceLog))[0]
        expect(record?.pgid).not.toBe(await currentProcessGroup())
      },
    )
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

test("CLI accepts viewer default while an existing config keeps its own viewer", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    const raw = config("main.tex", "pdf", "main.pdf", "inline")
    const configPath = await writeProjectConfig(projectRoot, raw)
    const cli = resolve(import.meta.dir, "../plugins/latex/scripts/latex.ts")

    await withFakePrograms(
      projectRoot,
      { createPdf: join(projectRoot, "main.pdf") },
      async ({ wincLog, evinceLog }) => {
        const child = Bun.spawn([
          process.execPath,
          cli,
          "build",
          "--project",
          projectRoot,
          "--current",
          join(projectRoot, "main.tex"),
          "--engine",
          "pdf",
          "--viewer",
          "evince",
        ], {
          env: process.env,
          stdout: "pipe",
          stderr: "pipe",
        })
        expect(await child.exited).toBe(0)
        expect((await readFakeLog(wincLog)).length).toBe(1)
        expect(await readFakeLog(evinceLog)).toEqual([])
        expect(await readFile(configPath, "utf8")).toBe(raw)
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

test("forward search invokes the bridge script with pdf, tex, line and column", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "evince"))
    const pdf = join(projectRoot, "main.pdf")
    await writeFile(pdf, "%PDF-1.4\n% fake\n%%EOF\n")
    const cli = resolve(import.meta.dir, "../plugins/latex/scripts/latex.ts")

    await withFakePrograms(
      projectRoot,
      { includeBridgeScript: true, includeEvince: false },
      async ({ bridgeLog }) => {
        const child = Bun.spawn(
          [
            process.execPath,
            cli,
            "forward",
            "--project",
            projectRoot,
            "--current",
            join(projectRoot, "main.tex"),
            "--line",
            "8",
            "--column",
            "3",
          ],
          { env: process.env, stdout: "pipe", stderr: "pipe" },
        )
        expect(await child.exited).toBe(0)
        const records = await readFakeLog(bridgeLog!)
        expect(records.length).toBe(1)
        expect(records[0]?.argv).toEqual([
          "--forward",
          pdf,
          join(projectRoot, "main.tex"),
          "8",
          "3",
        ])
      },
    )
  })
})

test("forward search rejects missing or invalid arguments", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "evince"))
    const cli = resolve(import.meta.dir, "../plugins/latex/scripts/latex.ts")

    const cases = [
      ["forward", "--project", projectRoot, "--current", join(projectRoot, "main.tex")],
      ["forward", "--project", projectRoot, "--line", "8"],
      ["forward", "--project", projectRoot, "--current", join(projectRoot, "main.tex"), "--line", "0"],
    ]
    for (const args of cases) {
      const child = Bun.spawn([process.execPath, cli, ...args], {
        env: process.env,
        stdout: "pipe",
        stderr: "pipe",
      })
      expect(await child.exited).not.toBe(0)
    }
  })
})

test("init-config creates project config without running latexmk", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    const cli = resolve(import.meta.dir, "../plugins/latex/scripts/latex.ts")

    await withFakePrograms(
      projectRoot,
      { includeEvince: false },
      async ({ wincLog, latexLog }) => {
        const child = Bun.spawn(
          [process.execPath, cli, "init-config", "--project", projectRoot, "--current", join(projectRoot, "main.tex"), "--engine", "pdf"],
          { env: process.env, stdout: "pipe", stderr: "pipe" },
        )
        expect(await child.exited).toBe(0)
        expect(await readFakeLog(latexLog)).toEqual([])
        const { stripJsonComments } = await import("../plugins/latex/scripts/jsonc")
        const saved = JSON.parse(stripJsonComments(await Bun.file(join(projectRoot, ".winc", "latex.json")).text()))
        expect(saved.root).toBe("main.tex")
      },
    )
  })
})

test("skim build runs latexmk then opens Skim without winc or Evince bridge", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "skim"))
    const pdf = join(projectRoot, "main.pdf")

    await withFakePrograms(projectRoot, { createPdf: pdf, includeEvince: false }, async ({ wincLog, evinceLog, latexLog }) => {
      await withFakeSkim(projectRoot, {}, async ({ openLog, displaylineLog }) => {
        let bridgeStarts = 0
        const ensureBridge = async () => {
          bridgeStarts++
          throw new Error("skim must never start the Evince bridge")
        }
        expect(await runAction("build", { projectRoot, defaultEngine: "pdf", defaultViewer: "skim" }, ensureBridge)).toBe(0)
        expect(bridgeStarts).toBe(0)
        expect((await readFakeLog(latexLog)).length).toBe(1)
        expect(await readFakeLog(openLog)).toEqual([{ argv: ["-a", "Skim", pdf], cwd: projectRoot }])
        expect(await readFakeLog(wincLog)).toEqual([])
        expect(await readFakeLog(evinceLog)).toEqual([])
        expect(await readFakeLog(displaylineLog)).toEqual([])
      })
    })
  })
})

test("skim build rejects when opening Skim fails", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "skim"))
    const pdf = join(projectRoot, "main.pdf")

    await withFakePrograms(projectRoot, { createPdf: pdf, includeEvince: false }, async () => {
      await withFakeSkim(projectRoot, { openExit: 3 }, async () => {
        await expect(runAction("build", { projectRoot, defaultEngine: "pdf" }, async () => ({ pid: 0, alreadyRunning: false }))).rejects.toThrow(/Skim/)
      })
    })
  })
})

test("skim forward search invokes displayline and never calls the Evince bridge script", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "skim"))
    const pdf = join(projectRoot, "main.pdf")
    const tex = join(projectRoot, "main.tex")
    await writeFile(pdf, "%PDF-1.4\n% fake\n%%EOF\n")
    const cli = resolve(import.meta.dir, "../plugins/latex/scripts/latex.ts")

    await withFakePrograms(projectRoot, { includeBridgeScript: true, includeEvince: false }, async ({ bridgeLog }) => {
      await withFakeSkim(projectRoot, {}, async ({ displaylineLog }) => {
        const child = Bun.spawn(
          [process.execPath, cli, "forward", "--project", projectRoot, "--current", tex, "--line", "8", "--viewer", "skim"],
          { env: process.env, stdout: "pipe", stderr: "pipe" },
        )
        expect(await child.exited).toBe(0)
        expect(await readFakeLog(displaylineLog)).toEqual([{ argv: ["-r", "8", pdf, tex], cwd: projectRoot }])
        expect(await readFakeLog(bridgeLog!)).toEqual([])
      })
    })
  })
})

test("skim forward search returns nonzero exit code when displayline fails", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "skim"))
    const pdf = join(projectRoot, "main.pdf")
    const tex = join(projectRoot, "main.tex")
    await writeFile(pdf, "%PDF-1.4\n% fake\n%%EOF\n")
    const cli = resolve(import.meta.dir, "../plugins/latex/scripts/latex.ts")

    await withFakePrograms(projectRoot, { includeBridgeScript: true, includeEvince: false }, async ({ bridgeLog }) => {
      await withFakeSkim(projectRoot, { displaylineExit: 4 }, async () => {
        const child = Bun.spawn(
          [process.execPath, cli, "forward", "--project", projectRoot, "--current", tex, "--line", "8"],
          { env: process.env, stdout: "pipe", stderr: "pipe" },
        )
        expect(await child.exited).toBe(4)
        expect(await readFakeLog(bridgeLog!)).toEqual([])
      })
    })
  })
})

test("sioyek build runs latexmk then opens Sioyek without winc or Evince bridge", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "sioyek"))
    const pdf = join(projectRoot, "main.pdf")

    await withFakePrograms(projectRoot, { createPdf: pdf, includeEvince: false }, async ({ wincLog, evinceLog, latexLog }) => {
      await withFakeSioyek(projectRoot, async ({ sioyekLog }) => {
        let bridgeStarts = 0
        const ensureBridge = async () => {
          bridgeStarts++
          throw new Error("sioyek must never start the Evince bridge")
        }
        expect(await runAction("build", { projectRoot, defaultEngine: "pdf", defaultViewer: "sioyek" }, ensureBridge)).toBe(0)
        expect(bridgeStarts).toBe(0)
        expect((await readFakeLog(latexLog)).length).toBe(1)
        expect(await eventuallyReadFakeLog(sioyekLog)).toEqual([{ argv: [pdf], cwd: projectRoot }])
        expect(await readFakeLog(wincLog)).toEqual([])
        expect(await readFakeLog(evinceLog)).toEqual([])
      })
    })
  })
})

test("sioyek build rejects when the Sioyek binary is missing", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "sioyek"))
    const pdf = join(projectRoot, "main.pdf")

    await withFakePrograms(projectRoot, { createPdf: pdf, includeEvince: false }, async () => {
      process.env.LATEX_PLUGIN_SIOYEK = join(projectRoot, "no-such-sioyek")
      try {
        await expect(
          runAction("build", { projectRoot, defaultEngine: "pdf" }, async () => ({ pid: 0, alreadyRunning: false })),
        ).rejects.toThrow(/Sioyek/)
      } finally {
        delete process.env.LATEX_PLUGIN_SIOYEK
      }
    })
  })
})

test("sioyek forward search invokes sioyek with SyncTeX forward-search args and never the Evince bridge", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "sioyek"))
    const pdf = join(projectRoot, "main.pdf")
    const tex = join(projectRoot, "main.tex")
    await writeFile(pdf, "%PDF-1.4\n% fake\n%%EOF\n")
    const cli = resolve(import.meta.dir, "../plugins/latex/scripts/latex.ts")

    await withFakePrograms(projectRoot, { includeBridgeScript: true, includeEvince: false }, async ({ bridgeLog }) => {
      await withFakeSioyek(projectRoot, async ({ sioyekLog }) => {
        const child = Bun.spawn(
          [process.execPath, cli, "forward", "--project", projectRoot, "--current", tex, "--line", "8", "--viewer", "sioyek"],
          { env: process.env, stdout: "pipe", stderr: "pipe" },
        )
        expect(await child.exited).toBe(0)
        expect(await eventuallyReadFakeLog(sioyekLog)).toEqual([
          {
            argv: ["--forward-search-file", tex, "--forward-search-line", "8", "--forward-search-column", "1", pdf],
            cwd: projectRoot,
          },
        ])
        expect(await readFakeLog(bridgeLog!)).toEqual([])
      })
    })
  })
})

test("sioyek forward search returns 127 when the Sioyek binary is missing", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "sioyek"))
    const pdf = join(projectRoot, "main.pdf")
    const tex = join(projectRoot, "main.tex")
    await writeFile(pdf, "%PDF-1.4\n% fake\n%%EOF\n")
    const cli = resolve(import.meta.dir, "../plugins/latex/scripts/latex.ts")

    await withFakePrograms(projectRoot, { includeBridgeScript: true, includeEvince: false }, async () => {
      process.env.LATEX_PLUGIN_SIOYEK = join(projectRoot, "no-such-sioyek")
      try {
        const child = Bun.spawn(
          [process.execPath, cli, "forward", "--project", projectRoot, "--current", tex, "--line", "8"],
          { env: process.env, stdout: "pipe", stderr: "pipe" },
        )
        expect(await child.exited).toBe(127)
      } finally {
        delete process.env.LATEX_PLUGIN_SIOYEK
      }
    })
  })
})

test("childEnv appends macOS tool directories at the end of PATH without duplicates", () => {
  const env = childEnv({ PATH: "/fake/bin:/usr/bin:/opt/homebrew/bin" })
  const parts = env.PATH!.split(":")
  expect(parts[0]).toBe("/fake/bin")
  expect(parts[1]).toBe("/usr/bin")
  expect(parts.filter((p) => p === "/opt/homebrew/bin").length).toBe(1)
  expect(parts).toContain("/usr/local/bin")
  expect(parts).toContain("/Library/TeX/texbin")
})

test("resolveLatexmk finds binary at known absolute path even when PATH and SHELL lack it", async () => {
  await withTempDir(async (dir) => {
    const mk = join(dir, "latexmk")
    await writeFile(mk, "#!/bin/sh\nexit 0\n")
    const { chmod } = await import("node:fs/promises")
    await chmod(mk, 0o755)
    const found = resolveLatexmk({ PATH: "/nonexistent-dir-only", SHELL: "/bin/sh" }, ["/nonexistent/latexmk", mk])
    expect(found).toBe(mk)
  })
})

test("resolveLatexmk prefers explicit env override then falls back to augmented PATH", async () => {
  await withTempDir(async (dir) => {
    const mk1 = join(dir, "custom-latexmk")
    const { chmod } = await import("node:fs/promises")
    await writeFile(mk1, "#!/bin/sh\nexit 0\n")
    await chmod(mk1, 0o755)
    expect(resolveLatexmk({ LATEX_PLUGIN_LATEXMK: mk1, PATH: "/usr/bin" }, [])).toBe(mk1)

    const binDir = join(dir, "bin")
    const { mkdir } = await import("node:fs/promises")
    await mkdir(binDir)
    const mk2 = join(binDir, "latexmk")
    await writeFile(mk2, "#!/bin/sh\nexit 0\n")
    await chmod(mk2, 0o755)
    expect(resolveLatexmk({ PATH: `${binDir}:/usr/bin` }, [])).toBe(mk2)
  })
})

test("resolveLatexmk returns null when nowhere found", () => {
  expect(resolveLatexmk({ PATH: "/nonexistent-path-a:/nonexistent-path-b" }, [])).toBeNull()
})

test("build runs even when host PATH and SHELL=/bin/sh omit latexmk directory", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    await writeProjectConfig(projectRoot, config("main.tex", "pdf", "main.pdf", "skim"))
    const pdf = join(projectRoot, "main.pdf")
    await withFakePrograms(projectRoot, { createPdf: pdf, includeEvince: false }, async ({ latexLog }) => {
      await withFakeSkim(projectRoot, {}, async ({ openLog }) => {
        const fakeLatexmk = join(projectRoot, ".fake", "bin", "latexmk")
        const oldOverride = process.env.LATEX_PLUGIN_LATEXMK
        const oldPath = process.env.PATH
        const oldShell = process.env.SHELL
        process.env.LATEX_PLUGIN_LATEXMK = fakeLatexmk
        process.env.PATH = "/usr/bin:/bin"
        process.env.SHELL = "/bin/sh"
        try {
          expect(await runAction("build", { projectRoot, defaultEngine: "pdf", defaultViewer: "skim" }, async () => ({ pid: 0, alreadyRunning: false }))).toBe(0)
          const logs = await readFakeLog(latexLog)
          expect(logs.length).toBe(1)
          expect(await readFakeLog(openLog)).toEqual([{ argv: ["-a", "Skim", pdf], cwd: projectRoot }])
        } finally {
          if (oldOverride === undefined) delete process.env.LATEX_PLUGIN_LATEXMK; else process.env.LATEX_PLUGIN_LATEXMK = oldOverride
          process.env.PATH = oldPath
          if (oldShell === undefined) delete process.env.SHELL; else process.env.SHELL = oldShell
        }
      })
    })
  })
})
