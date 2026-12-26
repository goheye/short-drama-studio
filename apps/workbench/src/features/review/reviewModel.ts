import { nameConflicts } from '../../../shared/domain/nameConflicts.ts'
import { scopes } from '../../../shared/domain/model.ts'
import {
  changed,
  count,
  empty,
  labelOf,
  preview,
  type Action,
  type Item,
  type View,
} from '../../../shared/domain/model.ts'

import { api, request } from '../projects/api.ts'

import type { ProjectSession } from '../projects/useProjects.ts'
export function reviewModel(session: ProjectSession, p: View) {
  const {
    page,
    go,
    set,
    stage,
    popup,
    show,
    history,
    reviewing,
    readPlan,
    compare,
    fail,
    focusOn,
    perform,
    review,
    waiting,
    desk,
  } = session
  const current = review ?? { head: 0, confirmed: false, draft: empty() }
  const version = history ?? p.current[stage]!
  const showReview = !!version && page === 'review'
  const d = history ? empty() : current.draft
  const n = count(d),
    plan = stage === 'plan',
    canEdit = !history && !current.confirmed && !waiting
  const conflicts = showReview && plan && canEdit ? nameConflicts(preview(version, d)) : []
  const title = plan ? '改编蓝本' : '原剧理解'
  const base = p.current.source!
  const url = api + '/' + p.id
  const close = () => {
    show(undefined)
    fail('')
  }
  const leaveHistory = () => go(plan && !p.source.confirmed ? 'source' : stage)
  const act = (a: Action, after?: () => void) =>
    perform(async () => {
      const next = await request<View>(url, { ...a, stage, serial: p.serial })
      set(next)
      after?.()
      if (a.type !== 'editProposal') close()
      if (a.type === 'approveRevision' || a.type === 'discardProposal') readPlan(false)
      if (a.type === 'approveRevision') {
        desk.fresh()
        desk.panel(false)
      }
      if (a.type === 'confirm' && !plan) go('plan')
      if (a.type === 'back' || a.type === 'edit' || a.type === 'reopen') {
        compare(false)
      }
      if (a.type === 'edit') focusOn((a.value as Item).id)
      if (a.type === 'back') window.scrollTo(0, 0)
    })
  const human = (key: string) =>
    scopes[key] || labelOf(d.edits[key] ?? version.items.find((r) => r.id === key))
  const blocked = !!version?.issues.length
  const personal = version?.personal.filter((c) => !c.title.startsWith('批注 ·'))
  const status = history
    ? '历史版本'
    : current.confirmed
      ? '已确认'
      : waiting
        ? '修订中'
        : n
          ? '审阅草稿'
          : blocked
            ? '待核对'
            : '待审阅'
  const submitTitle =
    popup?.kind === 'confirm' ? '确认' + title : popup?.kind === 'back' ? '退回上一版' : '重新审阅'
  const changes = version ? changed(version, d) : []
  const propose = () => {
    close()
    void desk.send({ mode: 'proposal' })
  }
  const activeProposal = !history && current.proposal
  const inPlan = reviewing && activeProposal && !waiting
  return {
    current,
    version,
    showReview,
    d,
    n,
    plan,
    canEdit,
    conflicts,
    title,
    base,
    url,
    close,
    leaveHistory,
    act,
    human,
    blocked,
    personal,
    status,
    submitTitle,
    changes,
    propose,
    activeProposal,
    inPlan,
  }
}
export type ReviewModel = ReturnType<typeof reviewModel>
