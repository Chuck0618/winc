import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises"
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
