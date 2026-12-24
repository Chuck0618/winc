import { lstat, mkdir, readFile, readdir, realpath, stat, writeFile } from "node:fs/promises"
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path"

export type Engine = "pdf" | "xelatex" | "lualatex"
export type Viewer = "inline" | "evince"

export interface ProjectConfig {
  version: 1
  root: string
  engine: Engine
  pdf: string
  viewer: Viewer
  args: string[]
}

export interface EnsureInput {
  projectRoot: string
  currentFile?: string
  defaultEngine: Engine
  defaultViewer?: Viewer
}

export interface EnsuredConfig {
  config: ProjectConfig
  configPath: string
  created: boolean
}

interface Candidate {
  absolutePath: string
  relativePath: string
  mtimeMs: number
}

const ignoredDirectories = new Set([
  ".git",
  ".winc",
  "node_modules",
  "dist",
  "build",
  "out",
])

const defaultArgs = ["-interaction=nonstopmode", "-file-line-error", "-synctex=1"]

async function scan(directory: string, root: string): Promise<Candidate[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const found: Candidate[] = []

  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    const absolutePath = join(directory, entry.name)
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) {
        found.push(...await scan(absolutePath, root))
      }
      continue
    }
    if (!entry.isFile() || extname(entry.name) !== ".tex") continue
    const metadata = await stat(absolutePath)
    found.push({
      absolutePath,
      relativePath: relative(root, absolutePath).split(sep).join("/"),
      mtimeMs: metadata.mtimeMs,
    })
  }
  return found
}

function newest(candidates: Candidate[], currentFile?: string): Candidate {
  const current = currentFile === undefined ? undefined : resolve(currentFile)
  return [...candidates].sort((a, b) => {
    if (a.mtimeMs !== b.mtimeMs) return b.mtimeMs - a.mtimeMs
    const aCurrent = current !== undefined && resolve(a.absolutePath) === current
    const bCurrent = current !== undefined && resolve(b.absolutePath) === current
    if (aCurrent !== bCurrent) return aCurrent ? -1 : 1
    return a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0
  })[0]!
}

function insideProject(projectRoot: string, path: string): boolean {
  const rel = relative(projectRoot, path)
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel))
}

function projectPath(projectRoot: string, value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0 || value.includes("\0")) {
    throw new Error(`LaTeX config field ${field} must be a non-empty path string`)
  }
  const portable = value.replaceAll("\\", "/")
  if (
    isAbsolute(value) ||
    portable.startsWith("/") ||
    /^[A-Za-z]:\//.test(portable) ||
    portable.split("/").includes("..")
  ) {
    throw new Error(`LaTeX config path escapes the project: ${value}`)
  }
  const absolutePath = resolve(projectRoot, portable)
  if (!insideProject(resolve(projectRoot), absolutePath)) {
    throw new Error(`LaTeX config path escapes the project: ${value}`)
  }
  return absolutePath
}

