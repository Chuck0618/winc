import { accessSync, constants, existsSync, statSync, watch } from "node:fs"
import { mkdir, stat } from "node:fs/promises"
import { basename, dirname, join, resolve } from "node:path"
import { ensureEvinceBridge, stopEvinceBridge } from "./bridge"
import { childEnv, openSkimPdf, skimForwardSearch } from "./skim"
import { openSioyekPdf, sioyekForwardSearch } from "./sioyek"
import {
  ensureProjectConfig,
  type Engine,
  type EnsureInput,
  type ProjectConfig,
  type Viewer,
} from "./config"

export type LatexAction = "build" | "watch" | "clean"

const DEFAULT_LATEXMK_PATHS = [
  "/opt/homebrew/bin/latexmk",
  "/usr/local/bin/latexmk",
  "/Library/TeX/texbin/latexmk",
  "/usr/bin/latexmk",
]

function isExecutableFile(path: string): boolean {
  try {
    if (!existsSync(path) || !statSync(path).isFile()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * 不依赖宿主的 PATH（macOS GUI 启动 Winc 时 SHELL=/bin/sh 会漏掉 Homebrew 路径）：
 * 依次查环境指定路径、常见绝对路径、补全后的 PATH，返回可执行文件绝对路径。
 */
export function resolveLatexmk(
  env: NodeJS.ProcessEnv = process.env,
  candidates?: readonly string[],
): string | null {
  const override = env.LATEX_PLUGIN_LATEXMK?.trim()
  if (override) return isExecutableFile(override) ? override : null

  // 先按补全后的 PATH 找（尊重用户自定义 PATH 顺序，childEnv 会补上 /opt/homebrew/bin 等目录）
  const pathDirs = (childEnv(env).PATH ?? "").split(":")
  for (const dir of pathDirs) {
    if (!dir.startsWith("/")) continue
    const full = join(dir, "latexmk")
    if (isExecutableFile(full)) return full
  }
  // 再按兜底绝对路径找
  for (const candidate of candidates ?? DEFAULT_LATEXMK_PATHS) {
    if (isExecutableFile(candidate)) return candidate
  }
  return null
}

interface PdfSnapshot {
  size: number
  mtimeMs: number
}

async function pdfSnapshot(path: string): Promise<PdfSnapshot | null> {
  const metadata = await stat(path).catch(() => null)
  if (!metadata?.isFile() || metadata.size < 12) return null
  const file = Bun.file(path)
  const [header, trailer] = await Promise.all([
    file.slice(0, 5).text(),
    file.slice(Math.max(0, metadata.size - 1024), metadata.size).text(),
  ])
  if (header !== "%PDF-" || !trailer.includes("%%EOF")) return null
  return { size: metadata.size, mtimeMs: metadata.mtimeMs }
}

async function validPdf(path: string): Promise<boolean> {
  return (await pdfSnapshot(path)) !== null
}

async function stablePdf(path: string): Promise<boolean> {
  const first = await pdfSnapshot(path)
  if (first === null) return false
  await Bun.sleep(75)
  const second = await pdfSnapshot(path)
  return second?.size === first.size && second.mtimeMs === first.mtimeMs
}

async function openPdf(
  projectRoot: string,
  path: string,
  viewer: Viewer,
  ensureBridge: typeof ensureEvinceBridge,
): Promise<void> {
  if (viewer === "skim") {
    await openSkimPdf(path, projectRoot)
    return
  }

  if (viewer === "sioyek") {
    await openSioyekPdf(path, projectRoot)
    return
  }

  if (viewer === "evince") {
    await ensureBridge()
    const child = Bun.spawn(["evince", path], {
      cwd: projectRoot,
      env: childEnv(),
      detached: true,
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    })
    child.unref()
    return
  }

  const child = Bun.spawn(["winc", path], {
    cwd: projectRoot,
    env: childEnv(),
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
  })
  const code = await child.exited
  if (code !== 0) throw new Error(`winc could not open PDF (exit ${code}): ${path}`)
}

function latexArguments(action: LatexAction, config: ProjectConfig): string[] {
  const input = `./${basename(config.root)}`
  if (action === "clean") return ["-c", `-${config.engine}`, input]
  const engineAndOptions = [`-${config.engine}`, ...config.args]
  if (action === "watch") return ["-pvc", "-view=none", ...engineAndOptions, input]
  return [...engineAndOptions, input]
}

async function watchPdf(
  projectRoot: string,
  config: ProjectConfig,
  pdfPath: string,
  ensureBridge: typeof ensureEvinceBridge,
): Promise<() => Promise<void>> {
  if (await validPdf(pdfPath)) {
    await openPdf(projectRoot, pdfPath, config.viewer, ensureBridge)
    return async () => {}
  }

  await mkdir(dirname(pdfPath), { recursive: true })
  let opened = false
  let opening: Promise<void> | null = null
  const attempt = async () => {
    if (opened) return
    opening ??= (async () => {
      if (!(await stablePdf(pdfPath))) return
      await openPdf(projectRoot, pdfPath, config.viewer, ensureBridge)
      opened = true
    })()
    try {
      await opening
    } finally {
      if (!opened) opening = null
    }
  }
  const watcher = watch(dirname(pdfPath), () => {
    void attempt()
  })
  return async () => {
    try {
      await attempt()
    } finally {
      watcher.close()
    }
  }
}

export async function runAction(
  action: LatexAction,
  input: EnsureInput,
  ensureBridge: typeof ensureEvinceBridge = ensureEvinceBridge,
): Promise<number> {
  const ensured = await ensureProjectConfig(input)
  if (ensured.created) {
    console.log(`Created ${ensured.configPath}`)
    console.log(`LaTeX main file: ${ensured.config.root}`)
  }

  const config = ensured.config
  const rootDirectory = resolve(input.projectRoot, dirname(config.root))
  const pdfPath = resolve(input.projectRoot, config.pdf)
  const latexmkBin = resolveLatexmk()
  if (!latexmkBin) {
    console.error(
      "LaTeX: 未找到 latexmk（已检查常见安装目录与 PATH）。请安装 MacTeX / TeX Live 或 Homebrew TeX，确认 latexmk 已安装且可执行。",
    )
    return 127
  }

  const finishOpening = action === "watch"
    ? await watchPdf(input.projectRoot, config, pdfPath, ensureBridge)
    : async () => {}

  const child = Bun.spawn([latexmkBin, ...latexArguments(action, config)], {
    cwd: rootDirectory,
    env: childEnv(),
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  })

  try {
    const code = await child.exited
    if (action === "build" && code === 0) {
      if (!(await validPdf(pdfPath))) {
        console.error(`latexmk succeeded but PDF is missing or incomplete: ${pdfPath}`)
        return 1
      }
      await openPdf(input.projectRoot, pdfPath, config.viewer, ensureBridge)
    }
    return code
  } finally {
    if (action === "watch") await finishOpening()
  }
}

async function runForwardSearch(
  projectRoot: string,
  currentFile: string,
  line: number,
  column: number,
  defaultEngine: Engine,
  defaultViewer?: Viewer,
): Promise<number> {
  const ensured = await ensureProjectConfig({ projectRoot, currentFile, defaultEngine, defaultViewer })
  if (ensured.created) {
    console.log(`Created ${ensured.configPath}`)
    console.log(`LaTeX main file: ${ensured.config.root}`)
  }
  const config = ensured.config
  const pdfPath = resolve(projectRoot, config.pdf)
  const texPath = resolve(currentFile)
  if (config.viewer === "sioyek") {
    const code = await sioyekForwardSearch(projectRoot, pdfPath, texPath, line, column)
    if (code !== 0) {
      console.error(`LaTeX: forward search to Sioyek failed (exit ${code})`)
    }
    return code
  }
  if (config.viewer === "skim") {
    const code = await skimForwardSearch(projectRoot, pdfPath, texPath, line)
    if (code !== 0) {
      console.error(`LaTeX: forward search to Skim failed (exit ${code})`)
    }
    return code
  }
  const scriptPath = process.env.LATEX_PLUGIN_BRIDGE_SCRIPT ?? resolve(import.meta.dir, "evince_bridge.py")
  const child = Bun.spawn(
    [scriptPath, "--forward", pdfPath, texPath, String(line), String(column)],
    {
      env: process.env,
      stdout: "inherit",
      stderr: "inherit",
    },
  )
  const code = await child.exited
  if (code !== 0) {
    console.error(`LaTeX: forward search to Evince failed (exit ${code})`)
  }
  return code
}

function usage(): string {
  return "Usage: latex.ts <build|watch|clean|init-config> --project <directory> [--current <file>] [--engine <pdf|xelatex|lualatex>] [--viewer <inline|evince|skim|sioyek>]; or latex.ts <evince-start|evince-stop>; or latex.ts forward --project <directory> --current <file> --line <line> [--column <column>] [--engine <pdf|xelatex|lualatex>] [--viewer <inline|evince|skim|sioyek>]"
}

export async function main(argv: string[]): Promise<number> {
  try {
    const action = argv[2]
    if (action === "evince-start" || action === "evince-stop") {
      if (argv.length !== 3) throw new Error(usage())
      if (action === "evince-start") {
        const bridge = await ensureEvinceBridge()
        console.log(`Evince reverse-search bridge running as PID ${bridge.pid}`)
      } else {
        const stopped = await stopEvinceBridge()
        console.log(stopped ? "Evince reverse-search bridge stopped" : "Evince reverse-search bridge was not running")
      }
      return 0
    }
    if (action === "forward") {
      let projectRoot: string | undefined
      let currentFile: string | undefined
      let line: number | undefined
      let column = 1
      let defaultEngine: Engine = "pdf"
      let defaultViewer: Viewer | undefined
      for (let index = 3; index < argv.length; index += 2) {
        const flag = argv[index]
        const value = argv[index + 1]
        if (value === undefined) throw new Error(`Missing value for ${flag}\n${usage()}`)
        if (flag === "--project") projectRoot = value
        else if (flag === "--current") currentFile = value
        else if (flag === "--line") line = Number(value)
        else if (flag === "--column") column = Number(value)
        else if (flag === "--engine") {
          if (value !== "pdf" && value !== "xelatex" && value !== "lualatex") throw new Error(`Invalid engine: ${value}`)
          defaultEngine = value
        } else if (flag === "--viewer") {
          if (value !== "inline" && value !== "evince" && value !== "skim" && value !== "sioyek") throw new Error(`Invalid viewer: ${value}`)
          defaultViewer = value
        } else throw new Error(`Unknown argument: ${flag}\n${usage()}`)
      }
      if (projectRoot === undefined) throw new Error(`Missing --project\n${usage()}`)
      if (currentFile === undefined) throw new Error(`Missing --current\n${usage()}`)
      if (!Number.isInteger(line) || line < 1) throw new Error(`Invalid --line\n${usage()}`)
      if (!Number.isInteger(column) || column < 1) throw new Error(`Invalid --column\n${usage()}`)
      return await runForwardSearch(projectRoot, currentFile, line, column, defaultEngine, defaultViewer)
    }
    if (action === "init-config") {
      let projectRoot: string | undefined
      let currentFile: string | undefined
      let defaultEngine: Engine = "pdf"
      let defaultViewer: Viewer | undefined
      for (let index = 3; index < argv.length; index += 2) {
        const flag = argv[index]
        const value = argv[index + 1]
        if (value === undefined) throw new Error(`Missing value for ${flag}\n${usage()}`)
        if (flag === "--project") projectRoot = value
        else if (flag === "--current") currentFile = value
        else if (flag === "--engine") {
          if (value !== "pdf" && value !== "xelatex" && value !== "lualatex") throw new Error(`Invalid engine: ${value}`)
          defaultEngine = value
        } else if (flag === "--viewer") {
          if (value !== "inline" && value !== "evince" && value !== "skim" && value !== "sioyek") throw new Error(`Invalid viewer: ${value}`)
          defaultViewer = value
        } else throw new Error(`Unknown argument: ${flag}\n${usage()}`)
      }
      if (projectRoot === undefined) throw new Error(`Missing --project\n${usage()}`)
      const ensured = await ensureProjectConfig({ projectRoot, currentFile, defaultEngine, defaultViewer })
      if (ensured.created) {
        console.log(`Created ${ensured.configPath}`)
        console.log(`LaTeX main file: ${ensured.config.root}`)
      } else {
        console.log(`LaTeX config already exists: ${ensured.configPath}`)
      }
      return 0
    }
    if (action !== "build" && action !== "watch" && action !== "clean") {
      throw new Error(usage())
    }

    let projectRoot: string | undefined
    let currentFile: string | undefined
    let defaultEngine: Engine | undefined
    let defaultViewer: Viewer | undefined
    for (let index = 3; index < argv.length; index += 2) {
      const flag = argv[index]
      const value = argv[index + 1]
      if (value === undefined) throw new Error(`Missing value for ${flag}\n${usage()}`)
      if (flag === "--project") projectRoot = value
      else if (flag === "--current") currentFile = value
      else if (flag === "--engine") {
        if (value !== "pdf" && value !== "xelatex" && value !== "lualatex") {
          throw new Error(`Invalid engine: ${value}`)
        }
        defaultEngine = value
      } else if (flag === "--viewer") {
        if (value !== "inline" && value !== "evince" && value !== "skim" && value !== "sioyek") {
          throw new Error(`Invalid viewer: ${value}`)
        }
        defaultViewer = value
      } else {
        throw new Error(`Unknown argument: ${flag}\n${usage()}`)
      }
    }
    if (projectRoot === undefined) throw new Error(`Missing --project\n${usage()}`)
    if (defaultEngine === undefined) throw new Error(`Missing --engine\n${usage()}`)

    return await runAction(action, { projectRoot, currentFile, defaultEngine, defaultViewer })
  } catch (error) {
    console.error(`LaTeX: ${(error as Error).message}`)
    return 2
  }
}
