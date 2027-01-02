import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { childEnv } from "./skim"

// Sioyek 二进制解析：macOS 优先用应用包内的可执行文件，
// 其余平台回退到 PATH 中的 sioyek（childEnv 已追加常见安装目录）。
export function resolveSioyekBinary(): string {
  const candidates = [
    "/Applications/sioyek.app/Contents/MacOS/sioyek",
    join(homedir(), "Applications/sioyek.app/Contents/MacOS/sioyek"),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return "sioyek"
}

export function sioyekBinary(): string {
  return process.env.LATEX_PLUGIN_SIOYEK ?? resolveSioyekBinary()
}

// Sioyek 是单实例应用：已在运行时新进程经 IPC 转发命令后即退出，
// 未运行时新进程直接成为 GUI 主进程，因此打开/跳转都不能等待子进程退出。
export async function openSioyekPdf(pdfPath: string, cwd: string): Promise<void> {
  const binary = sioyekBinary()
  try {
    const child = Bun.spawn([binary, pdfPath], {
      cwd,
      env: childEnv(),
      detached: true,
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    })
    child.unref()
  } catch (error) {
    throw new Error(`Sioyek could not open PDF (${String((error as Error).message)}): ${pdfPath}`)
  }
}

// 正向跳转：Sioyek 原生 SyncTeX 命令行（--forward-search-file/line[/column] + PDF 位置参数），
// PDF 未打开时 Sioyek 会自动打开它。找不到二进制时返回 127 并打印清晰错误。
export async function sioyekForwardSearch(
  projectRoot: string,
  pdfPath: string,
  texPath: string,
  line: number,
  column?: number,
): Promise<number> {
  const binary = sioyekBinary()
  const args = [binary, "--forward-search-file", texPath, "--forward-search-line", String(line)]
  if (column !== undefined) args.push("--forward-search-column", String(column))
  args.push(pdfPath)
  try {
    const child = Bun.spawn(args, {
      cwd: projectRoot,
      env: childEnv(),
      detached: true,
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    })
    child.unref()
  } catch (error) {
    console.error(`LaTeX: Sioyek forward search failed (${String((error as Error).message)})`)
    return 127
  }
  return 0
}