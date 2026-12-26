import { z } from 'zod'
import {
  scopes,
  type ProposalBody,
  type Item,
  type Draft,
  type Version,
  preview,
  itemText,
  labelOf,
  changed,
  question,
} from '../../../shared/domain/model.ts'
import { item } from '../../../shared/contracts/validation.ts'
import { Tasks } from '../execution/tasks.ts'
import { Invalid } from '../execution/agentPort.ts'
import { nonempty, threads, kept, story, validate } from '../story/story.ts'
import { sourceRule, rawRule } from '../understanding/understanding.ts'
import { planRule } from '../localization/localization.ts'
const revision = z.object({
  updates: z.array(item),
  remove: z.array(nonempty),
  threads,
  issues: z.array(nonempty),
  reason: nonempty,
  answers: z.record(z.string(), nonempty),
})
export async function revise(
  t: Tasks,
  base: Version,
  draft: Draft,
  source?: Version,
  approved?: ProposalBody,
) {
  const scope = kept(base.map!)
  const edits = changed(base, draft)
  const before = preview(base, draft)
  const manualThreads = (base.threads ?? []).map((t, i) => ({ ...t, text: draft.threadEdits?.[i] ?? t.text }))
  const decisions = Object.fromEntries(
    base.issues.map((issue, i) => ['!' + i, { issue, decision: draft.notes['!' + i] }]),
  )
  return t.one(
    '统一修订与关联核对',
    {
      kind: 'revise',
      scope,
      data: {
        base: story(base),
        source: source && story(source),
        draft,
        approved,
        manualThreads,
        scopes,
        edits,
        decisions,
        afterUser: before,
      },
      prompt:
        (source ? planRule : sourceRule + rawRule) +
        'approved 是编剧批准的本次修订方案，按其意图和保留事项执行，不能用历史意见覆盖。scopes 解释分类意见。以 manualThreads 为线索起点，threadEdits 对应下标的人工线索必须在原位原样保留。从 afterUser 继续，用户直接修改已应用，不要撤销。decisions 中 decision 为编剧针对该问题的明确决定，按其修订并回复相应 !编号，完成后移出 issues。普通批注是疑问，明确决定须保留。统一检查关联、金额、知情时间、归属与回收。仅提交额外的增改完整条目，格式严格同 afterUser，包括原 id、group、info、text，分集须保留 refs 且不能加 name，其他项含 name。返回 {"updates":[],"remove":["要额外删除的条目ID"],"threads":[],"issues":[],"reason":"关联调整原因及影响集，无变化也说明","answers":{"批注id":"处理答复"}}。threads 和 issues 必须完整，threads 用 name,text,episodes。逐条回复 draft.notes 所有键。未获明确决定的重大问题必须保留。已能自行消解的普通歧义不要报为问题，务必避免声称批注即编剧裁决。',
    },
    (raw) => {
      const r = revision.parse(raw)
      const unanswered = base.issues.filter((issue, i) => !draft.notes['!' + i])
      const rows = new Map(before.map((i) => [i.id, i]))
      const linked = []
      for (const id of [...r.remove, ...r.updates.map((i) => i.id)]) {
        const old = rows.get(id),
          next = r.updates.find((i) => i.id === id)
        if (
          (old && next && old.group !== next.group) ||
          draft.edits[id] === null ||
          (!next && draft.edits[id])
        )
          throw new Invalid('不可覆盖编剧的增删或改变条目类型 ' + id)
        const manual = draft.edits[id],
          orig = base.items.find((i) => i.id === id)
        if (next && manual)
          for (const f of ['name', 'info', 'text'] as const) {
            if (f === 'name') {
              if (
                'name' in manual &&
                (!orig || !('name' in orig) || orig.name !== manual.name) &&
                (!('name' in next) || next.name !== manual.name)
              )
                throw new Invalid('保留人工修订名称')
            } else if (manual[f] !== orig?.[f] && manual[f] !== next[f])
              throw new Invalid('保留用户直接改动 ' + id + ' ' + f)
          }
        if (
          manual &&
          next &&
          JSON.stringify(orig?.refs) !== JSON.stringify(manual.refs) &&
          JSON.stringify(next.refs) !== JSON.stringify(manual.refs)
        )
          throw new Invalid('保留人工修订的归属 ' + id)
        if (next) rows.set(id, next)
        else rows.delete(id)
        linked.push({
          title: labelOf(next ?? old),
          before: itemText(old),
          after: itemText(next),
          reason: r.reason,
        })
      }
      for (const k of Object.keys(draft.threadEdits ?? {})) {
        const i = Number(k)
        if (JSON.stringify(r.threads[i]) !== JSON.stringify(manualThreads[i]))
          throw new Invalid('请保留手改线索')
      }
      if (JSON.stringify(r.threads) !== JSON.stringify(manualThreads))
        linked.push({
          title: '跨集线索',
          reason: r.reason,
          before: manualThreads.map((x) => x.text).join('\n'),
          after: r.threads.map((x) => x.text).join('\n'),
        })
      const answers = Object.entries(draft.notes).map(([id, note]) => {
        if (!r.answers[id]) throw new Invalid('请答复批注 ' + id)
        return {
          title: question(base, id)
            ? '已处理决定 · ' + question(base, id)
            : scopes[id] || labelOf(rows.get(id)) || '全剧',
          before: note,
          after: r.answers[id],
        }
      })
      return validate(
        {
          items: [...rows.values()],
          threads: r.threads,
          issues: [...new Set([...unanswered, ...r.issues])],
          map: base.map,
          linked,
          answers,
          decisions: [
            ...(base.decisions ?? []),
            ...edits
              .filter((e) => !e.title.startsWith('批注'))
              .map((e) => [e.title, e.reason, e.after].filter(Boolean).join(' ')),
            ...answers
              .filter((e) => !e.title.startsWith('已处理决定'))
              .map((e) => '意见与处理记录（疑问不作裁决） ' + e.before + ' → ' + e.after),
          ],
        },
        base.map!,
      )
    },
  )
}
