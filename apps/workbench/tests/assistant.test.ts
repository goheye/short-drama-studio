import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Discussions, type input } from '../server/modules/assistant/index.ts'
import { setup, example } from './setup.ts'
import type { z } from 'zod'
import { projectSnapshot, restore } from '../server/infrastructure/persistence/sync-snapshot.ts'
import { unzipSync } from 'fflate'
import { Workflow } from '../server/app/workflow.ts'

function request(serial: number): z.infer<typeof input> {
  return {
    engine: 'dsh',
    model: '',
    mode: 'chat',
    refs: [],
    stage: 'source',
    position: '人物',
    message: '只在聊天出现的私有标识',
    session: crypto.randomUUID(),
    serial,
    continuing: false,
  }
}
test('讨论不改项目，线索草稿与方案可换机执行，版本原文随快照保留', async (t) => {
  const a = setup(t, 3),
    b = setup(t, 2)
  await a.run('understand')
  a.act('source', 'thread', { index: 0, text: '先发现货单，再交给店主。' })
  a.act('source', 'note', { id: '@people', value: '保持店主身份' })
  const q = request(a.view().serial)
  let turns = 0
  const d = new Discussions(async (_, __, cwd) => async (prompt, emit) => {
    assert.equal(JSON.parse(readFileSync(join(cwd, 'project.json'), 'utf8')).changes.length, 2)
    if (!turns++) emit('收到')
    else emit(JSON.stringify(example))
  })
  t.after(() => d.close())
  await d.run(
    a.db,
    a.id,
    q,
    () => {},
    () => {},
  )
  assert.equal(a.view().serial, q.serial)
  await d.run(
    a.db,
    a.id,
    { ...q, mode: 'proposal', continuing: true },
    () => {},
    () => {},
  )
  d.close()
  const snap = await projectSnapshot(join(a.root, a.id), a.id, 'dev', 0)
  assert(!Buffer.from(unzipSync(snap.data)['project.sqlite']).includes(q.message))
  restore(b.root, a.id, snap.data, snap.sha256, 1, 'owner')
  const v = b.db.get(a.id),
    p = v.source.proposal!
  assert.deepEqual(p.body, example)
  const job = b.db.act(a.id, { type: 'approveRevision', stage: 'source', id: p.id, serial: v.serial })
  await new Workflow(b.db, b.connect).run(job.view, undefined, job.value)
  const latest = b.db.get(a.id)
  assert.equal(latest.source.error, undefined)
  assert.equal(latest.current.source?.threads?.[0].text, '先发现货单，再交给店主。')
  assert.deepEqual(latest.current.source?.proposal, p)
  assert(!latest.source.confirmed)
  const again = await projectSnapshot(join(b.root, a.id), a.id, 'dev', 1)
  const c = setup(t, 1)
  restore(c.root, a.id, again.data, again.sha256, 2, 'owner')
  assert.deepEqual(c.db.history(a.id, latest.source.head).proposal, p)
})
test('停止、跨项目引用、澄清与迟到方案均不能覆盖待审内容', async (t) => {
  const a = setup(t, 3)
  await a.run('understand')
  const old = a.db.propose(a.id, 'source', a.view().serial, example)
  const q = { ...request(old.serial), mode: 'proposal' as const }
  const gate = Promise.withResolvers<void>()
  const d = new Discussions(async () => async (prompt, emit) => {
    await gate.promise
    emit(JSON.stringify(example))
  })
  t.after(() => d.close())
  const run = (x: typeof q) =>
    d.run(
      a.db,
      a.id,
      x,
      () => {},
      () => {},
    )
  await assert.rejects(
    run({ ...q, refs: [{ project: 'other', version: 1, stage: 'source', key: 's1', title: '旧引用' }] }),
    /引用/,
  )
  const pending = run(q)
  d.stop(a.id, q.session)
  gate.resolve()
  await assert.rejects(pending)
  a.act('source', 'note', { id: 'all', value: '保留' })
  await assert.rejects(run(q), /变化/)
  const other = new Discussions(async () => async (_, emit) => emit('{"question":"要更换场景吗？"}'))
  t.after(() => other.close())
  assert.deepEqual(
    await other.run(
      a.db,
      a.id,
      { ...q, serial: a.view().serial },
      () => {},
      () => {},
    ),
    { answer: '要更换场景吗？' },
  )
  assert.deepEqual(a.view().source.proposal, old.source.proposal)
})

test('重名按出场定位，讨论和出方案不写蓝本，批准后改名并确认', async (t) => {
  const a = setup(t, 3)
  await a.run('understand')
  a.act('source', 'confirm')
  await a.run('design')
  const duplicate = { id: 'new-1', group: 'people', name: '陈露', info: '客人', text: '问路' }
  a.act('plan', 'edit', { value: duplicate })
  const apply = async () => {
    const job = a.act('plan', 'submit')
    await a.flow.run(job.view, undefined, job.value)
  }
  await apply()
  assert.throws(() => a.act('plan', 'confirm'), /陈露（重名）/)
  const d = new Discussions(async (_, __, cwd) => async (prompt, emit) => {
    const material = JSON.parse(readFileSync(join(cwd, 'project.json'), 'utf8'))
    assert.equal(material.nameConflicts.length, 1)
    assert.deepEqual(
      material.nameConflicts[0].entries.map((x: { info: string }) => x.info),
      ['店主', '客人'],
    )
    assert.equal(material.nameConflicts[0].entries[0].episodes.length, 3)
    assert.match(prompt, /名称冲突/)
    emit('请按身份区分')
  })
  t.after(() => d.close())
  const q = { ...request(a.view().serial), stage: 'plan' as const }
  await d.run(
    a.db,
    a.id,
    q,
    () => {},
    () => {},
  )
  assert.equal(a.view().serial, q.serial)
  a.act('plan', 'edit', { value: { ...duplicate, name: '问路的客人' } })
  const before = a.view().plan!.head
  const approved = a.act('plan', 'submit')
  assert.equal(a.view().plan!.head, before)
  await a.flow.run(approved.view, undefined, approved.value)
  a.act('plan', 'confirm')
  assert(a.view().plan!.confirmed)
})
