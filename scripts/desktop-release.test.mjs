import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import {
  candidate,
  notesFor,
  describe,
  signedFeed,
  verifyAsset,
  approvalId,
  digest,
} from './desktop-release.mjs'
import { verifyRelease, validatePackage } from '../apps/workbench/desktop/manifest.ts'
const sha = 'a'.repeat(40)
const run = {
  id: 10,
  run_attempt: 1,
  path: '.github/workflows/desktop.yml',
  head_sha: sha,
  head_branch: 'master',
  event: 'workflow_dispatch',
  status: 'completed',
  conclusion: 'success',
}
const bytes = Buffer.from('MZ fixture')
const pkg = JSON.parse(readFileSync('apps/workbench/package.json'))
const notes = notesFor(readFileSync('CHANGELOG.md', 'utf8'), pkg.version)
test('版本、锁文件、更新说明一致，非法或重复条目不能进入清单', () => {
  assert.equal(pkg.version, JSON.parse(readFileSync('package-lock.json')).packages['apps/workbench'].version)
  assert(notes.length > 0)
  for (const bad of ['## 未发布\n- 无', '## 1.0.0\n## 1.0.0\n- 重复', '## 1.0.0\n'])
    assert.throws(() => notesFor(bad, '1.0.0'))
})
test('禁止把 PR、错误分支、错误提交和失败记录当作候选', () => {
  candidate(run, '10', sha)
  for (const bad of [
    { id: 11 },
    { run_attempt: undefined },
    { head_branch: 'other' },
    { head_sha: 'b'.repeat(40) },
    { event: 'pull_request' },
    { status: 'in_progress' },
    { conclusion: 'cancelled' },
    { path: 'other' },
  ])
    assert.throws(() => candidate({ ...run, ...bad }, '10', sha))
})
test('签名、更新元数据和下载摘要共用候选原件', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  for (const platform of ['windows-x64', 'mac-x64', 'mac-arm64']) {
    const item = describe(platform, pkg.version, notes, bytes)
    const { metadata, envelope, channel } = signedFeed(item, privateKey, publicKey)
    assert.equal(channel, platform === 'windows-x64' ? 'latest.yml' : 'latest-mac.yml')
    const trusted = verifyRelease(envelope, publicKey)
    const info = JSON.parse(metadata)
    validatePackage(trusted, info)
    const name = info.files[0].url
    const log = 'desktop (' + platform + ')\tSHA256 ' + name + ' ' + digest(bytes)
    const file = verifyAsset(name, bytes, log, platform)
    assert.equal(file.sha256, trusted.sha256)
    assert.throws(() => verifyAsset(name, Buffer.from('changed'), log, platform))
    assert.throws(() => verifyAsset(name, bytes, log, 'another'))
    assert.throws(() => verifyAsset(name, bytes, log + '\n' + log.replace(digest(bytes), digest('other')), platform))
    assert.notEqual(approvalId({ run, file }), approvalId({ run: { ...run, id: 9 }, file }))
    assert.throws(() => signedFeed(item, privateKey, generateKeyPairSync('ed25519').publicKey))
  }
})

test('桌面验包覆盖 Windows 和公开仓库的 Apple Silicon，PR 与手动候选隔离，只有候选可写草稿', async () => {
  const { parse } = await import('yaml')
  const workflow = name => parse(readFileSync(new URL('../.github/workflows/' + name + '.yml', import.meta.url), 'utf8'))
  const desktop = workflow('desktop')
  const { verify, desktop: pr, candidate } = desktop.jobs
  const { mac, 'mac-candidate': macCandidate } = desktop.jobs
  assert.deepEqual(Object.keys(desktop.jobs).sort(), ['candidate', 'desktop', 'mac', 'mac-candidate', 'verify'])
  assert.equal(pr['runs-on'], 'windows-latest')
  assert.equal(candidate['runs-on'], pr['runs-on'])
  assert.equal(mac['runs-on'], 'macos-latest')
  assert.equal(macCandidate['runs-on'], mac['runs-on'])
  assert.equal(mac.permissions, undefined)
  assert.equal(macCandidate.permissions, undefined)
  assert.equal(mac.if, "github.event_name == 'pull_request' && !github.event.repository.private")
  assert.equal(macCandidate.if, verify.if + ' && !github.event.repository.private')
  assert.deepEqual(macCandidate.steps, mac.steps)
  for (const job of [candidate, macCandidate]) {
    assert.equal(job.environment, 'official')
    assert.equal(job.needs, 'verify')
    assert.equal(job.steps.filter(s => s.env?.WORKBENCH_OFFICIAL === '1').length, 1)
  }
  for (const job of [pr, mac]) {
    assert.equal(job.environment, undefined)
    for (const step of job.steps)
      if (/vars\.|secrets\.|github\.token|WORKBENCH_OFFICIAL/.test(JSON.stringify(step)))
        assert.equal(step.if, verify.if)
  }
  assert.ok(pr.steps.some(step => step.run?.includes('--win --x64 --publish never')))
  assert.ok(mac.steps.some(step => step.run?.includes('--mac --arm64 --publish never')))
  assert.ok(mac.steps.some(step => step.run?.includes('lipo -archs') && step.run.includes('npm run test:desktop')))
  assert.ok(!mac.steps.some(step => step.run?.includes('gh release')))
  assert.equal(pr.if, "github.event_name == 'pull_request'")
  assert.equal(desktop.permissions.contents, 'read')
  assert.equal(pr.permissions, undefined)
  assert.equal(candidate.permissions.contents, 'write')
  assert.equal(candidate.needs, 'verify')
  assert.equal(verify.if, candidate.if)
  assert.equal(candidate.if, "github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/master' && github.repository == 'goheye/short-drama-studio'")
  assert.deepEqual(candidate.steps, pr.steps)
  assert.equal(pr.steps.find(s => s.run?.includes('gh release create')).if, candidate.if)
  const ci = workflow('ci')
  assert.deepEqual(Object.keys(desktop.on).sort(), ['pull_request', 'workflow_dispatch'])
  assert.notEqual(ci.concurrency.group, desktop.concurrency.group)
  for (const flow of [ci, desktop]) {
    assert.doesNotMatch(JSON.stringify(flow), /publish-desktop\.mjs|RELEASE_KEY|RELEASE_INSTANCE/)
    assert.match(flow.concurrency.group, /github.event.pull_request.number \|\| github.run_id/)
    assert.equal(flow.concurrency['cancel-in-progress'], "${{ github.event_name == 'pull_request' }}")
  }
})

test('部署目标须显式配置，错误实例不能回退到生产', async (t) => {
  const { deployment } = await import('./deployment.mjs')
  const old = { ...process.env }
  t.after(() => {
    for (const key of ['RELEASE_INSTANCE', 'RELEASE_REGION']) {
      if (old[key] === undefined) delete process.env[key]
      else process.env[key] = old[key]
    }
  })
  process.env.RELEASE_INSTANCE = 'invalid'
  assert.throws(deployment, /SWAS/)
  process.env.RELEASE_INSTANCE = 'b'.repeat(32)
  process.env.RELEASE_REGION = 'cn-shanghai'
  assert.deepEqual(deployment(), { instance: 'b'.repeat(32), region: 'cn-shanghai' })
})
