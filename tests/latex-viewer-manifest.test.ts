import { expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { resolve } from "node:path"

const pluginDir = resolve(import.meta.dir, "../plugins/latex")
const manifestPath = resolve(pluginDir, "plugin.json")

test("declares viewer setting and forwards it to all latex actions", async () => {
  const manifest = await Bun.file(manifestPath).json()
  expect(manifest.version).toBe("1.10.0")
  const viewer = manifest.contributes.settings.find((setting: any) => setting.key === "pdfViewer")
  expect(viewer?.type).toBe("choice")
  expect(viewer?.options).toEqual(["inline", "evince", "skim", "sioyek"])
  expect(viewer?.optionLabels).toContain("%setting.pdfViewer.skim%")
  expect(viewer?.optionLabels).toContain("%setting.pdfViewer.sioyek%")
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
  for (const script of ["latex.ts", "config.ts", "runner.ts", "bridge.ts", "evince_bridge.py", "skim.ts", "sioyek.ts"]) {
    expect(existsSync(resolve(pluginDir, "scripts", script))).toBe(true)
  }
})

test("exposes forward search on both Linux and macOS (schema value macos) and localizes skim label", async () => {
  const manifest = await Bun.file(manifestPath).json()

  const command = manifest.contributes.commands.find((candidate: any) => candidate.id === "forward-search")
  expect(command?.when?.extensions).toContain("tex")
  expect(command?.when?.platforms).toEqual(expect.arrayContaining(["linux", "macos"]))

  const button = manifest.contributes.buttons.find((candidate: any) => candidate.command === "chuck.winc-latex.forward-search")
  expect(button?.when?.platforms).toEqual(expect.arrayContaining(["linux", "macos"]))

  const keybinding = manifest.contributes.keybindings.find((candidate: any) => candidate.command === "chuck.winc-latex.forward-search")
  expect(keybinding?.platforms).toEqual(expect.arrayContaining(["linux", "macos"]))

  for (const locale of ["zh-CN", "en-US"]) {
    const strings = await Bun.file(resolve(pluginDir, `locales/${locale}.json`)).json()
    expect(typeof strings["setting.pdfViewer.skim"]).toBe("string")
    expect(strings["setting.pdfViewer.skim"].length).toBeGreaterThan(0)
    expect(typeof strings["setting.pdfViewer.sioyek"]).toBe("string")
    expect(strings["setting.pdfViewer.sioyek"].length).toBeGreaterThan(0)
  }
})
