import { main } from "./runner"

if (import.meta.main) {
  process.exitCode = await main(Bun.argv)
}
