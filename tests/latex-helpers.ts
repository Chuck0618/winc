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
  bridgeLog?: string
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
    includeBridgeScript?: boolean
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
  const bridgeLog = options.includeBridgeScript ? join(directory, "bridge.ndjson") : undefined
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
  const bridgeSource = `#!/usr/bin/env bash
printf '{"argv":[' > ${JSON.stringify(bridgeLog)}
sep=''
for arg in "$@"; do
  printf '%s"%s"' "$sep" "$arg" >> ${JSON.stringify(bridgeLog)}
  sep=','
done
printf '],"cwd":"%s"}\\n' "$PWD" >> ${JSON.stringify(bridgeLog)}
`
  const latexmk = join(bin, "latexmk")
  const winc = join(bin, "winc")
  const evince = join(bin, "evince")
  const bridgeScript = join(directory, "evince_bridge.sh")
  await writeFile(latexmk, latexSource)
  await writeFile(winc, wincSource)
  await chmod(latexmk, 0o755)
  await chmod(winc, 0o755)
  if (includeEvince) {
    await writeFile(evince, evinceSource)
    await chmod(evince, 0o755)
  }
  if (options.includeBridgeScript && bridgeLog) {
    await writeFile(bridgeScript, bridgeSource)
    await chmod(bridgeScript, 0o755)
  }

  const oldPath = process.env.PATH ?? ""
  const oldBridgeScript = process.env.LATEX_PLUGIN_BRIDGE_SCRIPT
  const executablePath = `${bin}:${dirname(process.execPath)}`
  process.env.PATH = options.isolatedPath ? executablePath : `${executablePath}:${oldPath}`
  if (options.includeBridgeScript) {
    process.env.LATEX_PLUGIN_BRIDGE_SCRIPT = bridgeScript
  }
  try {
    await run({ latexLog, wincLog, evinceLog, bridgeLog })
  } finally {
    process.env.PATH = oldPath
    if (oldBridgeScript === undefined) delete process.env.LATEX_PLUGIN_BRIDGE_SCRIPT
    else process.env.LATEX_PLUGIN_BRIDGE_SCRIPT = oldBridgeScript
  }
}

export async function readFakeLog(
  path: string,
): Promise<Array<{ argv: string[]; cwd: string; complete?: boolean; pgid?: number }>> {
  const raw = await readFile(path, "utf8").catch(() => "")
  return raw.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line))
}

export interface FakeSkim {
  openLog: string
  displaylineLog: string
}

export async function withFakeSkim(
  projectRoot: string,
  options: { openExit?: number; displaylineExit?: number } = {},
  run: (skim: FakeSkim) => Promise<void>,
): Promise<void> {
  const directory = join(projectRoot, ".fake-skim")
  await mkdir(directory, { recursive: true })
  const openLog = join(directory, "skim-open.ndjson")
  const displaylineLog = join(directory, "skim-displayline.ndjson")

  const makeScript = (logPath: string, exitCode: number) =>
    `#!/usr/bin/env bun
import { appendFile } from "node:fs/promises"
await appendFile(${JSON.stringify(logPath)}, JSON.stringify({ argv: Bun.argv.slice(2), cwd: process.cwd() }) + "\\n")
process.exit(${exitCode})
`

  const openScript = join(directory, "skim-open")
  const displaylineScript = join(directory, "skim-displayline")
  await writeFile(openScript, makeScript(openLog, options.openExit ?? 0))
  await writeFile(displaylineScript, makeScript(displaylineLog, options.displaylineExit ?? 0))
  await chmod(openScript, 0o755)
  await chmod(displaylineScript, 0o755)

  const oldOpen = process.env.LATEX_PLUGIN_SKIM_OPEN
  const oldDisplayline = process.env.LATEX_PLUGIN_SKIM_DISPLAYLINE
  process.env.LATEX_PLUGIN_SKIM_OPEN = openScript
  process.env.LATEX_PLUGIN_SKIM_DISPLAYLINE = displaylineScript
  try {
    await run({ openLog, displaylineLog })
  } finally {
    if (oldOpen === undefined) delete process.env.LATEX_PLUGIN_SKIM_OPEN
    else process.env.LATEX_PLUGIN_SKIM_OPEN = oldOpen
    if (oldDisplayline === undefined) delete process.env.LATEX_PLUGIN_SKIM_DISPLAYLINE
    else process.env.LATEX_PLUGIN_SKIM_DISPLAYLINE = oldDisplayline
  }
}

export interface FakeSioyek {
  sioyekLog: string
}

export async function withFakeSioyek(
  projectRoot: string,
  run: (sioyek: FakeSioyek) => Promise<void>,
): Promise<void> {
  const directory = join(projectRoot, ".fake-sioyek")
  await mkdir(directory, { recursive: true })
  const sioyekLog = join(directory, "sioyek.ndjson")

  const script = join(directory, "sioyek")
  await writeFile(
    script,
    `#!/usr/bin/env bun
import { appendFile } from "node:fs/promises"
await appendFile(${JSON.stringify(sioyekLog)}, JSON.stringify({ argv: Bun.argv.slice(2), cwd: process.cwd() }) + "\\n")
process.exit(0)
`,
  )
  await chmod(script, 0o755)

  const oldSioyek = process.env.LATEX_PLUGIN_SIOYEK
  process.env.LATEX_PLUGIN_SIOYEK = script
  try {
    await run({ sioyekLog })
  } finally {
    if (oldSioyek === undefined) delete process.env.LATEX_PLUGIN_SIOYEK
    else process.env.LATEX_PLUGIN_SIOYEK = oldSioyek
  }
}
