import { mkdirSync, appendFileSync, readFileSync, statSync, existsSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { runtime } from './runtime.ts'
import { z } from 'zod'

const row = z.strictObject({
  event: z.enum([
    'start',
    'stop',
    'task',
    'finished',
    'cancelled',
    'rate-limit',
    'timeout',
    'task-failed',
    'server-error',
    'check-failed',
    'download-failed',
    'install',
    'sync-failed',
  ]),
  task: z.uuid().optional(),
  stage: z.enum(['source', 'plan', 'write']).optional(),
  engine: z.enum(['codex', 'claude', 'dsh']).optional(),
  model: z
    .string()
    .regex(/^(?:glm|deepseek|gpt|claude|o[134])[-a-zA-Z0-9.]{0,50}$/i)
    .optional(),
  batch: z.number().int().optional(),
  limit: z.number().int().optional(),
  retries: z.number().int().optional(),
  time: z.iso.datetime(),
  version: z.string().max(40),
})
export function record(root: string, entry: Omit<z.infer<typeof row>, 'time' | 'version'>) {
  try {
    const dir = join(root, 'logs'),
      path = join(dir, 'events.jsonl')
    mkdirSync(dir, { recursive: true })
    if (existsSync(path) && statSync(path).size > 512000) renameSync(path, path + '.old')
    const data = row.parse({
      ...entry,
      model: row.shape.model.safeParse(entry.model).success ? entry.model : undefined,
      time: new Date().toISOString(),
      version: runtime.version,
    })
    appendFileSync(path, JSON.stringify(data) + '\n', { mode: 0o600 })
  } catch {
    /* Diagnostics must never interrupt a task. */
  }
}
export function diagnostics(root: string) {
  const lines = (file: string) => {
    try {
      return readFileSync(join(root, 'logs', file), 'utf8')
        .trim()
        .split(/\r?\n/)
    } catch {
      return []
    }
  }
  const events = lines('events.jsonl')
    .slice(-50)
    .flatMap((line) => {
      try {
        return [row.parse(JSON.parse(line))]
      } catch {
        return []
      }
    })
  const desktop = lines('desktop.log')
    .filter((s) =>
      /^[0-9T:.Z-]+ (?:start|stop|service exit|setup exit|install|updated|desktop|restart) [A-Za-z0-9.-]{1,48}$/.test(
        s,
      ),
    )
    .slice(-15)
  return { version: runtime.version, platform: process.platform, arch: process.arch, events, desktop }
}
