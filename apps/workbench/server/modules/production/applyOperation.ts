import type { Operation, State, Version, Manuscript, Progress } from '../../../shared/domain/model.ts'
import { mapping } from '../story/story.ts'
import { normalize, verify } from './manuscript.ts'
import { Conflict, requireState } from '../projects/conflict.ts'
import { randomUUID } from 'node:crypto'
export function applyOperation(
  serial: number,
  op: Operation,
  s: State,
  db: {
    version(id: number): Version
    manuscripts(plan: number): Manuscript[]
    put(plan: number, m: Manuscript): void
  },
  files: Buffer[] | undefined,
  saveExport: (ref: string, files: Buffer[]) => void,
): Progress | undefined {
  requireState(!s.archived, '请先从侧栏恢复已归档项目')
  requireState(s.serial === serial, '项目已变化，请刷新后操作。')
  const p = s.production
  if (op.type === 'stop') {
    requireState(p.run, '当前无任务')
    delete p.run
    return
  }
  requireState(!p.run || p.run.error, '请等待当前任务完成')
  requireState(!s.source.job && !s.plan?.job, '正在修订')
  delete p.run
  const scope = p.numbers.length
  const type = op.type
  if (type === 'understand') requireState(!s.source.head, '已完成原剧理解')
  else {
    requireState(s.source.confirmed && p.approved === s.source.head, '请确认原剧理解')
    if (type === 'approve' || type === 'reduce') {
      requireState(scope > 60 && !p.map && !s.plan, '无需删集或已确认')
      if (type === 'approve') {
        requireState(p.cut && op.start === p.cut.start, '请先分析当前范围')
        p.map = mapping(p.numbers, p.cut.start)
        return
      }
      requireState(!op.start || op.start <= 61, '删除起点超出范围')
    } else if (type === 'design') requireState(p.map && !s.plan, '请先确认删集方案，或已有蓝本')
    else {
      requireState(s.plan?.confirmed && p.map, '请确认改编蓝本')
      const plan = db.version(s.plan.head),
        scripts = db.manuscripts(plan.id)
      requireState(plan.source === s.source.head, '蓝本已失效')
      if (type === 'resolve') {
        const reason = op.text?.trim()
        requireState(
          p.checked && op.no && p.problems?.[op.no - 1] && reason && reason.length <= 4000,
          '请核对问题并说明保留依据',
        )
        const [problem] = p.problems.splice(op.no - 1, 1)
        p.resolved = [...(p.resolved ?? []), { problem, reason }]
        return
      }
      if (type === 'save') {
        const old = scripts.find((m) => m.no === op.no)
        requireState(old && old.revision === op.revision, '正文版本已变更')
        let text: string
        try {
          text = normalize(op.text, plan)
        } catch (e) {
          throw new Conflict(String(e))
        }
        db.put(plan.id, { ...old, manual: true, text, revision: old.revision + 1 })
        if (p.checked) p.editedAfterCheck = true
        if (p.problems?.length) p.checked = false
        return
      }
      if (type === 'write')
        requireState(p.saved.length < p.map.filter((m) => m.no !== null).length, '已完成写作')
      if (type === 'check' || type === 'export') {
        try {
          verify(plan, scripts)
        } catch (e) {
          throw new Conflict(String(e))
        }
        if (type === 'export') {
          requireState(files?.length === 2 && p.checked && !p.problems?.length, '请完成核查并解决阻断问题')
          const ref = randomUUID()
          saveExport(ref, files)
          p.exports.unshift({ id: ref, plan: plan.id, date: Date.now() })
          return
        }
      }
    }
  }
  if (type === 'check') p.checked = false
  const labels = {
    understand: '原剧理解',
    design: '改编设计',
    reduce: '分析删集',
    write: '正式写作',
    check: '集中检查',
  }
  return (p.run = {
    phase: type,
    key: randomUUID(),
    started: Date.now(),
    label: labels[type],
  })
}
