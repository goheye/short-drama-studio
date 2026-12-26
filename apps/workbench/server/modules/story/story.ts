import { initialMapping } from '../../../shared/domain/mapping.ts'
import { z } from 'zod'
import type { Item, Mapping, Result, Version } from '../../../shared/domain/model.ts'
import { item } from '../../../shared/contracts/validation.ts'
import { Invalid } from '../execution/agentPort.ts'
export const nonempty = z.string().trim().min(1)
export const entity = item.options[0].extend({ info: z.string().max(180).default('') })
const episode = z.object({ no: z.number().int(), text: nonempty, refs: z.array(nonempty) })
export const threads = z.array(
  z.object({ name: nonempty, text: nonempty, episodes: z.array(z.number().int()).min(1) }),
)
export const global = z.object({ items: z.array(entity), threads, issues: z.array(nonempty) })
export const section = z.object({ episodes: z.array(episode), links: z.array(nonempty) })
const final = global.extend({ episodes: z.array(episode.extend({ text: nonempty.optional() })) })
export const compact =
  '每集必须交 no 和已统一的 refs，若与 parts 中同集剧情文本一致，省略 text 由程序沿用分批初稿。仅对有改动的集交出完整修订后的 text。'
export const itemSpec =
  'items 中每个对象严格为 {"id":"p1","group":"people","name":"中文名","info":"身份或地点用途或集数","text":"具体内容"}。id 用小写英文字母开头及小写字母数字短横线，唯一，人物 people，场景 places，全剧大纲分段 story，保留已有对象和原剧对应 ID。'
export const epSpec =
  'episodes 每项严格为 {"no":原集号整数,"text":"本集剧情","refs":["p1","s1"]}。按事件写清行动、因果、结果、误会、集尾与续接，不提前揭晓。refs 列实际出场的人物及场景 ID。禁止标题。'
export const globalSpec =
  itemSpec +
  ' 三类都要有。人物写关系、动机、知情时间、关键行动及称呼，场景写空间条件、重要事件，全剧大纲按转折展开至结局。threads 每条为 {"name":"线索名","text":"按原集号讲清关键关联、决定、铺垫回收","episodes":[原集号整数]}。issues 为必须编剧裁决的问题字符串数组，写清相关集、理由和一个建议。issues 默认 []，它的每一条都会阻止编剧继续，绝不能当作备注、假设或建议清单。已经能归并的误标、可合理调整的称呼/金额/单位/货币、后续创作提醒、证据不足但能自洽的细节必须自行处理，不列出。只在两种解释会显著改变主线且确实无法合理选择、或发生重大偏离和明确高风险时才列入。切勿假称编剧已作决定。全剧大纲按转折概括，story 的 info 填对应集号范围，refs 填实际支撑该转折的分集 ID（例如原第5集为 e5）。严禁续写材料以外的结局，不得将视觉特效当作人物能力，悬而未决的情节写到实际停下的位置。每项简洁表达。'
export const range = (scope: number[]) => '原 ' + scope[0] + '–' + scope.at(-1) + ' 集'
export function coverage(rows: { no: number }[], scope: number[]) {
  if (rows.length !== scope.length || scope.some((n) => !rows.some((r) => r.no === n)))
    throw new Invalid('必须恰好覆盖原集 ' + scope.join(','))
}
export function mapping(numbers: number[], start?: number): Mapping[] {
  const initial = initialMapping(numbers)
  if (initial) return initial
  if (!start || start < 1 || start > 61) throw new Invalid('删集起点须在第 1 至 61 集之间')
  let no = 0
  return numbers.map((n) => ({
    original: n,
    no: n >= start && n < start + numbers.length - 60 ? null : ++no,
  }))
}
export const kept = (map: Mapping[]) => map.filter((m) => m.no !== null).map((m) => m.original)
export function validate(body: Result, map: Mapping[]) {
  const ids = new Set(body.items.map((r) => r.id))
  if (ids.size !== body.items.length) throw new Invalid('存在重复 ID，请统一编号')
  for (const g of ['people', 'places', 'story'])
    if (!body.items.some((r) => r.group === g)) throw new Invalid('缺少 ' + g)
  const keys = new Set(
    body.items.filter((r) => r.group === 'people' || r.group === 'places').map((r) => r.id),
  )
  for (const part of body.items.filter((r) => r.group === 'story')) {
    if (part.refs?.some((ref) => !ids.has(ref))) throw new Invalid('全剧大纲引用不存在的条目 ' + part.id)
  }
  const eps = body.items.filter((r) => r.group === 'episodes')
  const order = kept(map)
  if (eps.length !== order.length) throw new Invalid('分集数量错误')
  for (const m of map)
    if (m.no !== null) {
      const ep = eps.find((r) => r.id === 'e' + m.original)
      if (!ep || ep.info !== '第 ' + m.no + ' 集') throw new Invalid('分集对应错误 e' + m.original)
      if (!ep.refs?.length || ep.refs.some((id) => !keys.has(id)))
        throw new Invalid(ep.id + ' 人物场景引用有误 ' + ep.refs?.filter((id) => !keys.has(id)).join(','))
    }
  if (body.threads?.some((t) => t.episodes.some((n) => !order.includes(n))))
    throw new Invalid('线索只能引用保留的原集')
  body.items = [
    ...body.items.filter((r) => r.group !== 'episodes'),
    ...order.map((n) => eps.find((r) => r.id === 'e' + n)!),
  ]
  return body
}
export function assemble(raw: unknown, map: Mapping[], parts: z.infer<typeof section>[]) {
  const originals = new Map(parts.flatMap((part) => part.episodes.map((e) => [e.no, e.text] as const)))
  const result = final.parse(raw)
  coverage(result.episodes, kept(map))
  const items: Item[] = [
    ...result.items,
    ...result.episodes.map((e) => ({
      group: 'episodes' as const,
      id: 'e' + e.no,
      info: '第 ' + map.find((m) => m.original === e.no)!.no + ' 集',
      text: e.text ?? originals.get(e.no)!,
      refs: [...new Set(e.refs)],
    })),
  ]
  return validate(
    { map, items, threads: result.threads, issues: result.issues, linked: [], answers: [] },
    map,
  )
}
export function story(v: Version) {
  return { items: v.items, threads: v.threads, map: v.map, decisions: v.decisions, issues: v.issues }
}
