import type { Connect, Task } from '../server/modules/execution/agentPort.ts'
import { zipSync, strToU8 } from 'fflate'
import { setTimeout as wait } from 'node:timers/promises'
export function doc(lines: string[]) {
  return zipSync({
    'word/document.xml': strToU8(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        lines.map((s) => '<w:p><w:r><w:t>' + s + '</w:t></w:r></w:p>').join('') +
        '</w:body></w:document>',
    ),
  })
}
export const word = (n: number) =>
  Buffer.from(
    doc(
      Array.from({ length: n }, (_, i) => ['第' + (i + 1) + '集', '@店铺 小陈递上货单。{我来吧。}']).flat(),
    ),
  )
export function fixture(fail = 0) {
  const calls: { task: Task; session: number }[] = []
  let next = 0
  const connect: Connect = async () => ({
    close() {},
    async session() {
      const session = ++next
      return {
        async close() {},
        async ask(task) {
          calls.push({ task, session })
          const { scope, kind } = task
          const items = [
            { group: 'people', id: 'p1', name: '陈露', info: '店主', text: '负责营业。' },
            { group: 'places', id: 's1', name: '店铺', info: '街角', text: '经营百货。' },
            { group: 'story', id: 'a1', name: '开门', info: '全剧', text: '陈露接手店铺。' },
          ]
          const episodes = scope.map((no) => ({
            no,
            text:
              (
                {
                  16: '发现旧鞋，起疑。',
                  20: '店主问完，一阵沉默。',
                  21: '接上集回答，货还没到。',
                  38: '她追问伤情。',
                  39: '他解释旧伤属实。',
                } as Record<number, string>
              )[no] ?? '陈露在店铺接手货单。',
            refs: ['p1', 's1'],
          }))
          const threads = [{ name: '货单', text: '发现货单。', episodes: [scope[0]] }]
          if (scope.includes(16) && scope.includes(39))
            threads.push({ name: '旧鞋', text: '先怀疑，后解释旧伤', episodes: [16, 39] })
          switch (kind) {
            case 'skim':
              return { guide: '货单', items: items.slice(0, 2) }
            case 'read':
              return { items: [], episodes, links: [] }
            case 'source':
            case 'blueprint':
            case 'plan':
              return {
                items,
                episodes: scope.length > 10 ? episodes.map(({ no, refs }) => ({ no, refs })) : episodes,
                threads,
                issues: [],
                localization: [{ from: '店铺', to: '店铺', why: '普通场景' }],
              }
            case 'revise': {
              const { draft } = task.data as { draft: { notes: Record<string, string> } }

              return {
                updates: [],
                remove: [],
                threads: (task.data as { manualThreads: unknown }).manualThreads,
                issues: [],
                reason: '核实',
                answers: Object.fromEntries(Object.keys(draft.notes).map((id) => [id, '已检查'])),
              }
            }
            case 'reduce':
              return {
                start: (task.data as { start?: number }).start ?? 35,
                reason: '可删',
                bridge: '前后均在店内',
                risks: [],
              }
            case 'outline':
              return { episodes, links: [] }
            case 'write':
              if (scope[0] === fail) {
                fail = 0
                throw Error('中断测试')
              }
              if (scope[0] === 1) await wait(35)
              return '@店铺-日-内 @陈露 接过货单。\n\n@陈露{第' + scope[0] + '张。}'
            case 'check':
              return { problems: [] }
            default:
              throw Error(kind)
          }
        },
      }
    },
  })
  return { calls, connect }
}
