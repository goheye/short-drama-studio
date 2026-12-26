import test from 'node:test'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Server } from 'node:http'
import assert from 'node:assert/strict'
import { application } from '../../workbench/tests/web.ts'
import { feedbackServer } from '../app/feedback.ts'
import type { Issue } from '../modules/intake.ts'

test('无项目、未登录，助手只生成候选，用户确认后仅投递修改后的摘要一次', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'feedback-relay-'))
  const previous = process.env.WORKBENCH_CLOUD
  const servers: Server[] = []
  t.after(async () => {
    if (previous === undefined) delete process.env.WORKBENCH_CLOUD
    else process.env.WORKBENCH_CLOUD = previous
    for (const s of servers.reverse()) {
      s.close()
      await once(s, 'close')
    }
    rmSync(dir, { recursive: true, force: true })
  })
  async function start(s: Server) {
    servers.push(s)
    s.listen(0, '127.0.0.1')
    await once(s, 'listening')
    return 'http://127.0.0.1:' + (s.address() as { port: number }).port
  }
  const published: Issue[] = []
  process.env.WORKBENCH_CLOUD = await start(
    feedbackServer(dir, undefined, {
      async check() {},
      async find() {
        return undefined
      },
      async create(issue) {
        published.push(issue)
        return 17
      },
    }),
  )
  const url = await start(
    application(join(dir, 'local'), undefined, async () => async (_, emit) => {
      emit(JSON.stringify({ type: 'ready', message: '已整理', summary: '助手初稿', category: 'ux' }))
    }),
  )
  const post = async (path: string, data: unknown) => {
    const response = await fetch(url + '/api/feedback/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    })
    assert.equal(response.status, 200)
    return response.json()
  }
  const session = randomUUID(),
    context = { page: 'home' }
  const reply = await post('chat', { session, context, message: '原始描述' })
  assert.equal(reply.summary, '助手初稿')
  await post('stop', { session })
  assert.equal(published.length, 0)
  const report = { id: randomUUID(), category: reply.category, context, summary: '找不到导入按钮' }
  for (let i = 0; i < 2; i++) assert.deepEqual(await post('submit', report), { id: report.id })
  assert.equal(published.length, 1)
  assert.match(published[0].body, /找不到导入按钮/)
  assert.doesNotMatch(published[0].body, /助手初稿|原始描述/)
})
