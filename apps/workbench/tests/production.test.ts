import { setup } from './setup.ts'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { fixture } from './fixture.ts'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import ExcelJS from 'exceljs'
import { Projects } from '../server/modules/projects/store.ts'
test('75 集全流程，删集审批、并发写作、手改、导出及旧稿归档', async (t) => {
  const { root, id, db, act, run, view, calls, flow } = setup(t, 75)
  await assert.rejects(run('design'))
  await run('understand')
  assert.equal(view().production!.executions?.at(-1)?.engine, 'dsh')
  assert.equal(view().production!.executions?.at(-1)?.phase, 'understand')
  assert.equal(view().current.source!.items.length, 78)
  act('source', 'confirm')
  await assert.rejects(run('design'))
  await run('reduce')
  await assert.rejects(run('approve', { start: 36 }))
  await run('reduce', { start: 36 })
  await run('approve', { start: 36 })
  await run('design')
  await assert.rejects(run('write'))
  act('plan', 'confirm')
  await run('write')
  const v = view(),
    plan = v.plan!.head
  const written = calls.filter((c) => c.task.kind === 'write')
  assert.equal(written.length, 60)
  assert.equal(new Set(written.map((c) => c.session)).size, 6)
  assert.deepEqual(
    (written.find((c) => c.task.scope[0] === 51)!.task.data as { outlines: { id: string }[] }).outlines.map(
      (i) => i.id,
    ),
    ['e35', 'e51', 'e52'],
  )
  assert.equal(calls.filter((c) => c.task.kind === 'check').length, 1)
  assert.equal(db.scripts(id, plan)[35].original, 51)
  await run('save', { no: 36, revision: 1, text: '@店铺-夜-内 @陈露{手改。}' })
  await assert.rejects(run('save', { no: 36, revision: 1, text: '@店铺-夜-内' }))
  await run('export')
  const path = join(root, id, 'exports', view().production!.exports[0].id)
  assert.match(readFileSync(join(path, '海外版剧本.md'), 'utf8'), /第 36 集\n\n@店铺-夜-内 @陈露\{手改。\}/)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(join(path, '剧集映射表.xlsx'))
  const sheet = wb.worksheets[0]
  assert.equal(sheet.rowCount, 76)
  assert.equal(sheet.getCell('C37').value, '删除')
  assert.equal(sheet.getCell('A52').value, 36)
  act('plan', 'reopen')
  await assert.rejects(run('export'))
  act('plan', 'confirm')
  assert.equal(view().production!.saved.length, 60)
  act('plan', 'reopen')
  act('plan', 'note', { id: 'all', value: '核实' })
  const job = act('plan', 'submit')
  await flow.run(job.view, undefined, job.value)
  assert.equal(view().production!.saved.length, 0)
  assert.equal(db.scripts(id, plan)[35].manual, true)
  assert.equal(view().current.plan!.answers.length, 1)
})
test('60 集逐集保留，任务失败保留已验收集，重启恢复并拒收旧稿', async (t) => {
  const { id, db, act, run, view, calls, root } = setup(t, 60, 5)
  await run('understand')
  act('source', 'confirm')
  await assert.rejects(run('reduce'))
  await run('design')
  act('plan', 'confirm')
  await run('write', {}, true)
  assert.match(view().production!.run!.error!, /中断测试/)
  const saved = view().production!.saved
  assert(saved.length > 0 && saved.length < 60)
  await assert.rejects(run('export'))
  await run('write')
  assert.equal(calls.filter((c) => c.task.kind === 'write' && c.task.scope[0] === 1).length, 1)
  assert.equal(view().production!.saved.length, 60)
  const op = db.operate(id, view().serial, { type: 'check' })
  new Projects(root).recover()
  assert.throws(() => db.publish(id, op.value!.key, { problems: [] }), /过期/)
  assert.equal(view().production!.saved.length, 60)
})
test('裁决独立于批注，改版后旧蓝本草稿和手改稿可追溯', async (t) => {
  const { id, db, act, view, run, flow } = setup(t, 3)
  const state = db.operate(id, view().serial, { type: 'understand' })
  const issues = ['提前揭晓？']
  const { understand } = await import('../server/modules/understanding/understanding.ts')
  const { Tasks } = await import('../server/modules/execution/tasks.ts')
  const host = await fixture().connect('', new AbortController().signal)
  const tasks = new Tasks(host, { load: () => undefined, save() {}, progress() {} })
  const real = await understand(tasks, db.episodes(id))
  db.publish(id, state.value!.key, { source: { ...real, issues } })
  assert.throws(() => act('source', 'confirm'))
  act('source', 'note', { id: 'all', value: '是否需要提前？' })
  const first = act('source', 'submit')
  await flow.run(first.view, undefined, first.value)
  assert.equal(view().current.source!.issues.length, 1)
  act('source', 'note', { id: '!0', value: '按原定时机揭晓' })
  const second = act('source', 'submit')
  await flow.run(second.view, undefined, second.value)
  assert.equal(view().current.source!.issues.length, 0)
  assert(view().current.source!.decisions!.some((d) => d.includes('按原定时机')))
  act('source', 'confirm')
  await run('design')
  const old = view().plan!.head
  act('plan', 'note', { id: 'all', value: '留存' })
  act('source', 'reopen')
  act('source', 'note', { id: 'all', value: '调整' })
  const job = act('source', 'submit')
  await flow.run(job.view, undefined, job.value)
  act('source', 'confirm')
  assert.equal(view().plan, undefined)
  assert.equal(db.history(id, old).paused?.[0].after, '留存')
})
test('批次重述和远距离伏笔共用蓝本，参考集不能重复交付', async (t) => {
  const { calls, run, act } = setup(t, 60)
  await run('understand')
  act('source', 'confirm')
  await run('design')
  act('plan', 'confirm')
  await run('write')
  const chunks = calls.filter((c) => c.task.kind === 'read')
  const second = chunks[1].task.data as { files: string[] }
  const third = chunks[2].task.data as { files: string[] }
  assert.equal(second.files.at(-1), 'inputs/21.txt')
  assert.equal(third.files[0], 'inputs/20.txt')
  const written = calls.filter((c) => c.task.kind === 'write')
  assert.equal(new Set(written.map((c) => JSON.stringify(c.task.shared))).size, 1)
  const handoff = (n: number) =>
    written.find((c) => c.task.scope[0] === n)!.task.data as { outlines: { id: string; text: string }[] }
  assert.deepEqual(handoff(20).outlines.slice(1), handoff(21).outlines.slice(0, 2))
  assert.match(handoff(20).outlines[1].text, /沉默/)
  assert.match(handoff(21).outlines[1].text, /回答/)
  assert.match(handoff(38).outlines[2].text, /旧伤/)
  const s = written[0].task.shared as { plan: { threads: { episodes: number[] }[] } }
  assert.deepEqual(s.plan.threads.at(-1)!.episodes, [16, 39])
})
test('缺文件只在原会话补交一次，不将未验收内容计入进度', async () => {
  const { Tasks } = await import('../server/modules/execution/tasks.ts')
  const { Invalid } = await import('../server/modules/execution/agentPort.ts')
  let sessions = 0,
    asks = 0,
    accepted = 0
  const tasks = new Tasks(
    {
      close() {},
      async session() {
        sessions++
        return {
          async close() {},
          async ask(_, problem) {
            asks++
            if (!problem) throw new Invalid('未写入候选文件')
            assert.match(problem, /未写入/)
            return { problems: [] }
          },
        }
      },
    },
    {
      load() {
        return undefined
      },
      save() {
        accepted++
      },
      progress() {},
    },
  )
  await tasks.one('核查', { kind: 'check', scope: [1], data: {}, prompt: '核查' }, (r) => r)
  assert.deepEqual([sessions, asks, accepted], [1, 2, 1])
})
test('集中核对问题在交付前处理，误报需明确依据', async (t) => {
  const { id, db, act, run, view } = setup(t, 2)
  await run('understand')
  act('source', 'confirm')
  await run('design')
  act('plan', 'confirm')
  await run('write')
  const op = db.operate(id, view().serial, { type: 'check' })
  db.publish(id, op.value!.key, { problems: ['疑似提前揭晓'] })
  await assert.rejects(run('export'))
  await assert.rejects(run('resolve', { no: 1, text: ' ' }))
  await run('resolve', { no: 1, text: '只在观众视角出现，主角尚未知情' })
  await run('export')
  assert.equal(view().production!.resolved?.length, 1)
})

