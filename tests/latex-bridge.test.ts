import { expect, test } from "bun:test"
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import {
  defaultBridgeOptions,
  ensureEvinceBridge,
  stopEvinceBridge,
  type BridgeOptions,
} from "../plugins/latex/scripts/bridge"
import { withTempDir } from "./latex-helpers"

const pluginBridge = resolve(import.meta.dir, "../plugins/latex/scripts/evince_bridge.py")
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
      scriptPath: join(root, "missing_bridge.sh"),
    }
    await mkdir(options.runtimeDir, { recursive: true })
    await mkdir(options.stateDir, { recursive: true })
    await expect(ensureEvinceBridge(options)).rejects.toThrow(/bridge|start|exit|metadata|ENOENT|no such file/i)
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

test("failing bridge script reports a startup error and preserves the log", async () => {
  await withBridgeOptions(async (options) => {
    const script = join(options.stateDir, "failing_bridge.sh")
    await writeFile(script, '#!/usr/bin/env bash\nexec >>"$XDG_STATE_HOME/evince-backsearch.log" 2>&1\necho "test bridge failure" >&2\nexit 1\n')
    await chmod(script, 0o755)
    options.scriptPath = script
    await expect(ensureEvinceBridge(options)).rejects.toThrow(/startup failed|exit 1|evince-backsearch\.log/i)
    const log = await readFile(join(options.stateDir, "evince-backsearch.log"), "utf8")
    expect(log).toContain("test bridge failure")
  })
})

test("missing Winc causes bridge to fail to start", async () => {
  await withTempDir(async (fixtureRoot) => {
    const source = await readFile(pluginBridge, "utf8")
    const fixture = join(fixtureRoot, "evince_bridge.py")
    const modified = source.replace(
      'return shutil.which("winc") or "/usr/bin/winc"',
      'return "/nonexistent/winc"',
    )
    expect(modified).not.toBe(source)
    await writeFile(fixture, modified)
    await chmod(fixture, 0o755)

    await withBridgeOptions(async (options) => {
      options.scriptPath = fixture
      await expect(ensureEvinceBridge(options)).rejects.toThrow(
        /startup failed|evince-backsearch\.log/i,
      )
    }, fixture)
  })
})

test("python bridge flushes SyncSource blocks on blank lines and falls back to --goto", async () => {
  await withTempDir(async (root) => {
    const fakeWinc = join(root, "fake winc")
    const record = join(root, "calls.log")
    await writeFile(
      fakeWinc,
      `#!/bin/sh\n{ printf '%s\\n' "$#"; printf '%s\\n' "$@"; } >> "${record}"\n[ "$1" = "--highlight" ] && exit 1\nexit 0\n`,
    )
    await chmod(fakeWinc, 0o755)

    const script = `
import importlib.util, time, sys
spec = importlib.util.spec_from_file_location("eb", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

b = m.SignalBuffer()
s1 = 'signal time=1 path=/w; interface=org.gnome.evince.Window; member=SyncSource\\n   string "file:///tmp/a.tex"\\n   int32 11\\n   int32 1\\n\\n'
s2 = 'signal time=2 path=/w; interface=org.gnome.evince.Window; member=SyncSource\\n   string "file:///tmp/a.tex"\\n   int32 27\\n   int32 1\\n\\n'
one = b.feed(s1)
two = b.feed(s2)
assert len(one) == 1 and len(two) == 1, (one, two)
assert m.parse_signal_block(one[0]) == ("file:///tmp/a.tex", 11, 1)
assert m.parse_signal_block(two[0]) == ("file:///tmp/a.tex", 27, 1)

# Multiple blocks arriving in a single read must all flush immediately on blank lines.
b2 = m.SignalBuffer()
both = b2.feed(s1 + s2)
assert len(both) == 2, both

m.find_winc = lambda: sys.argv[2]
m.log = lambda msg: None
m.run_goto("/tmp/a b.tex", 12, 3)
time.sleep(0.4)
`
    const proc = Bun.spawnSync(["python3", "-c", script, pluginBridge, fakeWinc])
    expect(proc.stderr.toString()).toBe("")
    expect(proc.exitCode).toBe(0)
    const calls = (await readFile(record, "utf8")).trim().split("\n")
    expect(calls).toEqual([
      "2",
      "--highlight",
      "/tmp/a b.tex:12:3",
      "2",
      "--goto",
      "/tmp/a b.tex:12:3",
    ])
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


