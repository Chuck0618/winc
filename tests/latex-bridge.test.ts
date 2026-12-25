import { expect, test } from "bun:test"
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import {
  defaultBridgeOptions,
  ensureEvinceBridge,
  stopEvinceBridge,
  toggleEvinceBridge,
  type BridgeOptions,
} from "../plugins/latex/scripts/bridge"
import { withTempDir } from "./latex-helpers"

const pluginBridge = resolve(import.meta.dir, "../plugins/latex/scripts/evince_backsearch.py")
const metadataName = "winc-latex-evince-bridge.json"

async function exists(path: string): Promise<boolean> {
  return Bun.file(path).exists()
}

async function withBridgeOptions(
  run: (options: BridgeOptions) => Promise<void>,
  scriptPath = pluginBridge,
): Promise<void> {
  await withTempDir(async (root) => {
    const runtimeDir = join(root, "runtime")
    const stateDir = join(root, "state")
    await mkdir(runtimeDir, { recursive: true })
    await mkdir(stateDir, { recursive: true })

    const daemon = Bun.spawnSync([
      "dbus-daemon",
      "--session",
      "--fork",
      "--print-address=1",
      "--print-pid=1",
      `--address=unix:path=${join(root, "bus")}`,
    ])
    const [address, pidText] = daemon.stdout.toString().trim().split("\n")
    const dbusPid = Number(pidText)
    const options = { runtimeDir, stateDir, scriptPath }
    const oldBus = process.env.DBUS_SESSION_BUS_ADDRESS
    process.env.DBUS_SESSION_BUS_ADDRESS = address
    try {
      await run(options)
    } finally {
      await stopEvinceBridge(options).catch(() => false)
      if (oldBus === undefined) delete process.env.DBUS_SESSION_BUS_ADDRESS
      else process.env.DBUS_SESSION_BUS_ADDRESS = oldBus
      process.kill(dbusPid, "SIGTERM")
    }
  })
}

function spawnOtherProcess() {
  return Bun.spawn(["python3", "-c", "import time; time.sleep(30)"], {
    env: process.env,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  })
}

function assertAlive(pid: number): void {
  expect(() => process.kill(pid, 0)).not.toThrow()
}

async function processGroup(pid: number): Promise<number> {
  const stat = await readFile(`/proc/${pid}/stat`, "utf8")
  return Number(stat.slice(stat.lastIndexOf(")") + 1).trim().split(/\s+/)[2])
}

test("start creates one bridge and repeated start reuses it", async () => {
  await withBridgeOptions(async (options) => {
    const raw = '{"root":"main.tex"}\n'
    const configPath = join(options.stateDir, "..", ".winc", "latex.json")
    await mkdir(join(options.stateDir, "..", ".winc"), { recursive: true })
    await writeFile(configPath, raw)

    const first = await ensureEvinceBridge(options)
    const second = await ensureEvinceBridge(options)
    expect(first.alreadyRunning).toBe(false)
    expect(second).toEqual({ pid: first.pid, alreadyRunning: true })
    assertAlive(first.pid)
    const log = await readFile(join(options.stateDir, "evince-backsearch.log"), "utf8")
    expect(log).not.toContain("PyGIDeprecationWarning")

    expect(await stopEvinceBridge(options)).toBe(true)
    expect(await stopEvinceBridge(options)).toBe(false)
    expect(await readFile(configPath, "utf8")).toBe(raw)
  })
})

test("stale metadata is handled without killing another process", async () => {
  await withBridgeOptions(async (options) => {
    const other = spawnOtherProcess()
    const metadata = join(options.runtimeDir, metadataName)
    await writeFile(metadata, JSON.stringify({
      pid: other.pid,
      scriptPath: options.scriptPath,
      startTime: 0,
    }))

    expect(await stopEvinceBridge(options)).toBe(false)
    assertAlive(other.pid)
    expect(await exists(metadata)).toBe(false)
    other.kill()
    await other.exited
  })
})

test("wrong script path or process start identity is never killed", async () => {
  await withBridgeOptions(async (options) => {
    for (const metadataValue of [
      { scriptPath: "/tmp/not-the-plugin-bridge.py", startTime: 0 },
      { scriptPath: options.scriptPath, startTime: 0 },
    ]) {
      const other = spawnOtherProcess()
      const metadata = join(options.runtimeDir, metadataName)
      await writeFile(metadata, JSON.stringify({ pid: other.pid, ...metadataValue }))

      expect(await stopEvinceBridge(options)).toBe(false)
      assertAlive(other.pid)
      other.kill()
      await other.exited
    }
  })
})

test("failed startup returns an error and leaves no live metadata", async () => {
  await withTempDir(async (root) => {
    const options = {
      runtimeDir: join(root, "runtime"),
      stateDir: join(root, "state"),
      scriptPath: join(root, "missing.py"),
    }
    await mkdir(options.runtimeDir, { recursive: true })
    await mkdir(options.stateDir, { recursive: true })
    await expect(ensureEvinceBridge(options)).rejects.toThrow(/bridge|start|exit|metadata/i)
    expect(await exists(join(options.runtimeDir, metadataName))).toBe(false)
  })
})

test("start and stop never create or modify .winc/latex.json", async () => {
  await withBridgeOptions(async (options) => {
    const project = join(options.stateDir, "..", "project")
    const configPath = join(project, ".winc", "latex.json")
    const raw = '{"root":"main.tex"}\n'
    await mkdir(join(project, ".winc"), { recursive: true })
    await writeFile(configPath, raw)

    await ensureEvinceBridge(options)
    expect(await stopEvinceBridge(options)).toBe(true)
    expect(await readFile(configPath, "utf8")).toBe(raw)
  })
})

