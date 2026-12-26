import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { application } from '../server/app/application.ts'
test('只有宿主可以退出，编辑期间阻止关闭，退出后拒绝写入', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'desktop-'))
  const app = application(root)
  t.after(() => {
    app.close()
    rmSync(root, { recursive: true, force: true })
  })
  const id = crypto.randomUUID()
  const post = (active: boolean, url = '/api/runtime/editor') =>
    app.dispatch(
      { url, method: 'POST', mime: 'application/json', data: Buffer.from(JSON.stringify({ id, active })) },
      () => {},
      new AbortController().signal,
    )
  assert.equal((await post(false, '/api/runtime/stop')).code, 404)
  assert.equal((await post(true)).code, 200)
  assert.match(await app.exit(), /保存/)
  await post(false)
  assert.equal(await app.exit(), '')
  assert.equal((await post(true)).code, 503)
})
