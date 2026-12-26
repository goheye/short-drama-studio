import { skill } from '../execution/skills.ts'
import { z } from 'zod'
import { labelOf, type Version, type Mapping, type Cut } from '../../../shared/domain/model.ts'
import { Tasks } from '../execution/tasks.ts'
import { Invalid } from '../execution/agentPort.ts'
import {
  global,
  section,
  nonempty,
  coverage,
  assemble,
  mapping,
  kept,
  range,
  compact,
  epSpec,
  globalSpec,
  story,
} from '../story/story.ts'
export const planRule = skill('localization')
const blueprintSchema = global.extend({
  localization: z.array(z.object({ from: nonempty, to: nonempty, why: nonempty })),
})
const cut = z.object({
  start: z.number().int(),
  reason: nonempty,
  bridge: nonempty,
  risks: z.array(nonempty),
})
export async function reduce(t: Tasks, source: Version, start?: number) {
  const scope = kept(source.map!)
  return t.one(
    '检查整集删减与前后承接',
    {
      kind: 'reduce',
      scope,
      data: { source: story(source), start, count: scope.length - 60 },
      prompt:
        '只依据已确认的原剧理解和编剧决定，不回读原稿。连续整集删除 count 集至60集。' +
        (start ? '必须按指定 start 分析。' : '优先中后段较不重要的连续剧情。') +
        '返回 {"start":起始原集号整数,"reason":"删除内容和理由","bridge":"删后前后集衔接和伏笔处理建议","risks":["必要转折、人物、线索风险"]}。',
    },
    (r) => {
      const c = cut.parse(r)
      mapping(scope, c.start)
      if (start && c.start !== start) throw new Invalid('未按指定范围分析')
      return c
    },
  )
}
export async function design(t: Tasks, source: Version, map: Mapping[], cut?: Cut) {
  const scope = kept(map)
  const blueprint = await t.one(
    '设计全剧改编方向',
    {
      kind: 'blueprint',
      scope,
      data: { source: story(source), map, cut },
      prompt:
        planRule +
        '此任务不输出分集，items 内严格禁止 episodes 组。先辨认原剧情依赖的生活方式、食物、交易、道具、住宅和街区，通用元素直接沿用，有文化障碍时换成同样能推动剧情的当地事物，保持制作场景来源，原人物名保留。避免照搬国内摊点、饮食和制度仅改币种。检查金额的数量级与交易逻辑。跨集转场要约定问题、答复、时段和道具的接续。只规划保留集，处理删集断点，共享约定写入相关人物场景和线索。首先输出 localization 列出具体的本土化决定，再依次写改后资料。格式 {"localization":[{"from":"原剧中的具体元素","to":"适合当地的新表达","why":"保留何种剧情功能，影响哪些集"}],"items":[],"threads":[],"issues":[]}。只记录必要的转译，全部通用时 localization 交空数组。比如传统早点铺可换为社区面包店，原来多送一份的情节随之换成多送一块面包。此例只说明转译深度。具体改动必须落实到对应的场景名、布置、人物和事件，不可在成品写原设定。' +
        globalSpec,
    },
    (r) => blueprintSchema.parse(r),
  )
  const parts = await t.batches(scope, (scope, neighbors) =>
    t.one(
      '设计 ' + range(scope),
      {
        kind: 'outline',
        scope,
        data: {
          blueprint,
          cut,
          scope,
          map,
          decisions: source.decisions,
          adjacent: source.items.filter((r) => neighbors.some((n) => r.id === 'e' + n)),
          threads: source.threads?.filter((x) => x.episodes.some((n) => neighbors.includes(n))),
        },
        prompt:
          planRule +
          '保留删集方案的桥接要求。分集大纲只写关键行动、因果和承接，省略镜头布置和创作说明。仅在发生转译时逐项使用 blueprint.localization 中的 to，不要沿用已替换的 from。仅为 scope 落实分集，服从蓝本共同决定。必须接原话时提前写定。上集悬而未答的具体问题要先回应再推进，写清转场或跨日。返回 {"episodes":[],"links":["断点及建议"]}。' +
          epSpec,
      },
      (r) => {
        const b = section.parse(r)
        coverage(b.episodes, scope)
        return b
      },
    ),
  )
  return t.one(
    '核对改编蓝本和集间承接',
    {
      kind: 'plan',
      scope,
      data: { blueprint, parts, map, cut, source: story(source) },
      prompt:
        planRule +
        '以 blueprint.localization 和改后初稿为准，排除回流的原剧文化细节。逐对核对前后承接、伏笔和回收。前集遗留提问在下集明确答复或安排合理打断，统一地点、时间、金额和物品交接。将转译决定写进人物、场景、线索和分集本身，后续只依赖确认的可见内容。保留未解决的重大问题。只交保留集，正文叙述中的集号按新集，no 和 threads.episodes 均用原集号。返回完整 {"items":[],"episodes":[],"threads":[],"issues":[]}。' +
        globalSpec +
        epSpec +
        (scope.length > 10 ? compact : ''),
    },
    (r) => {
      const result = assemble(r, map, parts)
      const lost = source.items.filter(
        (i) =>
          ['people', 'places'].includes(i.group) &&
          !result.items.some((j) => j.id === i.id && j.group === i.group) &&
          source.items.some(
            (e) => e.group === 'episodes' && scope.includes(Number(e.id.slice(1))) && e.refs?.includes(i.id),
          ),
      )
      const added = result.items.filter(
        (i) => i.group === 'people' && !source.items.some((j) => j.group === 'people' && j.id === i.id),
      )
      const renamed = result.items.filter(
        (i) =>
          i.group === 'people' &&
          source.items.some((j) => j.group === 'people' && j.id === i.id && j.name !== i.name),
      )
      if (renamed.length)
        throw new Invalid('沿用原人物中文名和 ID，不得另起名：' + renamed.map((i) => i.id).join('、'))
      if (lost.length || added.length)
        result.issues.push(
          '请核对人物、场景来源变化，建议保留原身份与来源。涉及 ' +
            [...lost, ...added].map(labelOf).join('、'),
        )
      return result
    },
  )
}
