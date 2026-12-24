import { mkdir, readFile, realpath, unlink } from "node:fs/promises"
import { homedir } from "node:os"
import { join, resolve } from "node:path"

export interface BridgeOptions {
  runtimeDir: string
  stateDir: string
  scriptPath: string
}

interface BridgeMetadata {
  pid: number
  scriptPath: string
  startTime: number
}

export function defaultBridgeOptions(): BridgeOptions {
  const uid = process.getuid?.() ?? 1000
  return {
    runtimeDir: process.env.XDG_RUNTIME_DIR ?? `/run/user/${uid}`,
    stateDir: join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state"), "winc"),
    scriptPath: resolve(import.meta.dir, "evince_backsearch.py"),
  }
}

function metadataPath(options: BridgeOptions): string {
  return join(options.runtimeDir, "winc-latex-evince-bridge.json")
}

async function readMetadata(options: BridgeOptions): Promise<BridgeMetadata | null> {
  const raw = await readFile(metadataPath(options), "utf8").catch(() => null)
  if (raw === null) return null
  try {
    const value = JSON.parse(raw)
    if (
      !Number.isInteger(value.pid) || value.pid <= 0 ||
      typeof value.scriptPath !== "string" ||
      !Number.isFinite(value.startTime)
    ) return null
    return value
  } catch {
    return null
  }
}

function processFields(stat: string): string[] {
  return stat.slice(stat.lastIndexOf(")") + 1).trim().split(/\s+/)
}

function processState(stat: string): string {
  return processFields(stat)[0] ?? ""
}

function processStartTime(stat: string): number {
  return Number(processFields(stat)[19])
}

async function verifyBridge(
  options: BridgeOptions,
  metadata: BridgeMetadata | null,
): Promise<BridgeMetadata | null> {
  if (metadata === null) return null
  const [scriptReal, processStat, commandLine] = await Promise.all([
    realpath(options.scriptPath).catch(() => null),
    readFile(`/proc/${metadata.pid}/stat`, "utf8").catch(() => null),
    readFile(`/proc/${metadata.pid}/cmdline`, "utf8").catch(() => null),
  ])
  if (scriptReal === null || processStat === null || commandLine === null) return null
  if (processState(processStat) === "Z") return null
  if (processStartTime(processStat) !== metadata.startTime) return null
  if (metadata.scriptPath !== scriptReal) return null
  if (!commandLine.split("\0").includes(scriptReal)) return null
  return metadata
}

async function removeMetadata(options: BridgeOptions, expectedRaw?: string): Promise<void> {
  if (expectedRaw !== undefined) {
    const current = await readFile(metadataPath(options), "utf8").catch(() => null)
    if (current !== expectedRaw) return
  }
  await unlink(metadataPath(options)).catch((error) => {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  })
}

async function waitForBridge(
  options: BridgeOptions,
  child: ReturnType<typeof Bun.spawn>,
): Promise<BridgeMetadata> {
  for (let attempt = 0; attempt < 80; attempt++) {
    const metadata = await verifyBridge(options, await readMetadata(options))
    if (metadata !== null) return metadata
    if (child.exitCode !== null) {
      throw new Error(`Evince bridge exited before startup (exit ${child.exitCode})`)
    }
    await Bun.sleep(25)
  }
  if (child.exitCode === null) {
    child.kill()
    await child.exited
  }
  throw new Error("Timed out waiting for Evince bridge metadata")
}

export async function ensureEvinceBridge(
  options: BridgeOptions = defaultBridgeOptions(),
): Promise<{ pid: number; alreadyRunning: boolean }> {
  const existing = await verifyBridge(options, await readMetadata(options))
  if (existing !== null) return { pid: existing.pid, alreadyRunning: true }

  await removeMetadata(options)
  await mkdir(options.runtimeDir, { recursive: true, mode: 0o700 })
  await mkdir(options.stateDir, { recursive: true })
  const child = Bun.spawn(["python3", options.scriptPath], {
    env: {
      ...process.env,
      XDG_RUNTIME_DIR: options.runtimeDir,
      XDG_STATE_HOME: options.stateDir,
    },
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  })
  child.unref()
  try {
    const metadata = await waitForBridge(options, child)
    return { pid: metadata.pid, alreadyRunning: child.exitCode === 0 }
  } catch (error) {
    if (await verifyBridge(options, await readMetadata(options)) === null) {
      await removeMetadata(options)
    }
    throw error
  }
}

async function isRunning(pid: number): Promise<boolean> {
  const stat = await readFile(`/proc/${pid}/stat`, "utf8").catch(() => null)
  return stat !== null && processState(stat) !== "Z"
}

export async function stopEvinceBridge(
  options: BridgeOptions = defaultBridgeOptions(),
): Promise<boolean> {
  const path = metadataPath(options)
  const raw = await readFile(path, "utf8").catch(() => null)
  if (raw === null) return false
  const metadata = await readMetadata(options)
  const verified = await verifyBridge(options, metadata)
  if (verified === null) {
    await removeMetadata(options, raw)
    return false
  }

  process.kill(verified.pid, "SIGTERM")
  for (let attempt = 0; attempt < 80; attempt++) {
    if (!(await isRunning(verified.pid))) {
      await removeMetadata(options, raw)
      return true
    }
    await Bun.sleep(25)
  }
  throw new Error(`Evince bridge did not stop after SIGTERM: ${verified.pid}`)
}
