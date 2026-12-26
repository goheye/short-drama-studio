export const engines = { dsh: 'DSH', codex: 'Codex', claude: 'Claude Code' }
export const stages = { source: '原剧理解', plan: '本土化改编', write: '正式写作' }
export type Engine = keyof typeof engines
export type Stage = keyof typeof stages
export type Choice = { model: string; effort: string }
export type Settings = Choice & {
  engine: Engine
  stages: Record<Stage, { size: number; limit: number; model: string }>
}
export type Catalog = {
  models: {
    id: string
    name: string
    group?: string
    groupId?: string
    resolvedModel?: string
    efforts: string[]
  }[]
  current?: string
}
export type ExecutionConfig = {
  engine: Engine
  model: string
  effort: string
  size: number
  limit: number
  runtime?: string
}
