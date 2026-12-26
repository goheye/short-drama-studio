import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { FeedbackSessions } from '../server/modules/feedback/session.ts'
import { buildIntake } from '../server/modules/feedback/submit.ts'
import { cleanSummary } from '../shared/contracts/feedback.ts'
import { record } from '../server/infrastructure/desktop/diagnostics.ts'
import { isIntake } from '../../../packages/feedback-contracts/index.ts'

test('独立反馈只带最初现场，不传任务标识、项目文件或未过滤的密钥', async (t) => {
  const task = randomUUID()
  const session = randomUUID()
  const question = {
    session,
    context: { page: 'source', task },
    message: '医院怎么改？ token=private\nAuthorization: Basic dGVzdA==\n@小明走到门口。',
  }
  let calls = 0,
    turns = 0
  const helper = new FeedbackSessions(tmpdir(), async (_, __, dir, signal) => {
    calls++
    assert.deepEqual(readdirSync(dir), [])
    return async (prompt, emit, structured) => {
      turns++
      assert.equal(structured, true)
      assert.match(prompt, /原剧理解核对/)
      assert.match(prompt, /一个容易回答的问题/)
      assert.match(prompt, /以用户最后的纠正为准/)
      assert.match(prompt, /认可并希望保留的部分/)
      assert.match(prompt, /"page":"source"/)
      assert.ok(
        !prompt.includes(task) &&
          !prompt.includes('private') &&
          !prompt.includes('dGVzdA') &&
          !prompt.includes('小明'),
      )
      assert(!signal.aborted)
      emit(
        JSON.stringify(
          turns === 1
            ? { type: 'answer', message: '请在改编设计中修改。' }
            : { type: 'ready', message: '请核对', summary: '场景修改入口不够清楚', category: 'ux' },
        ),
      )
    }
  })
  t.after(() => helper.close())
  assert.equal((await helper.chat(question)).type, 'answer')
  assert.equal(
    (await helper.chat({ ...question, context: { page: 'home' }, message: '还是想反馈' })).type,
    'ready',
  )
  assert.equal(calls, 1)
  helper.stop(session)
  await helper.chat(question)
  assert.equal(calls, 2)
})
test('反馈助手返回非契约内容或取消时不提交、不暴露内部错误', async (t) => {
  const q = { session: randomUUID(), context: { page: 'home' }, message: '不方便' }
  const entered = Promise.withResolvers<void>()
  let broken = true
  const helper = new FeedbackSessions(tmpdir(), async () => async (_, emit) => {
    if (broken) {
      emit('内部路径 /tmp/private')
      return
    }
    entered.resolve()
    await new Promise(() => {})
  })
  t.after(() => helper.close())
  await assert.rejects(helper.chat(q), /直接反馈/)
  broken = false
  const active = helper.chat(q)
  await entered.promise
  await assert.rejects(helper.chat(q), /上一条/)
  helper.stop(q.session)
  await assert.rejects(active, /直接反馈/)
})
test('原话提交与助手摘要共用脱敏，关联诊断只保留同一任务', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-feedback-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const task = randomUUID()
  record(root, { event: 'task', task, engine: 'dsh' })
  record(root, { event: 'task-failed', task: randomUUID() })
  const summary = cleanSummary(
    '格式有误\n@人物{原文}\n@医院-日-内\nAPI_KEY=private\nBearer abcd\nghp_abcdef123456',
  )
  assert(!/原文|医院|private|abcd/.test(summary))
  assert.equal(cleanSummary(summary), summary)
  const fields = { id: randomUUID(), summary, category: 'ux', context: { page: 'script', task, episode: 2 } }
  const report = buildIntake(root, fields)
  assert(isIntake(report))
  assert(!('task' in report.context))
  assert.equal((report.diagnostics as { events: unknown[] }).events.length, 1)
  assert(!isIntake({ ...report, summary: 'token=private' }))
  assert(!isIntake({ ...report, context: { ...report.context, project: '剧名' } }))
  assert.throws(() => buildIntake(root, { ...fields, summary: 'sk-private' }))
  assert.throws(() => buildIntake(root, { ...fields, diagnostics: {} }))
  assert(!buildIntake(root, { ...fields, context: { page: 'home' } }).diagnostics)
})

test('授权头、带空格的口令和非标准剧本行不进入摘要或投递', () => {
  for (const raw of [
    'Authorization: Basic dGVzdA==',
    'password="a b secret"',
    '@医院（白天/室内）',
    '@小明走到门口。',
    '@Alice moves',
    '小明{对白}',
  ]) {
    assert.match(cleanSummary(raw), /^\[已(隐藏凭据|省略剧本内容)\]$/)
    assert.throws(() =>
      buildIntake(tmpdir(), { id: randomUUID(), summary: raw, context: { page: 'home' }, category: 'other' }),
    )
  }
})