test('只替换问题段，坏集不拖住后续批次，补写只处理缺集', async (t) => {
  const { act, run, view } = setup(t, 4)
  await run('understand')
  act('source', 'confirm')
  await run('design')
  act('plan', 'confirm')
  const plan = view().current.plan!
  const { Tasks } = await import('../server/modules/execution/tasks.ts')
  const { Invalid } = await import('../server/modules/execution/agentPort.ts')
  const { write } = await import('../server/modules/production/script.ts')
  const { verify } = await import('../server/modules/production/manuscript.ts')
  const saved: import('../shared/domain/model.ts').Manuscript[] = []
  const order: number[] = []
  const cache = new Map<string, unknown>()
  let missing = 2
  let fixed = false
  const tasks = new Tasks(
    {
      close() {},
      async session() {
        return {
          async close() {},
          async ask(task) {
            const n = task.scope[0]
            const data = task.data as { passage?: string }
            if (data.passage) {
              assert.equal(data.passage, '@店铺')
              return n === 1 ? '@店铺-夜-内' : '@店铺'
            }
            order.push(n)
            if (n === 3 && missing-- > 0) throw new Invalid('Agent 未写入候选文件')
            if (n <= 2 && !fixed) return '@店铺-日-内\n@店铺\n@陈露{等我。}'
            return '@店铺-日-内 @陈露{好。}'
          },
        }
      },
    },
    { load: (k) => cache.get(k), save: (k, _, v) => cache.set(k, v), progress() {} },
    { size: 2, limit: 1, engine: 'dsh', model: '' },
  )
  const resume = () =>
    write(
      tasks,
      view().current.source!,
      plan,
      saved.map((m) => m.no),
      (m) => saved.push(m),
    )
  await assert.rejects(resume(), /写作第 2 集 · 第 2 段/)
  assert.deepEqual(order, [1, 2, 3, 3, 4, 2, 3])
  assert.equal(saved[0].text, '@店铺-日-内\n\n@店铺-夜-内\n\n@陈露{等我。}')
  assert([...cache.values()].includes(saved[0].text))
  assert.throws(() => verify(plan, saved), /缺集/)
  fixed = true
  await resume()
  assert.deepEqual(order, [1, 2, 3, 3, 4, 2, 3, 2])
  verify(plan, saved)
})
