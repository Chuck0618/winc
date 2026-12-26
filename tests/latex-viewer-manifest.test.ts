import { expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { resolve } from "node:path"

const pluginDir = resolve(import.meta.dir, "../plugins/latex")
const manifestPath = resolve(pluginDir, "plugin.json")

test("declares viewer setting and forwards it to all latex actions", async () => {
  const manifest = await Bun.file(manifestPath).json()
  expect(manifest.version).toBe("1.4.0")
  const viewer = manifest.contributes.settings.find((setting: any) => setting.key === "pdfViewer")
  expect(viewer?.type).toBe("choice")
  expect(viewer?.options).toEqual(["inline", "evince"])
  expect(viewer?.default).toBe("inline")

  for (const [id, action] of Object.entries({ "build-pdf": "build", watch: "watch", clean: "clean" })) {
    const command = manifest.contributes.commands.find((candidate: any) => candidate.id === id)
    expect(command?.args).toEqual([
      "${plugin:dir}/scripts/latex.ts",
      action,
      "--project",
      "${project:root}",
      "--current",
      "${file:path}",
      "--engine",
      "${setting:engine}",
      "--viewer",
      "${setting:pdfViewer}",
    ])
  }
})

test("bridge commands need no project or tex context and sources exist", async () => {
  const manifest = await Bun.file(manifestPath).json()
  for (const [id, action] of Object.entries({ "evince-start": "evince-start", "evince-stop": "evince-stop" })) {
    const command = manifest.contributes.commands.find((candidate: any) => candidate.id === id)
    expect(command?.command).toBe("${setting:bunPath}")
    expect(command?.args).toEqual(["${plugin:dir}/scripts/latex.ts", action])
    expect(command?.in).toBe("background")
    expect(command?.when).toBeUndefined()
  }
  expect(manifest.requires.some((requirement: any) => requirement.program === "evince")).toBe(false)
  for (const script of ["latex.ts", "config.ts", "runner.ts", "bridge.ts", "evince_backsearch.py"]) {
    expect(existsSync(resolve(pluginDir, "scripts", script))).toBe(true)
  }
})
