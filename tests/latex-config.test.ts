import { expect, test } from "bun:test"
import { access, mkdir, readFile, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { ensureProjectConfig } from "../plugins/latex/scripts/config"
import { stripJsonComments } from "../plugins/latex/scripts/jsonc"
import { withTempDir, writeTex } from "./latex-helpers"

const defaultArgs = ["-interaction=nonstopmode", "-file-line-error", "-synctex=1"]

async function exists(path: string): Promise<boolean> {
  return access(path).then(() => true, () => false)
}

test("creates config for newest tex without modifying source files", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "old.tex", 100, "old\n")
    const latest = await writeTex(projectRoot, "latest.tex", 200, "latest\n")

    const result = await ensureProjectConfig({ projectRoot, defaultEngine: "pdf" })

    expect(result.created).toBe(true)
    expect(result.configPath).toBe(join(projectRoot, ".winc", "latex.json"))
    expect(result.config).toEqual({
      version: 1,
      root: "latest.tex",
      engine: "pdf",
      pdf: "latest.pdf",
      viewer: "inline",
      args: defaultArgs,
    })
    const raw = await readFile(result.configPath, "utf8")
    expect(raw.startsWith("// .winc/latex.json")).toBe(true)
    expect(JSON.parse(stripJsonComments(raw))).toEqual(result.config)
    expect(raw.endsWith("\n")).toBe(true)
    expect(await readFile(latest, "utf8")).toBe("latest\n")
  })
})

test("prefers current tex when mtimes tie and otherwise uses lexical order", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "a.tex", 300)
    const currentFile = await writeTex(projectRoot, "b.tex", 300)

    const result = await ensureProjectConfig({
      projectRoot,
      currentFile,
      defaultEngine: "pdf",
    })
    expect(result.config.root).toBe("b.tex")
  })

  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "b.tex", 300)
    await writeTex(projectRoot, "a.tex", 300)
    const result = await ensureProjectConfig({ projectRoot, defaultEngine: "pdf" })
    expect(result.config.root).toBe("a.tex")
  })
})

test("does not create config when project has no tex", async () => {
  await withTempDir(async (projectRoot) => {
    await expect(ensureProjectConfig({ projectRoot, defaultEngine: "pdf" })).rejects.toThrow(
      /no.*\.tex|没有.*tex/i,
    )
    expect(await exists(join(projectRoot, ".winc"))).toBe(false)
  })
})

test("supports nested root and skips symlink entries", async () => {
  await withTempDir(async (projectRoot) => {
    await withTempDir(async (outside) => {
      await writeTex(projectRoot, "other.tex", 100)
      await writeTex(projectRoot, "nested/main.tex", 400)
      const external = await writeTex(outside, "escaped.tex", 500)
      await symlink(external, join(projectRoot, "linked.tex"))
      await symlink(outside, join(projectRoot, "linked-dir"), "dir")

      const result = await ensureProjectConfig({ projectRoot, defaultEngine: "xelatex" })
      expect(result.config.root).toBe("nested/main.tex")
      expect(result.config.pdf).toBe("nested/main.pdf")
      expect(result.config.engine).toBe("xelatex")
    })
  })
})

test("rejects missing project root without creating .winc", async () => {
  await withTempDir(async (parent) => {
    const projectRoot = join(parent, "missing")
    await expect(ensureProjectConfig({ projectRoot, defaultEngine: "pdf" })).rejects.toThrow()
    expect(await exists(projectRoot)).toBe(false)
  })
})

async function writeRawConfig(projectRoot: string, raw: string): Promise<string> {
  const path = join(projectRoot, ".winc", "latex.json")
  await mkdir(join(projectRoot, ".winc"), { recursive: true })
  await writeFile(path, raw)
  return path
}

async function expectRawConfigRejection(raw: string, message: RegExp): Promise<void> {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    const path = await writeRawConfig(projectRoot, raw)
    await expect(ensureProjectConfig({ projectRoot, defaultEngine: "pdf" })).rejects.toThrow(message)
    expect(await readFile(path, "utf8")).toBe(raw)
  })
}

