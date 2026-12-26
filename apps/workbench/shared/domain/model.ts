import type { z } from 'zod'
import type { item, command, proposalBody } from '../contracts/validation.ts'
import type { ExecutionConfig } from '../contracts/settings.ts'

export const groups = { people: '人物', places: '场景', story: '全剧大纲', episodes: '分集大纲' }
export const stages = { source: '原剧理解', plan: '改编设计' }
export type Stage = keyof typeof stages
export type Group = keyof typeof groups
export type Item = z.infer<typeof item>
export const scopes: Record<string, string> = {
  '@people': '人物',
  '@places': '场景',
  '@threads': '剧情线索',
  '@story': '全剧大纲',
  '@episodes': '分集大纲',
  all: '全剧',
}
export const parts = {
  intent: '用户意图',
  approach: '修订方案与理由',
  effects: '预期变化',
  preserve: '保留事项',
}
export type ProposalBody = z.infer<typeof proposalBody>
export type Proposal = { id: string; base: number; revision: number; body: ProposalBody }
export type Draft = {
  threadEdits?: Record<number, string>
  edits: Record<string, Item | null>
  notes: Record<string, string>
}
export const empty = (): Draft => ({ edits: {}, notes: {} })
export const count = (d: Draft) =>
  Object.keys(d.threadEdits ?? {}).length + Object.keys(d.edits).length + Object.keys(d.notes).length
export type Content = {
  threads?: Thread[]
  map?: Mapping[]
  decisions?: string[]
  items: Item[]
}
export type Change = { key?: string; title: string; before?: string; after?: string; reason?: string }
export type Result = Content & { linked: Change[]; answers: Change[]; issues: string[] }
export type Version = Result & {
  id: number
  stage: Stage
  number: number
  parent?: number
  source?: number
  submitted: Draft
  proposal?: Proposal
  pausedProposal?: Proposal
  paused?: Change[]
  personal: Change[]
  date: number
}
export type Review = {
  proposal?: Proposal
  revision?: number
  head: number
  confirmed: boolean
  draft: Draft
  job?: string
  submittedAt?: number
  error?: string
}
export type Meta = { id: string; name: string; serial: number; updated: number }
export type State = Meta & { archived?: boolean; source: Review; plan?: Review; production: Production }
export type History = Pick<Version, 'id' | 'number' | 'stage' | 'date' | 'source' | 'parent'>
export type View = State & { current: Partial<Record<Stage, Version>>; history: History[] }
export type Command = z.infer<typeof command>
type WithoutMeta<T> = T extends Command ? Omit<T, 'serial' | 'stage'> : never
export type Action = WithoutMeta<Command>
export const labelOf = (r?: Item | null) => (r?.group === 'episodes' ? r.info : (r?.name ?? ''))
export const itemText = (r?: Item | null) =>
  r ? [labelOf(r), r.group === 'episodes' ? '' : r.info, r.text].filter(Boolean).join(' · ') : ''
export function question(v: Version, id: string) {
  if (/^!\d+$/.test(id)) return v.issues[Number(id.slice(1))]
}
export function changed(base: Version, draft: Draft): Change[] {
  const find = (id: string) => base.items.find((i) => i.id === id)
  const out: Change[] = Object.entries(draft.edits).map(([id, r]) => ({
    key: id,
    title: (r ? (find(id) ? '编辑' : '新增') : '移除') + ' · ' + labelOf(find(id) ?? r),
    reason:
      r && find(id) && JSON.stringify(r.refs) !== JSON.stringify(find(id)?.refs)
        ? '出场调整 · ' + (r.refs ?? []).map((key) => labelOf(draft.edits[key] ?? find(key))).join('、')
        : undefined,
    before: itemText(find(id)),
    after: itemText(r),
  }))
  for (const [k, after] of Object.entries(draft.threadEdits ?? {})) {
    const t = base.threads?.[Number(k)]
    out.push({ key: 'thread:' + k, title: '剧情线索 · ' + t?.name, before: t?.text, after })
  }
  for (const [id, value] of Object.entries(draft.notes))
    out.push({
      key: id,
      title: question(base, id)
        ? '编剧决定 · ' + question(base, id)
        : '批注 · ' + (scopes[id] || labelOf(find(id) ?? draft.edits[id]) || '全剧'),
      after: value,
    })
  return out
}
export function preview(base: Content, d: Draft) {
  const rows = new Map(base.items.map((r) => [r.id, r]))
  for (const [id, r] of Object.entries(d.edits))
    if (r) rows.set(id, r)
    else rows.delete(id)
  return [...rows.values()]
}

export type Thread = { name: string; text: string; episodes: number[] }
export type Mapping = { original: number; no: number | null }
export type Cut = { start: number; reason: string; bridge: string; risks: string[] }
export type Phase = 'understand' | 'reduce' | 'design' | 'write' | 'check' | 'revise'
export type WorkUnit = {
  waiting?: boolean
  failed?: boolean
  retries?: number
  episodes: number[]
  started: number
  retry?: boolean
  finished?: number
  reused?: boolean
}
export type WorkStep = {
  runtime?: string
  cooldown?: { until: number; code: string }
  reduced?: boolean
  kind: string
  size: number
  limit: number
  units: WorkUnit[]
}
export type Progress = {
  key: string
  phase: Phase
  label: string
  step?: WorkStep
  activity?: number
  error?: string
  started: number
  config?: ExecutionConfig
}
export type ExecutionRecord = ExecutionConfig & {
  phase: Phase
  started: number
  finished: number
  episodes?: number[]
}
export type Production = {
  numbers: number[]
  parts: number
  map?: Mapping[]
  cut?: Cut
  approved?: number
  run?: Progress
  saved: number[]
  resolved?: { problem: string; reason: string }[]
  editedAfterCheck?: boolean
  checked?: boolean
  problems?: string[]
  exports: { id: string; plan: number; date: number }[]
  archived?: { plan: number; saved: number[] }[]
  executions?: ExecutionRecord[]
}
export type Manuscript = { no: number; original: number; text: string; revision: number; manual: boolean }
export type Operation = {
  type:
    | 'understand'
    | 'reduce'
    | 'approve'
    | 'design'
    | 'write'
    | 'check'
    | 'stop'
    | 'save'
    | 'resolve'
    | 'export'
  start?: number
  no?: number
  revision?: number
  text?: string
}
