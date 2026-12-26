import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { setup, approve } from './setup.ts'
import { word } from './fixture.ts'
import { readWord } from '../server/infrastructure/documents/word.ts'
import { Projects, type Job } from '../server/modules/projects/store.ts'
import { command } from '../shared/contracts/validation.ts'
import { type Action, type Stage } from '../shared/domain/model.ts'

async function fixture(t: TestContext, episodes = 60) {
  const { root, db, id, view: read, flow, run } = setup(t, episodes)
  await run('understand')
  const act = (a: Action | { type: 'submit' }, stage: Stage = 'source') =>
    a.type === 'submit'
      ? approve(db, id, stage)
      : db.act(id, command.parse({ ...a, stage, serial: read().serial }))
  const finish = async (job: Job) => {
    await flow.run(read(), undefined, job)
    assert.equal(read()[job.stage]?.error, undefined)
    return read()
  }
  return { db, id, root, read, act, finish, run }
}
test('草稿隔离、进程重开、旧标签页的提交不能覆盖新内容', async (t) => {
  const { db, id, root, act, read } = await fixture(t)
  const old = read().serial
  act({ type: 'note', id: '@people', value: '保留动机' })
  assert.equal(new Projects(root).get(id).source.draft.notes['@people'], '保留动机')
  assert.throws(() => db.act(id, { stage: 'source', serial: old, type: 'confirm' }), /其他页面/)
  assert.throws(() => act({ type: 'confirm' }), /先处理/)
  const data = word(2)
  const other = db.create('乙', { data, episodes: readWord(data) })
  assert.deepEqual(db.get(other.id).source.draft.notes, {})
  assert.equal(db.list().length, 2)
})
test('中断、取消、迟到、失败和不完整输出保留原版及意见', async (t) => {
  const { root, act, db, read, finish } = await fixture(t)
  act({ type: 'note', id: 'all', value: '核对因果' })
  const first = act({ type: 'submit' }).value!
  assert.throws(() => act({ type: 'confirm' }), /修订中/)
  act({ type: 'cancel' })
  const second = act({ type: 'submit' }).value!
  assert.throws(() => db.finish(first, first.base), /过期/)
  db.finish(second, new Error('未生成'))
  assert.match(read().source.error!, /未生成/)
  const third = act({ type: 'submit' }).value!
  db.finish(third, { ...third.base, items: [] })
  assert.equal(read().source.head, 1)
  assert.match(read().source.error!, /不完整/)
  const fourth = act({ type: 'submit' }).value!
  new Projects(root).recover()
  assert.throws(() => db.finish(fourth, fourth.base), /过期/)
  assert.equal(read().source.draft.notes.all, '核对因果')
})
test('提交与确认分开，回退恢复草稿，重提后旧版仍可回看', async (t) => {
  const { act, finish, read, db, id } = await fixture(t)
  const item = { ...read().current.source!.items[0], text: '修订内容' }
  act({ type: 'edit', value: item })
  act({ type: 'note', id: '@people', value: '请核对' })
  const v2 = await finish(act({ type: 'submit' }).value!)
  assert.equal(v2.source.confirmed, false)
  assert.equal(v2.plan, undefined)
  act({ type: 'back' })
  assert.equal(read().source.draft.notes['@people'], '请核对')
  assert.equal(read().source.draft.edits[item.id]?.text, '修订内容')
  const v3 = await finish(act({ type: 'submit' }).value!)
  assert.equal(v3.current.source?.number, 3)
  assert.equal(db.history(id, v2.source.head).items[0].text, '修订内容')
})
test('蓝本仅提交后应用关联变化，重新审阅暂停下游，确认同版可恢复', async (t) => {
  const { act, run, read, db } = await fixture(t)
  assert.throws(() => act({ type: 'confirm' }, 'plan'), /先确认/)
  act({ type: 'confirm' })
  await run('design')
  act({ type: 'note', id: '@places', value: '汤改为每杯5美元' }, 'plan')
  const job = act({ type: 'submit' }, 'plan').value!
  const { revise } = await import('../server/modules/review/revision.ts')
  const { Tasks } = await import('../server/modules/execution/tasks.ts')
  const tasks = new Tasks(
    {
      async session() {
        return {
          async close() {},
          async ask() {
            return {
              updates: job.base.items
                .filter((r) => ['s1', 'e17', 'e60'].includes(r.id))
                .map((r) => ({
                  ...r,
                  text: r.id === 's1' ? '每杯5美元' : r.id === 'e17' ? '误收50美元，退45美元' : '两杯10美元',
                })),
              remove: [],
              threads: job.base.threads,
              issues: [],
              reason: '更新单价与退款',
              answers: { '@places': '已核对' },
            }
          },
        }
      },
      close() {},
    },
    { load: () => undefined, save() {}, progress() {} },
  )
  const result = await revise(tasks, job.base, job.draft, read().current.source)
  const ep = (n: number) => read().current.plan!.items.find((i) => i.id === 'e' + n)!.text
  assert.doesNotMatch(ep(17), /美元/)
  db.finish(job, result)
  assert.match(ep(17), /50美元.*45美元/)
  assert.match(ep(60), /10美元/)
  assert(read().current.plan!.linked.some((c) => c.title === '第 60 集'))
  act({ type: 'confirm' }, 'plan')
  act({ type: 'reopen' })
  assert.throws(() => act({ type: 'reopen' }, 'plan'), /暂停/)
  act({ type: 'confirm' })
  assert.equal(read().plan?.confirmed, true)
})
test('改用新原剧时取消旧任务，保留蓝本草稿，不能跨来源回退', async (t) => {
  const { act, finish, read, db, run } = await fixture(t)
  act({ type: 'confirm' })
  await run('design')
  const old = read().plan!.head
  act({ type: 'note', id: 'all', value: '复核' }, 'plan')
  const job = act({ type: 'submit' }, 'plan').value!
  act({ type: 'reopen' })
  act({ type: 'note', id: 'all', value: '原剧调整' })
  await finish(act({ type: 'submit' }).value!)
  act({ type: 'confirm' })
  assert.throws(() => db.finish(job, job.base), /过期/)
  assert.equal(db.history(read().id, old).paused?.[0].after, '复核')
  assert.equal(read().plan, undefined)
  await run('design')
  assert.equal(read().current.plan?.source, read().source.head)
  assert.equal(read().current.plan?.parent, undefined)
  assert.equal(read().plan?.confirmed, false)
})
test('新增、批注、删除和撤销保留草稿关系，移除不改原版本', async (t) => {
  const { act, read, finish } = await fixture(t)
  const row = { id: 'new-1', group: 'people' as const, name: '修理工', info: '第 4 集', text: '首次见面' }
  act({ type: 'edit', value: row })
  assert.throws(() => act({ type: 'note', id: row.id, value: '核对' }))
  act({ type: 'undo', id: row.id })
  assert.deepEqual(read().source.draft.notes, {})
  act({ type: 'edit', value: row })
  await finish(act({ type: 'submit' }).value!)
  act({ type: 'edit', value: { ...row, id: 'new-2', name: '客人' } })
  act({ type: 'remove', id: 'new-1' })
  assert(read().current.source!.items.some((r) => r.id === 'new-1'))
  const v = await finish(act({ type: 'submit' }).value!)
  assert(v.current.source!.items.some((r) => r.id === 'new-2'))
  assert(!v.current.source!.items.some((r) => r.id === 'new-1'))
  act({ type: 'back' })
  assert.equal(read().source.draft.edits['new-1'], null)
})
test('重复姓名必须消除，原集编号与剧集个数受保护', async (t) => {
  const { act, read, run, finish } = await fixture(t)
  const ep = read().current.source!.items.find((r) => r.id === 'e17')!
  assert.throws(() => act({ type: 'edit', value: { ...ep, info: '第 18 集' } }), /集号/)
  assert.throws(() => act({ type: 'remove', id: ep.id }), /人物或场景/)
  act({ type: 'confirm' })
  await run('design')
  const row = { id: 'new-1', group: 'people' as const, name: '陈露', info: '第 4 集', text: '配角' }
  act({ type: 'edit', value: row }, 'plan')
  await finish(act({ type: 'submit' }, 'plan').value!)
  assert.throws(() => act({ type: 'confirm' }, 'plan'), /重名/)
  act({ type: 'edit', value: { ...row, name: '陈露的朋友' } }, 'plan')
  await finish(act({ type: 'submit' }, 'plan').value!)
  act({ type: 'confirm' }, 'plan')
  assert(read().plan!.confirmed)
})
test('分集只用集号，编辑、批注和跨集调整均无需标题', async (t) => {
  const { read, act, finish, run } = await fixture(t)
  const ep = read().current.source!.items.find((r) => r.id === 'e17')!
  assert(!('name' in ep))
  assert.equal(
    command.safeParse({ serial: 1, stage: 'source', type: 'edit', value: { ...ep, name: '虚构标题' } })
      .success,
    false,
  )
  act({ type: 'edit', value: { ...ep, text: '母亲追问原因。' } })
  act({ type: 'note', id: '@episodes', value: '保留悬念' })
  const v = (await finish(act({ type: 'submit' }).value!)).current.source!
  assert.deepEqual(
    v.personal.map((c) => c.title),
    ['编辑 · 第 17 集', '批注 · 分集大纲'],
  )
  assert.equal(v.answers[0].title, '分集大纲')
  act({ type: 'confirm' })
  await run('design')
  assert(
    read()
      .current.plan!.items.filter((r) => r.group === 'episodes')
      .every((r) => !('name' in r)),
  )
})