test("reads existing config without changing a single byte", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    const raw = `{\n  "root": "main.tex",\n  "engine": "xelatex",\n  "pdf": "custom.pdf",\n  "args": [],\n  "version": 1\n}\n\n`
    const path = await writeRawConfig(projectRoot, raw)

    const first = await ensureProjectConfig({ projectRoot, defaultEngine: "pdf" })
    const second = await ensureProjectConfig({ projectRoot, defaultEngine: "lualatex" })

    expect(first.created).toBe(false)
    expect(first.config).toEqual({
      version: 1,
      root: "main.tex",
      engine: "xelatex",
      pdf: "custom.pdf",
      viewer: "inline",
      args: [],
    })
    expect(second.config).toEqual(first.config)
    expect(await readFile(path, "utf8")).toBe(raw)
  })
})

test("accepts missing optional fields in memory without backfilling the file", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    const raw = '{"root":"main.tex"}\n'
    const path = await writeRawConfig(projectRoot, raw)

    const result = await ensureProjectConfig({ projectRoot, defaultEngine: "lualatex" })
    expect(result.config).toEqual({
      version: 1,
      root: "main.tex",
      engine: "lualatex",
      pdf: "main.pdf",
      viewer: "inline",
      args: defaultArgs,
    })
    expect(result.created).toBe(false)
    expect(await readFile(path, "utf8")).toBe(raw)
  })
})

test("rejects malformed JSON without changing it", async () => {
  await expectRawConfigRejection('{"root":', /json|parse|invalid|malformed/i)
})

test("rejects absolute or parent-escaping root and pdf", async () => {
  for (const value of [
    { root: "../outside.tex", pdf: "main.pdf" },
    { root: "/tmp/outside.tex", pdf: "main.pdf" },
    { root: "main.tex", pdf: "../outside.pdf" },
    { root: "main.tex", pdf: "/tmp/outside.pdf" },
  ]) {
    await expectRawConfigRejection(JSON.stringify(value), /path|project|escape|outside/i)
  }
})

test("rejects a configured root symlink whose real path escapes the project", async () => {
  await withTempDir(async (projectRoot) => {
    await withTempDir(async (outside) => {
      const external = await writeTex(outside, "outside.tex", 100)
      await symlink(external, join(projectRoot, "linked.tex"))
      const raw = '{"root":"linked.tex"}\n'
      const path = await writeRawConfig(projectRoot, raw)

      await expect(ensureProjectConfig({ projectRoot, defaultEngine: "pdf" })).rejects.toThrow(
        /project|escape|symlink/i,
      )
      expect(await readFile(path, "utf8")).toBe(raw)
    })
  })
})

test("rejects invalid engine without changing the file", async () => {
  await expectRawConfigRejection(
    '{"root":"main.tex","engine":"context"}',
    /engine|pdf|xelatex|lualatex/i,
  )
})

test("rejects unknown fields without changing the file", async () => {
  await expectRawConfigRejection(
    '{"root":"main.tex","command":"rm -rf /"}',
    /unknown|field/i,
  )
})

test("rejects explicit null optional fields without changing the file", async () => {
  for (const field of ["engine", "pdf", "args"] as const) {
    const value: Record<string, unknown> = { root: "main.tex" }
    value[field] = null
    await expectRawConfigRejection(
      JSON.stringify(value),
      new RegExp(`${field}|invalid|path`, "i"),
    )
  }
})

test("rejects a symlinked .winc directory without writing outside the project", async () => {
  await withTempDir(async (projectRoot) => {
    await withTempDir(async (outside) => {
      await writeTex(projectRoot, "main.tex", 100)
      await symlink(outside, join(projectRoot, ".winc"), "dir")

      await expect(ensureProjectConfig({ projectRoot, defaultEngine: "pdf" })).rejects.toThrow(
        /symlink|\.winc|project/i,
      )
      expect(await exists(join(outside, "latex.json"))).toBe(false)
    })
  })
})

test("rejects a configured PDF symlink whose real path escapes the project", async () => {
  await withTempDir(async (projectRoot) => {
    await withTempDir(async (outside) => {
      await writeTex(projectRoot, "main.tex", 100)
      const external = join(outside, "outside.pdf")
      await writeFile(external, "%PDF-1.4\n%%EOF\n")
      await symlink(external, join(projectRoot, "main.pdf"))
      const raw = '{"root":"main.tex","pdf":"main.pdf"}\n'
      const path = await writeRawConfig(projectRoot, raw)

      await expect(ensureProjectConfig({ projectRoot, defaultEngine: "pdf" })).rejects.toThrow(
        /pdf|project|escape|symlink/i,
      )
      expect(await readFile(path, "utf8")).toBe(raw)
    })
  })
})

