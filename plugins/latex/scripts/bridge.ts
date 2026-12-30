import { existsSync } from "node:fs"
import { mkdir, readFile, realpath, rmdir, stat, unlink, writeFile } from "node:fs/promises"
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

export function pythonWithGi(): string {
  if (process.env.LATEX_PLUGIN_PYTHON) return process.env.LATEX_PLUGIN_PYTHON
  // Prefer the system Python where PyGObject is installed by the OS package manager.
  // Winc's command runner may put a different Python in PATH that lacks gi.
  for (const candidate of ["/usr/bin/python3", "/usr/local/bin/python3"]) {
    if (existsSync(candidate)) return candidate
  }
  return "python3"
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

async function removeMetadata(options: BridgeOptions, expectedRaw: string | null): Promise<void> {
  const current = await readFile(metadataPath(options), "utf8").catch(() => null)
  if (current !== expectedRaw) return
  await unlink(metadataPath(options)).catch((error) => {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  })
}

async function startupFailure(options: BridgeOptions, code: number | null): Promise<Error> {
  const logPath = join(options.stateDir, "evince-backsearch.log")
  const size = await stat(logPath).then((metadata) => metadata.size).catch(() => 0)
  const raw = size === 0
    ? ""
    : await Bun.file(logPath).slice(Math.max(0, size - 8000), size).text()
  const detail = raw.trim().split("\n").filter(Boolean).at(-1) ?? "no startup log entry"
  return new Error(
    `Evince bridge startup failed (exit ${code ?? "timeout"}): ${detail}; log: ${logPath}`,
  )
}

async function waitForBridge(
  options: BridgeOptions,
  child: ReturnType<typeof Bun.spawn>,
): Promise<BridgeMetadata> {
  for (let attempt = 0; attempt < 80; attempt++) {
    const metadata = await verifyBridge(options, await readMetadata(options))
    if (metadata !== null) return metadata
    if (child.exitCode !== null && child.exitCode !== 0) {
      throw await startupFailure(options, child.exitCode)
    }
    await Bun.sleep(25)
  }
  if (child.exitCode === null) {
    child.kill()
    await child.exited
  }
  throw await startupFailure(options, child.exitCode)
}

function managerLockPath(options: BridgeOptions): string {
  return join(options.runtimeDir, "winc-latex-evince-bridge.manager")
}

async function releaseManagerLock(path: string): Promise<void> {
  await unlink(join(path, "owner")).catch(() => {})
  await rmdir(path).catch((error) => {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  })
}

async function acquireManagerLock(options: BridgeOptions): Promise<() => Promise<void>> {
  await mkdir(options.runtimeDir, { recursive: true, mode: 0o700 })
  const path = managerLockPath(options)
  for (let attempt = 0; attempt < 200; attempt++) {
    try {
      await mkdir(path)
      await writeFile(join(path, "owner"), String(process.pid), { flag: "wx" })
      return () => releaseManagerLock(path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
    }

    const ownerPath = join(path, "owner")
    const owner = Number(await readFile(ownerPath, "utf8").catch(() => ""))
    if (Number.isInteger(owner) && owner > 0 && !(await isRunning(owner))) {
      await releaseManagerLock(path)
    } else if (owner === 0) {
      const metadata = await stat(path).catch(() => null)
      if (metadata !== null && Date.now() - metadata.mtimeMs > 5000) {
        await releaseManagerLock(path)
      }
    }
    await Bun.sleep(25)
  }
  throw new Error("Timed out waiting for the Evince bridge manager lock")
}

async function withManagerLock<T>(
  options: BridgeOptions,
  operation: () => Promise<T>,
): Promise<T> {
  const release = await acquireManagerLock(options)
  try {
    return await operation()
  } finally {
    await release()
  }
}

async function ensureEvinceBridgeLocked(
  options: BridgeOptions,
): Promise<{ pid: number; alreadyRunning: boolean }> {
  const raw = await readFile(metadataPath(options), "utf8").catch(() => null)
  const metadata = await readMetadata(options)
  const existing = await verifyBridge(options, metadata)
  if (existing !== null) return { pid: existing.pid, alreadyRunning: true }

  // The recorded script path may differ (e.g. an older plugin copy), but if the
  // PID is still alive and holds the lock, reuse it instead of spawning a
  // second process that would immediately exit 0.
  if (metadata !== null && (await isRunning(metadata.pid))) {
    return { pid: metadata.pid, alreadyRunning: true }
  }

  await removeMetadata(options, raw)
  await mkdir(options.runtimeDir, { recursive: true, mode: 0o700 })
  await mkdir(options.stateDir, { recursive: true })
  const python = pythonWithGi()
  const child = Bun.spawn([python, options.scriptPath], {
    detached: true,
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
    const raw = await readFile(metadataPath(options), "utf8").catch(() => null)
    if (await verifyBridge(options, await readMetadata(options)) === null) {
      await removeMetadata(options, raw)
    }
    throw error
  }
}

export async function ensureEvinceBridge(
  options: BridgeOptions = defaultBridgeOptions(),
): Promise<{ pid: number; alreadyRunning: boolean }> {
  return withManagerLock(options, () => ensureEvinceBridgeLocked(options))
}

async function isRunning(pid: number): Promise<boolean> {
  const stat = await readFile(`/proc/${pid}/stat`, "utf8").catch(() => null)
  return stat !== null && processState(stat) !== "Z"
}

async function stopEvinceBridgeLocked(options: BridgeOptions): Promise<boolean> {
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

export async function stopEvinceBridge(
  options: BridgeOptions = defaultBridgeOptions(),
): Promise<boolean> {
  return withManagerLock(options, () => stopEvinceBridgeLocked(options))
}
