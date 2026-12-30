import { expect, test } from "bun:test"

const manifestPath = new URL("../plugins/latex/plugin.json", import.meta.url)

test("routes build watch and clean through the project config helper", async () => {
  const manifest = await Bun.file(manifestPath).json()
  const actions = { "build-pdf": "build", watch: "watch", clean: "clean" } as const

  for (const [id, action] of Object.entries(actions)) {
    const command = manifest.contributes.commands.find((candidate: any) => candidate.id === id)
    expect(command?.command).toBe("${setting:bunPath}")
    expect(command?.shell).toBe(false)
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
    expect(command?.in).toBe(action === "watch" ? "terminal" : "background")
    expect(command?.problemPattern).toBe("build")
    expect(command?.output).toBeUndefined()
  }
  expect(manifest.contributes.commands.find((command: any) => command.id === "build-pdf")?.save).toBe("all")
  expect(manifest.contributes.commands.find((command: any) => command.id === "watch")?.save).toBe("all")
})

test("declares a configurable Bun path and required toolchain", async () => {
  const manifest = await Bun.file(manifestPath).json()
  expect(manifest.version).toBe("1.7.0")
  expect(manifest.permissions).toEqual(["process", "commands", "file"])

  const bunPath = manifest.contributes.settings.find((setting: any) => setting.key === "bunPath")
  expect(bunPath?.type).toBe("file")
  expect(bunPath?.default).toBe("~/.bun/bin/bun")
  expect(manifest.contributes.settings.find((setting: any) => setting.key === "engine")?.default).toBe("pdf")

  const requirements = manifest.requires.map((requirement: any) => ({
    program: requirement.program,
    fallback: requirement.fallback,
  }))
  expect(requirements).toEqual([
    { program: "${setting:bunPath}", fallback: "bun" },
    { program: "latexmk" },
  ])
})
