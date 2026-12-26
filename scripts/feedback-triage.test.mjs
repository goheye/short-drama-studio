import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { inbox } from './feedback-inbox.mjs'
import { submit } from './feedback-triage.mjs'

function setup(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(
    'CREATE TABLE intake(id TEXT PRIMARY KEY,created INTEGER,due INTEGER DEFAULT 0,github INTEGER,uncertain INTEGER DEFAULT 0,issue TEXT,report TEXT)',
  )
  const ids = [randomUUID(), randomUUID()]
  for (const id of ids)
    db.prepare("INSERT INTO intake(id,issue,report) VALUES(?,?,'private')").run(
      id,
      JSON.stringify({ body: '现场和版本\n**用户确认的描述**\n\n    合成反馈\n    第二段原话', labels: ['source:user'] }),
    )
  const queue = (...args) => inbox(db, ...args)
  const plan = { action: 'create', publicSummary: true, ids, title: '合成', body: '测试' }
  const repo = {
    private: false,
    full_name: 'goheye/short-drama-studio',
    has_issues: true,
  }
  return { queue, ids, plan, repo }
}
test('两条合并成一个 Issue，重试不重复投递，列表不包含附件', (t) => {
  const { queue, plan, repo } = setup(t)
  assert.ok(!JSON.stringify(queue('list')).includes('private'))
  let posts = 0
  const api = (path, data) => {
    if (!path) return repo
    posts++
    assert.ok(plan.ids.every(id => !data.body.includes(id)))
    assert.deepEqual(data.labels, ['source:user'])
    return { ...data, number: 10 }
  }
  const { fingerprint } = submit(plan, queue, api)
  assert.equal(posts, 0)
  assert.throws(() => submit({ ...plan, title: '变化' }, queue, api, fingerprint), /重新核对/)
  assert.equal(submit(plan, queue, api, fingerprint).issue, 10)
  assert.throws(() => submit(plan, queue, api))
  assert.equal(posts, 1)
  assert.equal(queue('check'), false)
})
test('丢回执后按原标记补记评论，拒绝错配与重复创建', (t) => {
  const { queue, plan, repo, ids } = setup(t)
  const existing = { number: 5, state: 'open', url: 'url' }
  let receipt
  const api = (path, data) => {
    if (!path) return repo
    if (path === '/issues/5') return existing
    if (path === '/issues/comments/6') return receipt
    assert.equal(path, '/issues/5/comments')
    receipt = { body: data.body, issue_url: existing.url }
    throw Error('lost')
  }
  const comment = { ...plan, action: 'comment', issue: 5 }
  const { fingerprint } = submit(comment, queue, api)
  assert.throws(
    () => submit(comment, queue, api, fingerprint),
    /lost/,
  )
  assert.throws(() => submit(plan, queue, api))
  const recover = { action: 'recover', ids, issue: 5, comment: 6 }
  assert.throws(() => submit({ ...recover, ids: [ids[1]] }, queue, api))
  assert.throws(() => submit({ ...recover, ids: [ids[0]] }, queue, api))
  assert.throws(() => submit({ ...recover, ids: ids.toReversed() }, queue, api))
  assert.equal(submit(recover, queue, api).recovered, 2)
})
test('公开目标与文本校验失败保留反馈，重叠领取整组回滚，咨询可跳过', (t) => {
  const { queue, plan, repo, ids } = setup(t)
  assert.throws(() => submit(plan, queue, () => ({ ...repo, private: true })))
  assert.throws(() =>
    submit({ ...plan, body: 'token=example' }, queue, () => repo),
  )
  for (const extra of [{ publicSummary: false }, { body: '原文：合成反馈' }, { title: ids[0] }, { title: '第二段原话' }])
    assert.throws(() => submit({ ...plan, ...extra }, queue, () => repo), /脱敏/)
  queue('reserve', [ids[1]])
  assert.throws(() => queue('reserve', ids))
  assert.equal(submit({ action: 'skip', ids: [ids[0]] }, queue).skipped, 1)
  assert.equal(queue('check'), false)
})

test('明确限流后可以重试，未确认的提交另列且不阻塞后续处理', (t) => {
  const { queue, plan, repo, ids } = setup(t)
  const reject = (path) => {
    if (!path) return repo
    throw Object.assign(Error('rate limit'), {
      stderr: 'gh: limited (HTTP 429)',
    })
  }
  const { fingerprint } = submit(plan, queue, reject)
  assert.throws(() => submit(plan, queue, reject, fingerprint))
  assert.equal(queue('list').length, 2)
  queue('reserve', [ids[0]])
  assert.equal(queue('list')[0].id, ids[1])
  assert.equal(queue('uncertain')[0].id, ids[0])
})
test('暂存前二十条后下一条可见，空队列不触发，人工确认后恢复', (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(
    'CREATE TABLE intake(id TEXT PRIMARY KEY,created INTEGER,github INTEGER,uncertain INTEGER DEFAULT 0,due INTEGER DEFAULT 0,issue TEXT)',
  )
  const ids = Array.from({ length: 21 }, () => randomUUID())
  ids.forEach((id, i) =>
    db
      .prepare('INSERT INTO intake(id,created,issue) VALUES(?,?,?)')
      .run(id, i, JSON.stringify({ body: '合成', labels: [] })),
  )
  const queue = (...args) => inbox(db, ...args)
  submit({ action: 'hold', ids: ids.slice(0, 20) }, queue)
  assert.equal(queue('list')[0].id, ids[20])
  submit({ action: 'hold', ids: ids.slice(20) }, queue)
  assert.equal(queue('check'), false)
  assert.equal(queue('held', [], 20)[0].id, ids[20])
  submit({ action: 'resume', ids: [ids[0]] }, queue)
  assert.equal(queue('list')[0].id, ids[0])
  queue('resume', ids.slice(1))
  queue('reserve', ids.slice(0, 20))
  queue('reserve', ids.slice(20))
  assert.equal(queue('uncertain').length, 20)
  assert.deepEqual(
    queue('verify', [ids[20], ids[0]]).map((r) => r.id),
    [ids[20], ids[0]],
  )
})
