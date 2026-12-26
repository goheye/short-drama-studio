import { zipSync } from 'fflate'
import { digest } from '../../../packages/sync-contracts/validate.ts'
import assert from 'node:assert/strict'
import { randomBytes, scryptSync } from 'node:crypto'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'

test('账号、项目快照上传和过期版本会被拒绝', async () => {
  const root = await mkdtemp(join(tmpdir(), 'chuhai-cloud-'))
  process.env.CLOUD_DATA = root
  const { cloudServer } = await import('../app/server.ts')
  const server = cloudServer()
  const db = new DatabaseSync(join(root, 'cloud.sqlite'))
  const salt = randomBytes(16)
  db.prepare('insert into users values(?,?,?,?)').run(
    'user-test',
    'tester',
    `scrypt:${salt.toString('hex')}:${scryptSync('pass', salt, 64).toString('hex')}`,
    new Date().toISOString(),
  )
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve()),
  )
  try {
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    const login = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'tester', password: 'pass' }),
    })
    assert.equal(login.status, 200)
    const { token } = (await login.json()) as { token: string }
    const auth = {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    }
    const id = 'review-12345678-1234-1234-1234-123456789abc'
    assert.equal(
      (
        await fetch(base + '/api/projects', {
          method: 'POST',
          headers: auth,
          body: JSON.stringify({ id, name: '测试剧' }),
        })
      ).status,
      201,
    )
    const upload = {
      authorization: `Bearer ${token}`,
      'content-type': 'application/zip',
      'if-match': 'revision-0',
    }
    const url = base + '/api/projects/' + id + '/snapshots'
    function pack(n: number) {
      const data: Record<string, Buffer> = {
        'project.sqlite': Buffer.from('db' + n),
        'source/episodes.json': Buffer.from('[]'),
        'source/original.docx': Buffer.from('sample'),
      }
      const files = Object.entries(data).map(([path, d]) => ({
        path,
        sha256: digest(d),
        size: d.length,
      }))
      return Buffer.from(
        zipSync({
          ...data,
          'manifest.json': Buffer.from(
            JSON.stringify({
              projectId: id,
              baseRevision: 0,
              schemaVersion: 1,
              files,
            }),
          ),
        }),
      )
    }
    const post = (body: Buffer) =>
      fetch(url, { method: 'POST', headers: upload, body })
    assert.equal((await post(Buffer.from('bad'))).status, 400)
    const bodies = [pack(1), pack(2)]
    const results = await Promise.all(bodies.map(post))
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409])
    const current = await fetch(url + '/current', { headers: auth })
    assert.deepEqual(
      Buffer.from(await current.arrayBuffer()),
      bodies[results.findIndex((r) => r.status === 201)],
    )
    assert.equal((await post(pack(3))).status, 409)
    assert.equal(
      (
        await fetch(base + '/api/auth/logout', {
          method: 'POST',
          headers: auth,
        })
      ).status,
      200,
    )
    assert.equal((await fetch(url + '/current', { headers: auth })).status, 401)
  } finally {
    db.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
