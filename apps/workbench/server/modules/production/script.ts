import { skill } from '../execution/skills.ts'
import { z } from 'zod'
import { Tasks, sourcePath } from '../execution/tasks.ts'
import { Invalid } from '../execution/agentPort.ts'
import type { Version, Manuscript } from '../../../shared/domain/model.ts'
import { bodyLines } from '../../../shared/domain/body.ts'
import { normalize, verify, BodyInvalid } from './manuscript.ts'
function candidate(raw: unknown, plan: Version, original: number) {
  try {
    return normalize(raw, plan)
  } catch (e) {
    if (!(e instanceof BodyInvalid) || typeof raw !== 'string' || e.index === undefined) throw e
    const lines = bodyLines(raw),
      index = e.index
    if (!lines[index]) throw e
    e.repair = {
      task: {
        kind: 'write',
        scope: [original],
        text: true,
        data: {
          previous: lines[index - 1],
          passage: lines[index],
          next: lines[index + 1],
          problem: e.message,
        },
        prompt:
          '只修正 passage 的标记，原意及对白不变。只交这一行正文，禁止带上前后段、段号或说明。沿用本会话确认蓝本。开场或转场用 @场景名-日-内 等完整标记，时间与内外按上下文判断。叙述中仅提及地点写普通文字。对白用 @姓名{台词}。',
      },
      merge(value) {
        if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value.trim()))
          throw new BodyInvalid(e.message + '，未收到单段修正')
        lines[index] = value.trim()
        return lines.join('\n\n')
      },
    }
    throw e
  }
}

const style = skill('script-writing')

const common = (v: Version) => ({
  items: v.items.filter((r) => r.group !== 'episodes'),
  decisions: v.decisions,
  threads: v.threads,
})
export async function write(
  t: Tasks,
  source: Version,
  plan: Version,
  saved: number[],
  accept: (m: Manuscript) => void,
) {
  const map = plan.map!.filter((m) => m.no !== null)
  const numbers = map.map((m) => m.original)
  const context = { source: common(source), plan: common(plan), map, planId: plan.id }
  const failed = new Map<number, string>()
  const batch = async (scope: number[]) => {
    const pending = scope.filter((n) => !saved.includes(map.find((m) => m.original === n)!.no!))
    if (!pending.length) return
    const session = await t.host.session()
    try {
      for (const original of pending) {
        const i = numbers.indexOf(original),
          no = map[i].no!
        const neighbors = numbers.slice(Math.max(0, i - 1), i + 2)
        let text: string
        try {
          text = await t.one(
            '写作第 ' + no + ' 集',
            {
              kind: 'write',
              scope: [original],
              text: true,
              shared: context,
              data: {
                no,
                original,
                raw: sourcePath(original),
                understanding: source.items.find((e) => e.id === 'e' + original),
                outlines: plan.items.filter((e) => neighbors.some((n) => e.id === 'e' + n)),
              },
              prompt:
                '写新第 ' +
                no +
                ' 集完整中文视听正文。仅用 raw 指定的原集全文参考表现细节，人物、事件、说话归属和文化设定有出入时服从确认蓝本，不重新解释已确认剧情，按确认的 plan 和本集大纲 e' +
                original +
                ' 展开。逐项核对上集留下的问题，在开场明确接住后再推进；续接不要擅自跨日，保留本集末尾悬念。海外环境与生活细节服从改后设计，严禁原稿里的文化元素回流。不得擅自增加后集也要遵守的数字或设定。若蓝本只给倍数或相对量，沿用相对表达，不自定价格、金额或币种。交易须符合当地常识，退差额时须扣除应付金额，分清实收、应付和退还。切勿把付款总数误写成不存在的单张钞票面值，不确定时只写总数。避免逐镜复述、反复渲染和无关光效。以本集实际事件为准，检查关键行动、因果、知情时机、金额、物品和集尾。中文自然对白穿插动作、环境、神态、反应与必要镜头，充分展开成戏，禁止缩成大纲或台词列表。不要求固定分段或镜头数。只写正文纯文本，不写集号、标题、说明或 Markdown。整集开头及转场必须写 @场景名-日-外 ，结合上下文补齐当次时间和内外，同一地点可在不同时间使用。时间限日、夜、晨、昏、傍晚，地点限内、外。动作、叙述中每次提到蓝本人物姓名都用 @姓名 ，对白必须 @姓名{完整台词}，内心独白另起一行写 （@姓名 内心OS）{内容}，花括号不可省略。所有 @ 名称严格使用 plan.items 里 people 和 places 的 name 中文原样，不能另取名。花括号中不嵌套标记。' +
                style,
            },
            (v) => candidate(v, plan, original),
            session,
          )
        } catch (e) {
          if (!(e instanceof Error && e.cause instanceof Invalid)) throw e
          failed.set(no, e.message)
          continue
        }
        failed.delete(no)
        accept({ no, original, text, revision: 1, manual: false })
      }
    } finally {
      await session.close()
    }
  }
  await t.batches(numbers, batch)
  // One fresh pass only over gaps. Avoid doubling the cost of a uniformly bad run.
  const gaps = map.filter((m) => failed.has(m.no!)).map((m) => m.original)
  if (gaps.length && gaps.length < numbers.length - saved.length) await t.batches(gaps, batch)
  if (failed.size)
    throw new Invalid(
      '单集正文未通过 · ' +
        [...failed]
          .sort(([a], [b]) => a - b)
          .map(([, message]) => message)
          .join('；'),
    )
}
export async function check(t: Tasks, plan: Version, scripts: Manuscript[]) {
  verify(plan, scripts)
  const scope = scripts.map((m) => m.original)
  const records = scripts.map((s) => {
    return {
      no: s.no,
      original: s.original,
      opening: s.text.slice(0, 350),
      ending: s.text.slice(-350),
      file: 'inputs/script-' + plan.id + '-' + s.no + '.txt',
      revision: s.revision,
    }
  })
  return t.one(
    '集中核对集间承接与伏笔',
    {
      kind: 'check',
      scope,
      data: { plan: common(plan), outlines: plan.items.filter((r) => r.group === 'episodes'), records },
      prompt: skill('continuity-review') + '输出 {"problems":[]}，problems 为字符串数组，允许为空。',
    },
    (r) => z.object({ problems: z.array(z.string().min(1)) }).parse(r).problems,
  )
}
