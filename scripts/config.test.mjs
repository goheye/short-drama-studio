import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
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

test(
  '反馈预检在无依赖的维护机区分有件、空队列、配置错误和执行失败',
  { skip: process.platform === 'win32' },
  (t) => {
    const root = mkdtempSync(join(tmpdir(), 'standalone-triage-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    for (const file of [
      'scripts/feedback-triage.mjs',
      'scripts/feedback-inbox.mjs',
      'scripts/deployment.mjs',
      'packages/feedback-contracts/index.ts',
      'packages/feedback-contracts/version.ts',
    ]) {
      const target = join(root, file)
      mkdirSync(dirname(target), { recursive: true })
      copyFileSync(file, target)
    }
    writeFileSync(
      join(root, 'workbench'),
      `#!/bin/sh
case "$QUEUE" in
  ready|misconfigured) echo '{"exit_code":0,"stdout":"true"}' ;;
  empty) echo '{"exit_code":0,"stdout":"false"}' ;;
  error) echo 'private-value' >&2; exit 1 ;;
esac
`,
      { mode: 0o700 },
    )
    for (const [queue, expected] of [
      ['ready', 0],
      ['empty', 1],
      ['misconfigured', 2],
      ['error', 2],
    ]) {
      const result = spawnSync(process.execPath, ['scripts/feedback-triage.mjs', 'check'], {
        cwd: root,
        encoding: 'utf8',
        env: {
          HOME: root,
          PATH: root,
          QUEUE: queue,
          RELEASE_INSTANCE: queue === 'misconfigured' ? 'private-value' : 'c'.repeat(32),
        },
      })
      assert.equal(result.status, expected, queue)
      assert.equal(result.stdout, '')
      assert.equal(result.stderr.includes('private-value'), false)
    }
  },
)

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
