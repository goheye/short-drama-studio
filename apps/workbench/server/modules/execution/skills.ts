import { readFileSync } from 'node:fs'
import { parse } from 'yaml'

const byStage = {
  source: 'source-understanding',
  plan: 'localization',
  script: 'script-writing',
  delivery: undefined,
} as const
type Skill =
  | NonNullable<(typeof byStage)[keyof typeof byStage]>
  | 'workbench-guide'
  | 'continuity-review'
  | 'feedback-intake'
const cache = new Map<Skill, string>()
export function skill(name: Skill) {
  const cached = cache.get(name)
  if (cached) return cached
  const raw = readFileSync(new URL((process.env.WORKBENCH_PACKAGED ? './skills/' : '../../skills/') + name + '/SKILL.md', import.meta.url), 'utf8').replaceAll(
    '\r\n',
    '\n',
  )
  const [, header, body] = /^---\n([\s\S]+?)\n---\n([\s\S]+)$/.exec(raw) ?? []
  const meta = header && parse(header)
  if (meta?.name !== name || !meta.description || !body?.trim()) throw Error('内置 Skill 无效 ' + name)
  const value = body.trim() + '\n'
  cache.set(name, value)
  return value
}
export function discussionGuide(stage: keyof typeof byStage) {
  const extra = byStage[stage]
  return (
    skill('workbench-guide') + (extra ? '以下仅作创作参考，遵循本轮任务的输出格式。\n' + skill(extra) : '')
  )
}