test('侧栏仅返回摘要，任务期间拒绝归档，恢复后保留审阅内容', async (t) => {
  const { db, id, view, act, run, root } = setup(t, 4)
  const pending = db.operate(id, view().serial, { type: 'understand' })
  assert.equal(db.list()[0].running, true)
  assert.throws(() => db.manage(id, pending.view.serial, { type: 'archive' }), /任务运行/)
  await run('stop')
  await run('understand')
  act('source', 'note', { id: 'all', value: '核对货单' })
  const original = view()
  const changed = db.manage(id, original.serial, { type: 'rename', name: '重命名' })
  assert.throws(() => db.manage(id, original.serial, { type: 'archive' }), /状态已变化/)
  const hidden = db.manage(id, changed.serial, { type: 'archive' })
  const [meta] = new Projects(root).list()
  assert.equal(meta.archived, true)
  assert.equal(meta.phase, '原剧审阅')
  assert.equal(meta.name, '重命名')
  assert(!('source' in meta || 'production' in meta))
  assert.throws(() => db.operate(id, hidden.serial, { type: 'understand' }), /先从侧栏恢复/)
  const restored = db.manage(id, hidden.serial, { type: 'restore' })
  assert.deepEqual(restored.current, original.current)
  assert.deepEqual(restored.source, original.source)
  assert.deepEqual(restored.production, original.production)
})

