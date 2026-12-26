import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { Octokit } from '@octokit/core'
import { valid } from '../modules/feedback.ts'
import { isIntake, type Intake } from '../../../packages/feedback-contracts/index.ts'
import { feedbackServer } from '../app/feedback.ts'
import { intakeStore } from '../infrastructure/intake.ts'
import { githubPublisher } from '../infrastructure/github.ts'
import { deliverNext } from '../modules/intake.ts'

function report(): Intake {
  return {
    id: randomUUID(),
    summary: '这里太麻烦 @mention\nCloses #25',
    category: 'ux',
    context: { page: 'script', episode: 32, failed: true },
    version: '1.0.0-beta.1',
    image: { mimeType: 'image/jpeg', data: '/9j/abcd' },
    diagnostics: {
      version: '1.0.0-beta.1',
      platform: 'linux',
      arch: 'x64',
      events: [{ event: 'start', version: '1.0.0-beta.1', time: new Date().toISOString() }],
      desktop: [],
    },
  }
}
function temporary(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'feedback-intake-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('匿名反馈按来源限频，重试幂等，带令牌时必须校验且诊断仍用白名单', async (t) => {
  const dir = temporary(t)
  const start = async (s: Server) => {
    s.listen(0, '127.0.0.1')
    await once(s, 'listening')
    return 'http://127.0.0.1:' + (s.address() as { port: number }).port
  }
  const auth = createServer((req, res) =>
    res
      .writeHead(req.headers.authorization === 'Bearer ok' ? 200 : 401)
      .end('{"id":"user"}'),
  )
  const app = feedbackServer(dir, await start(auth))
  const endpoint = (await start(app)) + '/api/feedback/intake'
  t.after(() => {
    app.close()
    auth.close()
  })
  const post = (data: unknown, headers: Record<string, string> = {}) =>
    fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(data) })
  const body = report()
  assert.equal(
    (await post(body, { authorization: 'Bearer invalid' })).status,
    401,
  )
  assert.equal(
    (await post({ ...body, diagnostics: { raw: 'excluded' } })).status,
    400,
  )
  assert.equal(
    (await post({ ...body, summary: 'api_key=private' })).status,
    400,
  )
  const [a, b] = await Promise.all([post(body), post(body)])
  assert.deepEqual([a.status, b.status].sort(), [200, 201])
  assert.deepEqual(await a.json(), { id: body.id })
  assert.deepEqual(await b.json(), { id: body.id })
  assert.equal((await post({ ...body, summary: '改内容' })).status, 409)
  for (let i = 0; i < 4; i++) assert.equal((await post(report())).status, 201)
  assert.equal(
    (await post(report(), { 'x-forwarded-for': '203.0.113.42' })).status,
    429,
  )
  assert.equal(
    (await post(report(), { 'x-feedback-source': '203.0.113.42' })).status,
    201,
  )
  assert.equal(
    (await post(report(), { authorization: 'Bearer ok' })).status,
    201,
  )
  assert.equal((await post(body)).status, 200)
})

test('仅向指定私库发送现场和摘要，失败后退避，丢失响应并重启后核对编号不重复创建', async (t) => {
  const dir = temporary(t)
  const body = report()
  let now = Date.now(),
    creates = 0,
    marker = '',
    privateRepo = false
  let queue = intakeStore(dir, () => now)
  t.after(() => queue.close())
  assert.equal(queue.accept(body, 'source', 'secret-account'), 201)
  const client = new Octokit({
    request: {
      fetch: async (url: string, options: RequestInit) => {
        const path = new URL(url).pathname
        assert.ok(
          [
            '/repos/goheye/script-adapt',
            '/repos/goheye/script-adapt/issues',
          ].includes(path),
        )
        if (options.method === 'POST') {
          creates++
          assert.equal(path, '/repos/goheye/script-adapt/issues')
          const sent = JSON.parse(String(options.body))
          assert.deepEqual(Object.keys(sent).sort(), [
            'body',
            'labels',
            'title',
          ])
          assert.deepEqual(sent.labels, [
            'source:user',
            'type:ux',
            'area:script',
          ])
          assert.doesNotMatch(
            JSON.stringify(sent),
            /secret-account|linux|\/9j\/|diagnostics/,
          )
          assert.match(sent.body, /第 32 集/)
          assert.ok(sent.body.includes(body.id))
          marker = sent.body
          throw Error('lost response')
        }
        if (path.endsWith('/issues'))
          return Response.json([{ body: marker, number: 23 }])
        return Response.json({
          private: privateRepo,
          full_name: 'goheye/script-adapt',
        })
      },
    },
  })
  const github = githubPublisher(client)
  await deliverNext(queue, github)
  assert.equal(creates, 0)
  assert.equal(queue.next(), undefined)
  privateRepo = true
  now += 60000
  await deliverNext(queue, github)
  assert.equal(creates, 1)
  assert.ok(marker)
  queue.close()
  now += 120000
  queue = intakeStore(dir, () => now)
  await deliverNext(queue, github)
  assert.equal(creates, 1)
  assert.equal(queue.read(body.id)?.github, 23)
  assert.equal(queue.accept({ ...body, diagnostics: undefined }, 'source'), 200)
  assert.deepEqual(queue.pending(), [])
  now += 31 * 86400000
  queue.clean()
  assert.equal(queue.read(body.id)?.report, null)
  assert.equal(queue.accept({ ...body, diagnostics: undefined }, 'source'), 200)
})

test('未配置标签也能创建，满额附件拒收后可移除附件提交', async (t) => {
  const dir = temporary(t)
  const queue = intakeStore(dir, Date.now, 1)
  t.after(() => queue.close())
  const body = report()
  assert.equal(queue.accept(body, 'source'), 413)
  assert.equal(queue.accept({ ...body, image: undefined }, 'source'), 201)
  const labels: boolean[] = []
  const github = githubPublisher(
    new Octokit({
      request: {
        fetch: async (_url: string, options: RequestInit) => {
          if (options.method !== 'POST')
            return Response.json({
              private: true,
              full_name: 'goheye/script-adapt',
            })
          const sent = JSON.parse(String(options.body))
          labels.push(!!sent.labels)
          return sent.labels
            ? Response.json({ message: 'invalid labels' }, { status: 422 })
            : Response.json({ number: 77 }, { status: 201 })
        },
      },
    }),
  )
  await deliverNext(queue, github)
  assert.deepEqual(labels, [true, false])
  assert.equal(queue.read(body.id)?.github, 77)
})

test('预发布版本贯通反馈、诊断和事件，拒绝非法版本', () => {
  const base = report()
  for (const version of ['dev', '1.0.0', '1.0.0-beta.1', '1.0.0-rc.2', '1.0.0-beta.0', '1.0.0-rc.02', '1.0.0/']) {
    const ok = ['dev', '1.0.0', '1.0.0-beta.1', '1.0.0-rc.2'].includes(version)
    assert.equal(isIntake({ ...base, version }), ok)
    const diagnostics = report().diagnostics as Record<string, unknown>
    assert.equal(valid({ ...diagnostics, version }), ok)
    assert.equal(valid({ ...diagnostics, events: [{ event: 'start', time: new Date().toISOString(), version }] }), ok)
  }
})
