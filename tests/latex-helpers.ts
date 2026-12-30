import { chmod, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

export async function withTempDir(
  run: (directory: string) => Promise<void>,
  prefix = "winc-latex-",
): Promise<void> {
  const directory = await mkdtemp(join("/tmp/opencode", prefix))
  try {
    await run(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

export async function writeTex(
  projectRoot: string,
  relativePath: string,
  mtimeSeconds: number,
  contents = `% ${relativePath}\n`,
): Promise<string> {
  const path = join(projectRoot, relativePath)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, contents)
  await utimes(path, mtimeSeconds, mtimeSeconds)
  return path
}

export async function writeProjectConfig(projectRoot: string, raw: string): Promise<string> {
  const path = join(projectRoot, ".winc", "latex.json")
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, raw)
  return path
}

export interface FakePrograms {
  latexLog: string
  wincLog: string
  evinceLog: string
  pythonLog?: string
}

export async function withFakePrograms(
  projectRoot: string,
  options: {
    latexExit?: number
    createPdf?: string
    pdfContents?: string
    pdfChunks?: string[]
    checkPdf?: boolean
    evinceStayAlive?: boolean
    recordPgid?: boolean
    includeEvince?: boolean
    includePython?: boolean
    isolatedPath?: boolean
  },
  run: (programs: FakePrograms) => Promise<void>,
): Promise<void> {
  const directory = join(projectRoot, ".fake")
  const bin = join(directory, "bin")
  await mkdir(bin, { recursive: true })
  const latexLog = join(directory, "latexmk.ndjson")
  const wincLog = join(directory, "winc.ndjson")
  const evinceLog = join(directory, "evince.ndjson")
  const pythonLog = options.includePython ? join(directory, "python.ndjson") : undefined
  const latexExit = options.latexExit ?? 0
  const createPdf = options.createPdf
  const pdfContents = options.pdfContents ?? "%PDF-1.4\n% fake\n%%EOF\n"
  const pdfChunks = options.pdfChunks
  const checkPdf = options.checkPdf === true
  const includeEvince = options.includeEvince !== false

  const latexSource = `#!/usr/bin/env bun
import { appendFile, mkdir, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
await appendFile(${JSON.stringify(latexLog)}, JSON.stringify({ argv: Bun.argv.slice(2), cwd: process.cwd() }) + "\\n")
const pdf = ${JSON.stringify(createPdf)}
if (pdf) {
  await mkdir(dirname(pdf), { recursive: true })
  const chunks = ${JSON.stringify(pdfChunks)}
  if (chunks) {
    await writeFile(pdf, chunks[0])
    for (const chunk of chunks.slice(1)) {
      await Bun.sleep(40)
      await appendFile(pdf, chunk)
    }
  } else {
    await writeFile(pdf, ${JSON.stringify(pdfContents)})
  }
}
process.exit(${latexExit})
`
  const wincSource = `#!/usr/bin/env bun
import { appendFile, readFile } from "node:fs/promises"
const record = { argv: Bun.argv.slice(2), cwd: process.cwd() }
if (${checkPdf}) {
  const contents = await readFile(record.argv[0], "utf8").catch(() => "")
  record.complete = contents.startsWith("%PDF-") && contents.includes("%%EOF")
}
await appendFile(${JSON.stringify(wincLog)}, JSON.stringify(record) + "\\n")
`
  const evinceSource = `#!/usr/bin/env bun
import { appendFile, readFile } from "node:fs/promises"
const record = { argv: Bun.argv.slice(2), cwd: process.cwd() }
if (${options.recordPgid === true}) {
  const stat = await readFile("/proc/self/stat", "utf8")
  record.pgid = Number(stat.slice(stat.lastIndexOf(")") + 1).trim().split(/\\s+/)[2])
}
await appendFile(${JSON.stringify(evinceLog)}, JSON.stringify(record) + "\\n")
if (${options.evinceStayAlive === true}) await Bun.sleep(1000)
`
  const pythonSource = `#!/usr/bin/env bun
import { appendFile } from "node:fs/promises"
const record = { argv: Bun.argv.slice(2), cwd: process.cwd() }
await appendFile(${JSON.stringify(pythonLog)}, JSON.stringify(record) + "\\n")
`
  const latexmk = join(bin, "latexmk")
  const winc = join(bin, "winc")
  const evince = join(bin, "evince")
  const python3 = join(bin, "python3")
  await writeFile(latexmk, latexSource)
  await writeFile(winc, wincSource)
  await chmod(latexmk, 0o755)
  await chmod(winc, 0o755)
  if (includeEvince) {
    await writeFile(evince, evinceSource)
    await chmod(evince, 0o755)
  }
  if (options.includePython && pythonLog) {
    await writeFile(python3, pythonSource)
    await chmod(python3, 0o755)
  }

  const oldPath = process.env.PATH ?? ""
  const oldPython = process.env.LATEX_PLUGIN_PYTHON
  const executablePath = `${bin}:${dirname(process.execPath)}`
  process.env.PATH = options.isolatedPath ? executablePath : `${executablePath}:${oldPath}`
  if (options.includePython) {
    process.env.LATEX_PLUGIN_PYTHON = python3
  }
  try {
    await run({ latexLog, wincLog, evinceLog, pythonLog })
  } finally {
    process.env.PATH = oldPath
    if (oldPython === undefined) delete process.env.LATEX_PLUGIN_PYTHON
    else process.env.LATEX_PLUGIN_PYTHON = oldPython
  }
}

export async function readFakeLog(
  path: string,
): Promise<Array<{ argv: string[]; cwd: string; complete?: boolean; pgid?: number }>> {
  const raw = await readFile(path, "utf8").catch(() => "")
  return raw.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line))
}
