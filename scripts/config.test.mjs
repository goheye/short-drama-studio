import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deployment } from './deployment.mjs'

test('维护机沿用独立部署文件，CI 不读取该文件，错误不打印输入', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'release-test-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const folder = join(home, '.config/chuhai-release')
  const instance = 'c'.repeat(32)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'deploy.env'), 'RELEASE_INSTANCE=' + instance + '\nRELEASE_REGION=cn-test')
  assert.deepEqual(deployment({}, home), { instance, region: 'cn-test' })
  assert.throws(() => deployment({ CI: 'true' }, home))
  assert.throws(
    () => deployment({ RELEASE_INSTANCE: 'private-value' }, home),
    (error) => !error.message.includes('private-value'),
  )
})

test('受版本控制的文件不固化服务器 IP 或个人驱动路径', () => {
  const paths = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)
  assert(paths.includes('apps/workbench/desktop/updates.ts'))
  for (const path of paths) {
    const bytes = readFileSync(path)
    if (bytes.includes(0)) continue
    const source = bytes.toString()
    for (const [ip] of source.matchAll(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g))
      assert(/^(?:127\.|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)/.test(ip), path)
    assert(
      !/(?:[/\\](?:home|Users)[/\\][^/\\\s]+[/\\]|deepseek-harness[/\\]apps[/\\]cli|Documents[/\\]Dev[/\\])/i.test(
        source,
      ),
      path,
    )
  }
})
