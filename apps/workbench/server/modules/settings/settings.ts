import { z } from 'zod'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Settings, Stage } from '../../../shared/contracts/settings.ts'
export const engine = z.enum(['dsh', 'codex', 'claude'])
const model = z
  .string()
  .max(256)
  .regex(/^(?!-)[^\x00-\x1f]*$/)
const stage = z.strictObject({ size: z.int().min(1).max(60), limit: z.int().min(1).max(12), model })
export const schema = z.strictObject({
  engine,
  model,
  effort: z
    .string()
    .max(64)
    .regex(/^[\w-]*$/),
  stages: z.strictObject({ source: stage, plan: stage, write: stage }),
})
export function settings(root: string): Settings {
  const path = join(root, 'settings.json')
  if (existsSync(path)) return schema.parse(JSON.parse(readFileSync(path, 'utf8')))
  const defaults = (n: number) =>
    stage.parse({
      size: stage.shape.size.catch(10).parse(Number(process.env.WORKBENCH_BATCH)),
      limit: stage.shape.limit.catch(n).parse(Number(process.env.WORKBENCH_CONCURRENCY)),
      model: '',
    })
  return {
    engine: 'dsh',
    model: '',
    effort: '',
    stages: { source: defaults(3), plan: defaults(3), write: defaults(2) },
  }
}
export function save(root: string, value: Settings) {
  const path = join(root, 'settings.json'),
    tmp = path + randomUUID()
  writeFileSync(tmp, JSON.stringify(schema.parse(value), null, 2), { mode: 0o600 })
  renameSync(tmp, path)
}
export function resolveStage(s: Settings, key: Stage) {
  const { size, limit, model } = s.stages[key]
  return {
    size,
    limit,
    engine: s.engine,
    model: model || s.model,
    effort: model && model !== s.model ? '' : s.effort,
  }
}
