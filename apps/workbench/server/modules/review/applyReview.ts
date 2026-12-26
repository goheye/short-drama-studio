import { archiveProduction, confirmReview } from '../../../shared/domain/confirmation.ts'
import {
  scopes,
  count,
  labelOf,
  question,
  type Review,
  type State,
  type Command,
  type Version,
} from '../../../shared/domain/model.ts'
import type { Job } from '../projects/store.ts'
import { Conflict, requireState } from '../projects/conflict.ts'
import { randomUUID } from 'node:crypto'
export function applyReview(
  id: string,
  c: Command,
  s: State,
  db: { version(id: number): Version; pause(review: Review): void },
): Job | undefined {
  requireState(!s.archived, '请先从侧栏恢复已归档项目')
  requireState(s.serial === c.serial, '项目已在其他页面更新，请刷新后重新核对。')
  const b = s[c.stage]
  requireState(b, '请先确认原剧理解')
  requireState(b.head, '请先完成理解或设计')
  const v = db.version(b.head)
  if (c.type === 'confirm') {
    requireState(v.stage === c.stage, '审阅阶段已变化，请刷新后重新核对。')
    const decision = confirmReview(s, v)
    if ('error' in decision) throw new Conflict(decision.error)
    const { pause } = decision
    if (pause) db.pause(pause)
    s.source = decision.source
    s.production = decision.production
    if (decision.plan) s.plan = decision.plan
    else delete s.plan
    return
  }
  requireState(
    c.stage === 'source' || (s.source.confirmed && s.source.head === v.source),
    '原剧已重新审阅，改编设计暂停。',
  )
  if (c.type === 'reopen') {
    requireState(b.confirmed, '当前已在审阅')
    b.confirmed = false
    delete s.production.run
    if (c.stage === 'source' && s.plan?.job) {
      delete s.plan.submittedAt
      delete s.plan.job
      s.plan.error = '原剧已重开，蓝本修订暂停，草稿已保留。'
    }
    return
  }
  requireState(!b.confirmed, '已确认，请先重新审阅')
  if (c.type === 'cancel') {
    requireState(b.job, '任务已结束')
    delete b.submittedAt
    delete b.job
    return
  }
  requireState(!b.job, '修订中，请稍候')
  delete b.error
  const d = b.draft
  const get = (id: string) => v.items.find((r) => r.id === id)
  if (['edit', 'thread', 'undo', 'remove', 'note', 'undoNote', 'back'].includes(c.type))
    b.revision = (b.revision ?? 0) + 1
  switch (c.type) {
    case 'thread': {
      const t = v.threads?.[c.index]
      requireState(t, '线索不存在')
      if (c.text && c.text !== t.text) (d.threadEdits ??= {})[c.index] = c.text
      else if (d.threadEdits) delete d.threadEdits[c.index]
      break
    }
    case 'edit': {
      const r = c.value,
        old = get(r.id)
      requireState(
        old ? old.group === r.group : r.id.startsWith('new-') && ['people', 'places'].includes(r.group),
        '不可更换条目类型或集号',
      )
      requireState(!old || old.group !== 'episodes' || old.info === r.info, '原集号不可变更')
      if (
        old &&
        labelOf(old) === labelOf(r) &&
        old.info === r.info &&
        old.text === r.text &&
        JSON.stringify(old.refs) === JSON.stringify(r.refs)
      )
        delete d.edits[r.id]
      else d.edits[r.id] = r
      break
    }
    case 'remove': {
      const r = get(c.id) ?? d.edits[c.id]
      requireState(r && ['people', 'places'].includes(r.group), '仅可移除人物或场景')
      if (get(c.id)) d.edits[c.id] = null
      else {
        delete d.edits[c.id]
        delete d.notes[c.id]
      }
      break
    }
    case 'undo':
      requireState(Object.hasOwn(d.edits, c.id), '未找到修改')
      delete d.edits[c.id]
      if (!get(c.id)) delete d.notes[c.id]
      break
    case 'note':
      requireState(
        Object.hasOwn(scopes, c.id) || question(v, c.id) || Object.hasOwn(d.notes, c.id),
        '批注对象不存在',
      )
      if (c.value) d.notes[c.id] = c.value
      else delete d.notes[c.id]
      break
    case 'undoNote':
      delete d.notes[c.id]
      break
    case 'discardProposal':
    case 'editProposal':
    case 'approveRevision': {
      const proposal = b.proposal
      requireState(proposal && proposal.id === c.id, '方案已变化，请重新查看')
      if (c.type === 'discardProposal') {
        delete b.proposal
        return
      }
      requireState(
        proposal.base === b.head && proposal.revision === (b.revision ?? 0),
        '草稿已变化，请重新生成方案',
      )
      if (c.type === 'editProposal') {
        b.proposal = { ...proposal, id: randomUUID(), body: c.body }
        return
      }
      b.submittedAt = Date.now()
      b.job = randomUUID()
      return { project: id, stage: c.stage, key: b.job, base: v, proposal, draft: structuredClone(d) }
    }
    case 'back':
      requireState(!b.proposal, '请先处理待审方案')
      requireState(v.parent && !count(d), '请先撤销当前草稿或提交修改')
      if (c.stage === 'plan') s.production = archiveProduction(s.production, b.head)
      b.head = v.parent
      b.draft = v.submitted
      break
  }
}
