import { initialMapping } from './mapping.ts'
import { count, type Production, type Review, type State, type Version } from './model.ts'
import { nameConflicts } from './nameConflicts.ts'

export function archiveProduction(current: Production, plan: number): Production {
  const next = { ...current }
  if (current.saved.length) {
    next.archived = [
      ...(current.archived ?? []).filter((a) => a.plan !== plan),
      { plan, saved: current.saved },
    ]
    next.saved = []
  }
  delete next.editedAfterCheck
  delete next.checked
  delete next.resolved
  delete next.problems
  delete next.run
  return next
}

type Decision = { error: string } | { source: Review; plan?: Review; production: Production; pause?: Review }

// The transaction has already checked the command serial and loaded the current version.
export function confirmReview(
  { source, plan, production }: Pick<State, 'source' | 'plan' | 'production'>,
  version: Pick<Version, 'stage' | 'id' | 'source' | 'issues' | 'items'>,
): Decision {
  const review = version.stage === 'source' ? source : plan
  if (!review || review.head !== version.id) return { error: '审阅版本已变化，请刷新后重新核对。' }
  if (version.stage === 'plan' && (!source.confirmed || source.head !== version.source))
    return { error: '原剧已重新审阅，改编设计暂停。' }
  if (review.confirmed) return { error: '已确认，请先重新审阅' }
  if (review.job) return { error: '修订中，请稍候' }
  if (review.proposal) return { error: '请先处理待审方案' }
  if (count(review.draft) || version.issues.length) return { error: '请先处理所有修改或待核实问题' }

  const confirmed = { ...review, confirmed: true }
  delete confirmed.error
  if (version.stage === 'plan') {
    const issues = nameConflicts(version.items)
    if (issues.length)
      return {
        error: '请先在「名称冲突」处理：' + issues.map((x) => x.name + '（' + x.reason + '）').join('、'),
      }
    const prior = production.archived?.find((a) => a.plan === version.id)
    return { source, plan: confirmed, production: prior ? { ...production, saved: prior.saved } : production }
  }

  if (production.approved === version.id) return { source: confirmed, plan, production }
  const next = plan ? archiveProduction(production, plan.head) : { ...production }
  delete next.cut
  next.approved = version.id
  next.map = initialMapping(next.numbers)
  return { source: confirmed, production: next, pause: plan }
}
