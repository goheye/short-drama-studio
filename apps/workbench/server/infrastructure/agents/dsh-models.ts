import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SessionConfigOption } from '@agentclientprotocol/sdk'
import { parseDocument } from 'yaml'
import { z } from 'zod'
import type { Catalog, Choice } from '../../../shared/contracts/settings.ts'

// Only forward model metadata and credential references. Never load the credential store.
const text = z.string().min(1)
const route = z.object({
  provider: text,
  model: text,
})
const model = z.object({
  id: text,
  name: text.optional(),
  contextWindow: z.number().optional(),
  maxTokens: z.number().optional(),
  input: z.array(text).optional(),
  reasoningEfforts: z.union([z.literal(false), z.record(text, text.nullable())]).optional(),
})
const provider = z.object({
  apiKeyEnv: z
    .string()
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/)
    .optional(),
  api: text.optional(),
  displayName: text.optional(),
  baseURL: z
    .string()
    .refine((value) => {
      const url = URL.parse(value)
      return (
        url &&
        ['https:', 'http:'].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash
      )
    })
    .optional(),
  models: z.array(model).optional(),
  modelOverrides: z.record(text, model.omit({ id: true })).optional(),
  defaultContextWindow: z.number().optional(),
  defaultMaxTokens: z.number().optional(),
  defaultInput: z.array(text).optional(),
})
export function desktopModels(home: string) {
  const path = join(home, 'profiles/desktop/cordis.patch.yml')
  if (!existsSync(path)) return
  try {
    const doc = parseDocument(readFileSync(path, 'utf8'), { logLevel: 'silent' })
    if (doc.errors.length) throw Error()
    const rows = doc.toJS() ?? []
    if (!Array.isArray(rows)) throw Error()
    const patches: unknown[] = []
    let expected: string | undefined
    for (const row of rows) {
      if (row?.disabled || !row?.config) continue
      if (row.id === 'llm-pi-ai' && row.config.providers) {
        const providers = z.record(text, provider).parse(row.config.providers)
        patches.push({ id: row.id, config: { providers } })
      }
      if (row.id === 'llm-deepseek' && Array.isArray(row.config.models)) {
        patches.push({ id: row.id, config: { models: z.array(model).parse(row.config.models) } })
      }
      if (row.id === 'agent-default-model' && (row.config.provider || row.config.model)) {
        const config = route.parse(row.config)
        expected = JSON.stringify([config.provider, config.model])
        patches.push({ id: 'acp', config })
      }
    }
    if (patches.length) return { patches, expected }
  } catch {
    throw Error('无法读取 DSH 桌面模型配置，请在 DSH 中检查模型后重新检测。')
  }
}

export function choices(option?: SessionConfigOption) {
  if (!option || option.type !== 'select') return []
  return option.options.flatMap((o) => {
    const entries = 'options' in o ? o.options : [o]
    return entries.map(({ name, value }) => ({
      ...('options' in o ? { group: o.name || o.group, groupId: o.group } : {}),
      name,
      value,
      id: option.id === 'model' ? createHash('sha256').update(value).digest('hex') : value,
    }))
  })
}

export function sessionCatalog(options: SessionConfigOption[], choice: Choice, expected?: string): Catalog {
  const model = options.find((o) => o.id === 'model')
  const effort = options.find((o) => o.id === 'reasoning_effort')
  const entries = choices(model)
  const current = entries.find((x) => x.value === model?.currentValue)
  if (
    !current ||
    (choice.model ? current.id !== choice.model : expected && current.value !== expected) ||
    (choice.effort && effort?.currentValue !== choice.effort)
  )
    throw Error('DSH 会话未确认所选模型或推理强度，已停止，请重新检测。')
  const efforts = choices(effort)
    .map((x) => x.value)
    .filter(Boolean)
  return {
    current: current.id,
    models: entries.map(({ value, ...entry }) => ({
      ...entry,
      efforts: value === current.value ? efforts : [],
    })),
  }
}
