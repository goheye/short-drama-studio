import type { State } from './model.ts'

export type ProjectChange = { type: 'rename'; name: string } | { type: 'archive' | 'restore' }
export type ProjectRow = ReturnType<typeof projectRow>

// Only list metadata crosses the project boundary, never drafts or script contents.
export function projectRow(state: State) {
  const { id, name, serial, updated, source, plan, production: p } = state
  const running = !!(source.job || plan?.job || (p.run && !p.run.error))
  function phase() {
    if (source.job || plan?.job) return '审阅修订中'
    if (p.run) return p.run.label + (p.run.error ? '未完成' : '中')
    if (!source.confirmed && source.proposal) return '原剧方案待审'
    if (source.confirmed && plan?.proposal) return '改编方案待审'
    if (!source.head) return '待理解'
    if (!source.confirmed) return '原剧审阅'
    if (!plan?.head) return p.numbers.length > 60 && !p.map ? '待删集' : '待改编'
    if (!plan.confirmed) return '蓝本审阅'
    if (p.problems?.length) return '待核对 ' + p.problems.length + ' 项'
    if (p.checked) return p.exports.some((e) => e.plan === plan.head) ? '已生成交付文件' : '待交付'
    if (!p.saved.length) return '待写作'
    return p.saved.length === p.map?.filter((m) => m.no !== null).length ? '待核对' : '写作暂停'
  }
  return {
    id,
    name,
    serial,
    updated,
    archived: !!state.archived,
    running,
    phase: phase(),
    episodes: p.numbers.length,
  }
}