test("bridge runs outside the helper process group", async () => {
  await withBridgeOptions(async (options) => {
    const bridge = await ensureEvinceBridge(options)
    expect(await processGroup(bridge.pid)).not.toBe(await processGroup(process.pid))
    expect(await stopEvinceBridge(options)).toBe(true)
  })
})

test("concurrent starts preserve one tracked bridge", async () => {
  await withBridgeOptions(async (options) => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => ensureEvinceBridge(options)),
    )
    expect(new Set(results.map((result) => result.pid)).size).toBe(1)
    expect(results.filter((result) => !result.alreadyRunning).length).toBe(1)
    expect(await exists(join(options.runtimeDir, metadataName))).toBe(true)
    expect(await stopEvinceBridge(options)).toBe(true)
  })
})

test("start requested during stop leaves one running tracked bridge", async () => {
  await withBridgeOptions(async (options) => {
    await ensureEvinceBridge(options)
    const stopping = stopEvinceBridge(options)
    await Bun.sleep(10)
    const starting = ensureEvinceBridge(options)
    const [stopped, started] = await Promise.all([stopping, starting])
    expect(stopped).toBe(true)
    assertAlive(started.pid)
    expect(await exists(join(options.runtimeDir, metadataName))).toBe(true)
    expect(await stopEvinceBridge(options)).toBe(true)
  })
})

test("default bridge options append winc to XDG_STATE_HOME", () => {
  const old = process.env.XDG_STATE_HOME
  process.env.XDG_STATE_HOME = "/tmp/opencode/custom-state"
  try {
    expect(defaultBridgeOptions().stateDir).toBe("/tmp/opencode/custom-state/winc")
  } finally {
    if (old === undefined) delete process.env.XDG_STATE_HOME
    else process.env.XDG_STATE_HOME = old
  }
})

test("missing GI reports a dependency error and preserves the startup log", async () => {
  await withBridgeOptions(async (options) => {
    const bin = join(options.stateDir, "fake-bin")
    await mkdir(bin, { recursive: true })
    const python = join(bin, "python3")
    await writeFile(python, "#!/bin/sh\nexec /usr/bin/python3 -S \"$@\"\n")
    await chmod(python, 0o755)
    const oldPath = process.env.PATH
    process.env.PATH = `${bin}:/usr/bin`
    try {
      await expect(ensureEvinceBridge(options)).rejects.toThrow(/gi|gio|evince-backsearch\.log/i)
      const log = await readFile(join(options.stateDir, "evince-backsearch.log"), "utf8")
      expect(log).toMatch(/No module named.*gi|gi.*available|Gio/i)
    } finally {
      if (oldPath === undefined) delete process.env.PATH
      else process.env.PATH = oldPath
    }
  })
})

test("missing Winc reports the reason and log location", async () => {
  await withTempDir(async (fixtureRoot) => {
    const source = await readFile(pluginBridge, "utf8")
    const fixture = join(fixtureRoot, "evince_backsearch.py")
    const modified = source.replace(
      'return shutil.which("winc") or "/usr/bin/winc"',
      'return "/nonexistent/winc"',
    )
    expect(modified).not.toBe(source)
    await writeFile(fixture, modified)

    await withBridgeOptions(async (options) => {
      await expect(ensureEvinceBridge(options)).rejects.toThrow(
        /winc.*(not found|exist)|evince-backsearch\.log/i,
      )
      const log = await readFile(join(options.stateDir, "evince-backsearch.log"), "utf8")
      expect(log).toMatch(/winc.*(not found|exist)/i)
    }, fixture)
  })
})

test("CLI evince start and stop need no project or engine arguments", async () => {
  await withBridgeOptions(async (options) => {
    const cli = resolve(import.meta.dir, "../plugins/latex/scripts/latex.ts")
    for (const action of ["evince-start", "evince-stop"]) {
      const child = Bun.spawn([process.execPath, cli, action], {
        env: {
          ...process.env,
          XDG_RUNTIME_DIR: options.runtimeDir,
          XDG_STATE_HOME: options.stateDir,
        },
        stdout: "pipe",
        stderr: "pipe",
      })
      expect(await child.exited).toBe(0)
    }
  })
})

test("toggle starts a stopped bridge and stops a running bridge", async () => {
  await withBridgeOptions(async (options) => {
    const raw = '{"root":"main.tex"}\n'
    const configPath = join(options.stateDir, "..", ".winc", "latex.json")
    await mkdir(join(options.stateDir, "..", ".winc"), { recursive: true })
    await writeFile(configPath, raw)

    const first = await toggleEvinceBridge(options)
    expect(first.started).toBe(true)
    expect(first.pid).toBeGreaterThan(0)
    assertAlive(first.pid!)

    const second = await toggleEvinceBridge(options)
    expect(second.started).toBe(false)
    expect(second.pid).toBeUndefined()

    expect(await readFile(configPath, "utf8")).toBe(raw)
  })
})

test("CLI evince toggle needs no project or engine arguments", async () => {
  await withBridgeOptions(async (options) => {
    const cli = resolve(import.meta.dir, "../plugins/latex/scripts/latex.ts")
    for (let index = 0; index < 2; index++) {
      const child = Bun.spawn([process.execPath, cli, "evince-toggle"], {
        env: {
          ...process.env,
          XDG_RUNTIME_DIR: options.runtimeDir,
          XDG_STATE_HOME: options.stateDir,
        },
        stdout: "pipe",
        stderr: "pipe",
      })
      expect(await child.exited).toBe(0)
    }
  })
})
