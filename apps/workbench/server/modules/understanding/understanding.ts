import { skill } from '../execution/skills.ts'
import { z } from 'zod'
import { type Episode } from '../../../shared/contracts/word.ts'
import { skim } from './episode.ts'
import { annotations } from './annotations.ts'
import { Tasks, sourcePath } from '../execution/tasks.ts'
import { Invalid } from '../execution/agentPort.ts'
import {
  entity,
  section,
  nonempty,
  coverage,
  assemble,
  range,
  compact,
  itemSpec,
  epSpec,
  globalSpec,
} from '../story/story.ts'

export const sourceRule = skill('source-understanding')
export const rawRule = '需要时可读 inputs/原集号.txt，原集号仅限输入所列。只把提供的节选当作本项目全部资料。'

const candidate = entity.extend({ group: z.enum(['people', 'places']) })
const summary = z.object({ guide: nonempty, items: z.array(candidate) }).superRefine(({ items }, ctx) => {
  if (new Set(items.map((i) => i.id)).size !== items.length)
    ctx.addIssue({ code: 'custom', message: '初步人物场景 ID 重复' })
})
const reading = section.extend({ items: z.array(candidate) })
export async function understand(t: Tasks, episodes: Episode[]) {
  const scope = episodes.map((e) => e.no)
  const map = scope.map((n) => ({ original: n, no: n }))
  const guide = await t.one(
    '全剧粗读',
    {
      kind: 'skim',
      scope,
      data: { hints: annotations(episodes), episodes: episodes.map((e) => ({ no: e.no, skim: skim(e) })) },
      prompt:
        sourceRule +
        rawRule +
        'hints 是从标注推测的候选，count 统计匹配次数，episodes 是提及集，first 为首次匹配位置，variants 为地点描述示例。可能有误切、遗漏和重复。结合 episodes 粗读，先归并别名和地点，重点关注跨集角色，补足漏项。返回 {"guide":"全剧走向、关系、重要反转和需跨集核对的集号，暂定判断","items":[]}。' +
        itemSpec +
        '本轮 items 只交能初步辨认的人物和场景，说明简短，ID 全剧唯一。',
    },
    (r) => summary.parse(r),
  )
  const parts = await t.batches(scope, (scope, neighbors) =>
    t.one(
      '细读 ' + range(scope),
      {
        kind: 'read',
        scope,
        data: { guide, scope, files: neighbors.map(sourcePath) },
        prompt:
          sourceRule +
          rawRule +
          '阅读 files 全文，邻集只作参考。仅为 scope 输出 {"items":[],"episodes":[],"links":["待统一的跨集关联"]}。' +
          itemSpec +
          'guide.items 是各批共用的暂定人物场景。refs 优先引用其中的 ID。items 只写本批补充或修正的人物场景，未变的不重复，无变化交空数组。新增 ID 加本批首集号前缀，如 p11-1。不得修改其他批次。' +
          epSpec,
      },
      (r) => {
        const b = reading.parse(r)
        coverage(b.episodes, scope)
        return b
      },
    ),
  )
  return t.one(
    '统一人物、场景与全剧剧情',
    {
      kind: 'source',
      scope,
      data: { guide, parts },
      prompt:
        sourceRule +
        rawRule +
        '以 guide.items 为起点，parts 中的 items 仅是各批补充和修正，遗漏不表示删除。结合分集和线索决定取舍，交完整人物、场景和剧情。归并同人同地并同步更新 refs，逐集核对。人物的内心须符合其利益和知情范围。大纲略去光效、拍摄角度与表情。交付一份完整 {"items":[],"episodes":[],"threads":[],"issues":[]}。' +
        globalSpec +
        epSpec +
        (scope.length > 10 ? compact : ''),
    },
    (r) => assemble(r, map, parts),
  )
}
