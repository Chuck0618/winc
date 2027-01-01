import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

// macOS 从 Dock/Finder 启动 Winc 时 PATH 通常只有 /usr/bin:/bin，
// 这里把常见 TeX / Homebrew / 自定义工具目录追加到末尾（已存在的保留原位置不重复）。
const EXTRA_TOOL_DIRS = ["/opt/homebrew/bin", "/usr/local/bin", "/Library/TeX/texbin"]

export function childEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const current = (base.PATH ?? "").split(":").filter((part) => part.length > 0)
  const seen = new Set(current)
  for (const dir of EXTRA_TOOL_DIRS) {
    if (!seen.has(dir)) {
      current.push(dir)
      seen.add(dir)
    }
  }
  return { ...base, PATH: current.join(":") }
}

function defaultDisplayline(): string {
  const candidates = [
    "/Applications/Skim.app/Contents/SharedSupport/displayline",
    join(homedir(), "Applications/Skim.app/Contents/SharedSupport/displayline"),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return candidates[0]!
}

export async function openSkimPdf(pdfPath: string, cwd: string): Promise<void> {
  const openTool = process.env.LATEX_PLUGIN_SKIM_OPEN ?? "/usr/bin/open"
  const child = Bun.spawn([openTool, "-a", "Skim", pdfPath], {
    cwd,
    env: childEnv(),
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  })
  const code = await child.exited
  if (code !== 0) throw new Error(`Skim could not open PDF (exit ${code}): ${pdfPath}`)
}

export async function skimForwardSearch(
  projectRoot: string,
  pdfPath: string,
  texPath: string,
  line: number,
): Promise<number> {
  const displayline = process.env.LATEX_PLUGIN_SKIM_DISPLAYLINE ?? defaultDisplayline()
  const child = Bun.spawn([displayline, "-r", String(line), pdfPath, texPath], {
    cwd: projectRoot,
    env: childEnv(),
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
  })
  return await child.exited
}
