import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { Projects } from '../../workbench/server/modules/projects/store.ts'
import { Sync } from '../../workbench/server/modules/sync/sync.ts'
import { word } from '../../workbench/tests/fixture.ts'
import { readWord } from '../../workbench/server/infrastructure/documents/word.ts'

test('两台工作台接续、离线补传、冲突双方选择及恢复副本', async () => {
  const dir = () => mkdtempSync(join(tmpdir(), 'relay-'))
  process.env.CLOUD_DATA = dir()
  const { cloudServer } = await import('../app/server.ts')
  let server = cloudServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const remote = process.env.SYNC_TEST_ENDPOINT
  const url = remote || 'http://127.0.0.1:' + (server.address() as any).port
  const username = 'relaytest'
  const password = remote ? readFileSync(process.env.SYNC_TEST_SECRET!, 'utf8').trim() : 'test-only-password'
  if (!remote)
    execFileSync(process.execPath, [join(import.meta.dirname, '../app/create-user.ts'), username], {
      input: password,
    })
  const a = new Sync(new Projects(dir()), url),
    b = new Sync(new Projects(dir()), url)
  const data = word(3)
  const { id } = a.store.create('合成测试', { data, episodes: readWord(data) })
  const change = (x: Sync, name: string) =>
    x.store.manage(id, x.store.get(id).serial, { type: 'rename', name })
  try {
    for (const x of [a, b]) {
      x.start()
      await x.action({ action: 'login', username, password })
      assert.equal(x.status().enabled, false)
      const st = await x.action({ action: 'enable' })
      assert.deepEqual(st.errors, {})
      assert.equal(st.error, '')
    }
    assert.equal(b.store.get(id).name, '合成测试')
    change(b, '家里')
    if (!remote) {
      await new Promise<void>((r) => server.close(() => r()))
      await b.run()
      assert.ok(b.status().error)
      const replacement = cloudServer()
      replacement.listen(Number(new URL(url).port), '127.0.0.1')
      await once(replacement, 'listening')
      server = replacement
    }
    await b.run()
    await a.run()
    assert.equal(a.store.get(id).name, '家里')
    for (const side of ['remote', 'local']) {
      change(a, '公司' + side)
      change(b, '家里' + side)
      await a.run()
      await b.run()
      assert.throws(() => b.assertWritable(id))
      const c = b.status().conflicts[id]
      await b.action({
        action: side,
        id,
        revision: c.remote.currentRevision,
        stamp: c.stamp,
      })
      await a.run()
      assert.equal(a.store.get(id).name, (side === 'remote' ? '公司' : '家里') + side)
      assert.equal(b.store.get(id).name, a.store.get(id).name)
    }
    assert.equal(readdirSync(join(b.store.root, '.recovery')).length, 2)
    const copies = b.status().recovery
    assert.equal(copies.length, 2)
    await b.action({ action: 'recover', file: copies[1].file })
    await a.run()
    assert.equal(a.store.get(id).name, '公司local')
  } finally {
    for (const x of [a, b]) {
      if (x.status().username) await x.action({ action: 'logout' })
      x.stop()
    }
    server.close()
  }
})