async function readExistingConfig(
  raw: string,
  input: EnsureInput,
  configPath: string,
): Promise<EnsuredConfig> {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch (error) {
    throw new Error(`Invalid JSON in LaTeX config ${configPath}: ${(error as Error).message}`)
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`LaTeX config must be a JSON object: ${configPath}`)
  }
  const object = value as Record<string, unknown>
  const allowed = new Set(["version", "root", "engine", "pdf", "viewer", "args"])
  const unknown = Object.keys(object).filter((key) => !allowed.has(key))
  if (unknown.length > 0) {
    throw new Error(`Unknown field in LaTeX config: ${unknown.join(", ")}`)
  }
  if (object.version !== undefined && object.version !== 1) {
    throw new Error("LaTeX config version must be 1")
  }

  const rootPath = projectPath(input.projectRoot, object.root, "root")
  if (extname(rootPath) !== ".tex") {
    throw new Error("LaTeX config root must name a .tex file")
  }
  const rootStat = await stat(rootPath).catch(() => {
    throw new Error(`LaTeX main file does not exist: ${object.root as string}`)
  })
  if (!rootStat.isFile()) {
    throw new Error(`LaTeX main path is not a file: ${object.root as string}`)
  }
  const [projectReal, rootReal] = await Promise.all([
    realpath(input.projectRoot),
    realpath(rootPath),
  ])
  if (!insideProject(projectReal, rootReal)) {
    throw new Error(`LaTeX main symlink escapes the project: ${object.root as string}`)
  }

  const engine = object.engine === undefined ? input.defaultEngine : object.engine
  if (engine !== "pdf" && engine !== "xelatex" && engine !== "lualatex") {
    throw new Error(`Invalid LaTeX engine: ${String(engine)}; expected pdf, xelatex or lualatex`)
  }
  const root = relative(input.projectRoot, rootPath).split(sep).join("/")
  const pdfPath = projectPath(
    input.projectRoot,
    object.pdf === undefined ? `${root.slice(0, -4)}.pdf` : object.pdf,
    "pdf",
  )
  const pdfReal = await realpath(pdfPath).catch(() => null)
  const pdfParentReal = await realpath(dirname(pdfPath)).catch(() => null)
  if (
    (pdfReal !== null && !insideProject(projectReal, pdfReal)) ||
    (pdfParentReal !== null && !insideProject(projectReal, pdfParentReal))
  ) {
    throw new Error(`LaTeX PDF path or symlink escapes the project: ${String(object.pdf)}`)
  }
  const viewer = object.viewer === undefined
    ? (input.defaultViewer ?? "inline")
    : object.viewer
  if (viewer !== "inline" && viewer !== "evince") {
    throw new Error(`Invalid LaTeX viewer: ${String(viewer)}; expected inline or evince`)
  }
  const args = object.args === undefined ? defaultArgs : object.args
  if (
    !Array.isArray(args) ||
    args.some((argument) => typeof argument !== "string" || argument.includes("\0"))
  ) {
    throw new Error("LaTeX config field args must be an array of strings")
  }

  return {
    config: {
      version: 1,
      root,
      engine,
      pdf: relative(input.projectRoot, pdfPath).split(sep).join("/"),
      viewer,
      args: [...args],
    },
    configPath,
    created: false,
  }
}

export async function ensureProjectConfig(input: EnsureInput): Promise<EnsuredConfig> {
  const metadata = await stat(input.projectRoot).catch(() => {
    throw new Error(`LaTeX project directory does not exist: ${input.projectRoot}`)
  })
  if (!metadata.isDirectory()) {
    throw new Error(`LaTeX project path is not a directory: ${input.projectRoot}`)
  }

  const configDirectory = join(input.projectRoot, ".winc")
  const configDirectoryStat = await lstat(configDirectory).catch((error) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
    throw error
  })
  if (configDirectoryStat?.isSymbolicLink()) {
    throw new Error(`LaTeX config directory must not be a symlink: ${configDirectory}`)
  }
  if (configDirectoryStat && !configDirectoryStat.isDirectory()) {
    throw new Error(`LaTeX config path is not a directory: ${configDirectory}`)
  }
  if (configDirectoryStat) {
    const [projectReal, configDirectoryReal] = await Promise.all([
      realpath(input.projectRoot),
      realpath(configDirectory),
    ])
    if (!insideProject(projectReal, configDirectoryReal)) {
      throw new Error(`LaTeX config directory escapes the project: ${configDirectory}`)
    }
  }

  const configPath = join(configDirectory, "latex.json")
  try {
    const raw = await readFile(configPath, "utf8")
    return await readExistingConfig(raw, input, configPath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  }

  const candidates = await scan(input.projectRoot, input.projectRoot)
  if (candidates.length === 0) {
    throw new Error(`No .tex files found in LaTeX project: ${input.projectRoot}`)
  }
  const selected = newest(candidates, input.currentFile)
  const config: ProjectConfig = {
    version: 1,
    root: selected.relativePath,
    engine: input.defaultEngine,
    pdf: `${selected.relativePath.slice(0, -4)}.pdf`,
    viewer: input.defaultViewer ?? "inline",
    args: [...defaultArgs],
  }

  await mkdir(dirname(configPath), { recursive: true })
  try {
    await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, { flag: "wx" })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
    const raw = await readFile(configPath, "utf8")
    return readExistingConfig(raw, input, configPath)
  }
  return { config, configPath, created: true }
}
