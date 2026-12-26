import test from 'node:test'
import assert from 'node:assert/strict'
import { annotations } from '../server/modules/understanding/annotations.ts'
import { readWord } from '../server/infrastructure/documents/word.ts'
import { doc } from './fixture.ts'
import { setup } from './setup.ts'
import type { Task } from '../server/modules/execution/agentPort.ts'
import { Tasks } from '../server/modules/execution/tasks.ts'
import { design } from '../server/modules/localization/localization.ts'

test('标注只提供候选，保留异名、同址日夜和没有标注的正文', () => {
  const episodes = readWord(
    doc([
      '第1集',
      '@医院病房-日-内 @陈露把单据交给@陈露助理。@陈露{好。}',
      '@医院病房（夜晚/室内），（@陈露助理 内心OS）{怎么办？}',
      '第2集',
      '@医院病房切到双人中近景，@陈露站起来。',
      '@医院门口以竖屏近景开场。',
      '她没有回答。',
    ]),
  )
  const hints = annotations(episodes)
  assert.deepEqual(
    hints.people.map((p) => [p.name, p.count]),
    [
      ['陈露', 3],
      ['陈露助理', 2],
    ],
  )
  assert.deepEqual(
    hints.places.map((p) => p.name),
    ['医院病房', '医院门口'],
  )
  assert.deepEqual(hints.places[0].variants, ['-日-内', '（夜晚/室内）'])
  assert.deepEqual(hints.places[0].episodes, [1, 2])
  assert.deepEqual(hints.places[0].first, { episode: 1, paragraph: 2 })
  assert.equal(episodes[1].lines.at(-1)!.text, '她没有回答。')
  const action = annotations(readWord(doc(['第1集', '@医院病房-日-内 @值班护士 拉上窗帘。'])))
  assert.equal(action.people[0].name, '值班护士')
  assert.deepEqual(annotations(readWord(doc(['第1集', '两人相识。']))), { people: [], places: [] })
})
test('粗读与各批共用人物场景，空增量不会删掉已有角色', async (t) => {
  const { calls, run, view } = setup(t, 21)
  await run('understand')
  const reads = calls.filter((c) => c.task.kind === 'read')
  const skim = calls.filter((c) => c.task.kind === 'skim')
  assert.equal(skim.length, 1)
  assert.equal((skim[0].task.data as { hints: ReturnType<typeof annotations> }).hints.places[0].count, 21)
  const guide = (reads[0].task.data as { guide: { items: { id: string }[] } }).guide
  assert.deepEqual(
    guide.items.map((i) => i.id),
    ['p1', 's1'],
  )
  for (const { task } of reads) assert.deepEqual((task.data as { guide: unknown }).guide, guide)
  const merged = calls.find((c) => c.task.kind === 'source')!.task.data as {
    guide: unknown
    parts: { items: unknown[] }[]
  }
  assert.deepEqual(merged.guide, guide)
  assert(merged.parts.every((p) => p.items.length === 0))
  assert(view().current.source!.items.some((i) => i.id === 'p1'))
})
test('原剧修订确认后，删集、蓝本和蓝本修订只用确认资料，写作再按原集取材', async (t) => {
  const { calls, db, act, run, view, flow } = setup(t, 61)
  await run('understand')
  const item = view().current.source!.items.find((i) => i.id === 'e1')!
  act('source', 'edit', { value: { ...item, text: '编剧确认由店主退还货款。' } })
  const submit = act('source', 'submit')
  await flow.run(submit.view, undefined, submit.value)
  act('source', 'confirm')
  const first = calls.length
  const original = db.episodes.bind(db)
  db.episodes = () => {
    throw Error('本土化不应读取转录原稿')
  }
  await run('reduce')
  await run('approve', { start: 35 })
  await run('design')
  act('plan', 'note', { id: 'all', value: '核对承接' })
  const update = act('plan', 'submit')
  await flow.run(update.view, undefined, update.value)
  assert.equal(view().plan?.error, undefined)
  for (const { task } of calls.slice(first)) {
    assert.doesNotMatch(JSON.stringify(task), /inputs\/|小陈递上货单/)
    if (task.kind === 'outline') assert.equal((task.data as { cut: { start: number } }).cut.start, 35)
    if (task.kind === 'blueprint' || task.kind === 'revise')
      assert.match(JSON.stringify(task.data), /编剧确认由店主退还货款/)
  }
  db.episodes = original
  act('plan', 'confirm')
  await run('write')
  const written = calls.find((c) => c.task.kind === 'write' && c.task.scope[0] === 36)!.task
  assert.equal((written.data as { raw: string }).raw, 'inputs/36.txt')
  assert.equal((written.data as { no: number }).no, 35)
  assert.match(written.prompt, /不自定价格/)
  assert.match(written.prompt, /景别/)
  assert.match(written.prompt, /台词放在同段/)
  assert.match(written.prompt, /编排说明/)
  assert.match(calls.find((c) => c.task.kind === 'check')!.task.prompt, /同一时刻续接/)
  assert.match(calls.find((c) => c.task.kind === 'check')!.task.prompt, /全额退还与只退差额/)
})
test('通用地点无需硬改，改动人物姓名会要求补正，新增人物须裁决', async (t) => {
  const { run, view, act, connect } = setup(t, 2)
  await run('understand')
  act('source', 'confirm')
  const base = view().current.source!
  const host = await connect('', new AbortController().signal)
  let attempts = 0
  const tasks = new Tasks(
    {
      ...host,
      async session() {
        const slot = await host.session()
        return {
          ...slot,
          async ask(task: Task, problem?: string) {
            const response = (await slot.ask(task, problem)) as {
              localization: unknown[]
              items: { id: string; name: string }[]
            }
            if (task.kind === 'blueprint') response.localization = []
            if (task.kind === 'plan') {
              if (++attempts === 1) response.items[0].name = 'Alice'
              else {
                assert.match(problem!, /原人物中文名/)
                response.items.push({ ...response.items[0], id: 'p2', name: '新人物' })
              }
            }
            return response
          },
        }
      },
    },
    {
      load() {
        return undefined
      },
      save() {},
      progress() {},
    },
  )
  const result = await design(tasks, base, base.map!)
  assert.equal(attempts, 2)
  assert.match(result.issues.join(''), /新人物/)
})