test("generated config defaults viewer to inline", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    const result = await ensureProjectConfig({ projectRoot, defaultEngine: "pdf" })
    expect(result.config.viewer).toBe("inline")
  })
})

test("generated viewer follows defaultViewer without changing the selection algorithm", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "old.tex", 100)
    await writeTex(projectRoot, "latest.tex", 200)
    const result = await ensureProjectConfig({
      projectRoot,
      defaultEngine: "pdf",
      defaultViewer: "evince",
    })
    expect(result.config.root).toBe("latest.tex")
    expect(result.config.viewer).toBe("evince")
  })
})

test("existing viewer overrides defaultViewer without changing bytes", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    const raw = '{"root":"main.tex","viewer":"evince"}\n'
    const path = await writeRawConfig(projectRoot, raw)
    const result = await ensureProjectConfig({
      projectRoot,
      defaultEngine: "pdf",
      defaultViewer: "inline",
    })
    expect(result.config.viewer).toBe("evince")
    expect(await readFile(path, "utf8")).toBe(raw)
  })
})

test("missing viewer uses the default in memory without backfilling", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    const raw = '{"root":"main.tex"}\n'
    const path = await writeRawConfig(projectRoot, raw)
    const result = await ensureProjectConfig({
      projectRoot,
      defaultEngine: "pdf",
      defaultViewer: "evince",
    })
    expect(result.config.viewer).toBe("evince")
    expect(await readFile(path, "utf8")).toBe(raw)
  })
})

test("rejects null or unknown viewer without changing bytes", async () => {
  for (const viewer of [null, "okular"]) {
    const raw = JSON.stringify({ root: "main.tex", viewer })
    await expectRawConfigRejection(raw, /viewer|inline|evince|unknown/i)
  }
})

test("reads existing config with line and block comments", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    const raw = `// top comment
{
  /* block comment */
  "root": "main.tex", // inline comment
  // engine omitted on purpose
  "viewer": "evince"
}
`
    const path = await writeRawConfig(projectRoot, raw)
    const result = await ensureProjectConfig({ projectRoot, defaultEngine: "pdf" })
    expect(result.config).toEqual({
      version: 1,
      root: "main.tex",
      engine: "pdf",
      pdf: "main.pdf",
      viewer: "evince",
      args: defaultArgs,
    })
    expect(await readFile(path, "utf8")).toBe(raw)
  })
})

test("does not strip comment-like sequences inside string values", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    const raw = `{
  "root": "main.tex",
  "args": ["-shell-escape", "//keep-this", "/*keep-this*/"]
}
`
    const path = await writeRawConfig(projectRoot, raw)
    const result = await ensureProjectConfig({ projectRoot, defaultEngine: "pdf" })
    expect(result.config.args).toEqual(["-shell-escape", "//keep-this", "/*keep-this*/"])
    expect(await readFile(path, "utf8")).toBe(raw)
  })
})

test("accepts skim viewer in existing config without modifying bytes", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    const raw = '{"root":"main.tex","viewer":"skim"}\n'
    const path = await writeRawConfig(projectRoot, raw)
    const result = await ensureProjectConfig({ projectRoot, defaultEngine: "pdf" })
    expect(result.config.viewer).toBe("skim")
    expect(await readFile(path, "utf8")).toBe(raw)
  })
})

test("writes skim defaultViewer and documents skim in generated config comments", async () => {
  await withTempDir(async (projectRoot) => {
    await writeTex(projectRoot, "main.tex", 100)
    const result = await ensureProjectConfig({ projectRoot, defaultEngine: "pdf", defaultViewer: "skim" })
    expect(result.config.viewer).toBe("skim")
    const raw = await readFile(result.configPath, "utf8")
    expect(raw).toContain('"skim"')
    expect(JSON.parse(stripJsonComments(raw))).toEqual(result.config)
  })
})