test('纯讨论方案可重启后批准，拒绝直提、旧文本、重复批准与过期草稿', async (t) => {
  const { db, id, read, act, root, finish } = await fixture(t)
  const body = { intent: '动机', approach: '核对', effects: '连贯', preserve: '不改结局' }
  assert(!command.safeParse({ type: 'submit', stage: 'source', serial: read().serial }).success)
  const old = db.propose(id, 'source', read().serial, body).source.proposal!
  assert.throws(() => act({ type: 'confirm' }), /待审方案/)
  act({ type: 'editProposal', id: old.id, body: { ...body, intent: '明确动机' } })
  assert.throws(() => act({ type: 'approveRevision', id: old.id }), /方案已变化/)
  const saved = new Projects(root).get(id).source.proposal!
  const job = act({ type: 'approveRevision', id: saved.id }).value!
  assert.throws(() => act({ type: 'approveRevision', id: saved.id }))
  const next = await finish(job)
  assert.deepEqual(next.current.source?.proposal, saved)
  assert(!next.source.confirmed && !next.source.proposal)
  const stale = db.propose(id, 'source', next.serial, body).source.proposal!
  act({ type: 'note', id: '@places', value: '保持医院' })
  assert.throws(() => act({ type: 'approveRevision', id: stale.id }), /草稿已变化/)
  act({ type: 'discardProposal', id: stale.id })
  assert.equal(read().source.draft.notes['@places'], '保持医院')
})

test('确认新原剧写入失败时撤销蓝本归档，重试提交后才通知一次', async (t) => {
  const { act, finish, read, db, root, id, run } = await fixture(t, 75)
  act({ type: 'confirm' })
  await run('reduce', { start: 36 })
  await run('approve', { start: 36 })
  await run('design')
  const plan = read().plan!.head
  act({ type: 'note', id: 'all', value: '保留这条蓝本意见' }, 'plan')
  act({ type: 'reopen' })
  act({ type: 'note', id: 'all', value: '复核人物' })
  await finish(act({ type: 'submit' }).value!)

  const before = read()
  assert.equal(before.production!.cut?.start, 36)
  assert.equal(before.production!.map?.find((m) => m.no === 36)?.original, 51)
  const stamp = db.stamp(id)
  const notices: number[] = []
  db.onChange = (projectId, state) => {
    assert.equal(projectId, id)
    assert.equal(new Projects(root).get(id).serial, state.serial)
    notices.push(state.serial)
  }
  const sql = new DatabaseSync(join(root, id, 'project.sqlite'))
  try {
    // 写入暂停记录后再中断项目更新，确保测试确实走到了事务中途。
    sql.exec(`CREATE TRIGGER fail_confirm BEFORE UPDATE ON project
      WHEN EXISTS (SELECT 1 FROM paused)
      BEGIN SELECT RAISE(ABORT, '模拟项目写入失败'); END`)
    assert.throws(() => act({ type: 'confirm' }), /模拟项目写入失败/)
    const reopened = new Projects(root)
    assert.deepEqual(reopened.get(id), before)
    assert.equal(reopened.history(id, plan).paused, undefined)
    assert.equal(reopened.stamp(id), stamp)
    assert.deepEqual(notices, [])
    sql.exec('DROP TRIGGER fail_confirm')
  } finally {
    sql.close()
  }

  act({ type: 'confirm' })
  const reopened = new Projects(root)
  assert.equal(reopened.get(id).source.confirmed, true)
  const after = reopened.get(id)
  assert.equal(after.plan, undefined)
  assert.equal(after.production!.cut, undefined)
  assert.equal(after.production!.map, undefined)
  assert.equal(reopened.history(id, plan).paused?.[0].after, '保留这条蓝本意见')
  assert.notEqual(reopened.stamp(id), stamp)
  assert.deepEqual(notices, [before.serial + 1])
  assert.throws(() => act({ type: 'confirm' }), /已确认/)
  assert.deepEqual(notices, [before.serial + 1])
})
