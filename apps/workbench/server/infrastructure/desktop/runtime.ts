import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Keep the identity of this process even if an installer replaces files on disk.
const file = resolve(import.meta.dirname, 'version.json')
const build = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
export const runtime = {
  app: 'ChuhaiAdaptWorkbench',
  pid: process.pid,
  version: String(build?.version ?? 'dev'),
  builtAt: String(build?.builtAt ?? ''),
}
