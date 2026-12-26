// Standalone test process. All child commands and network calls are intercepted.
// Fail on any unexpected command, never use maintainer credentials.
import child from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { generateKeyPairSync, createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const base = process.cwd(),
  temp = mkdtempSync(join(tmpdir(), 'mock-release-'))
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const exe = Buffer.from('MZ fake candidate'),
  sha = '9'.repeat(40)
const hash = createHash('sha256').update(exe).digest('hex')
const name = 'ScriptAdapt-Setup.exe'
const published = new Map()
const updates = 'https://updates.example.org/updates/desktop/'
const cloud = 'https://service.example.org'
let currentBase = updates
let currentCloud = cloud,
  master = sha,
  assetId = 'asset1',
  patches = 0,
  release,
  uncertain = false
let manifest,
  tagged = false,
  badDigest = false
process.chdir(temp)
delete process.env.CI
delete process.env.GITHUB_ACTIONS
process.env.RELEASE_INSTANCE = 'a'.repeat(32)
process.env.RELEASE_REGION = 'cn-shanghai'
mkdirSync('apps/workbench/server', { recursive: true })
writeFileSync('apps/workbench/server/release.pub', publicKey.export({ type: 'spki', format: 'pem' }))
process.env.RELEASE_KEY = join(temp, 'temp-key')
writeFileSync(process.env.RELEASE_KEY, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
for (const p of ['apps/workbench/package.json', 'package-lock.json', 'CHANGELOG.md'])
  writeFileSync(p, readFileSync(join(base, p)))
const { version } = JSON.parse(readFileSync('apps/workbench/package.json'))
const prerelease = version.includes('-')
child.execFileSync = (cmd, a) => {
  if (cmd === 'git') {
    if (a[0] === 'rev-parse') return sha
    if (['status', 'ls-remote'].includes(a[0])) return ''
  }
  if (cmd === 'gh') {
    if (a[0] === 'api' && a[1].endsWith('git/ref/heads/master'))
      return JSON.stringify({ object: { sha: master } })
    if (a[0] === 'api' && a[1].endsWith('runs/13'))
      return JSON.stringify({
        id: 13,
        path: '.github/workflows/desktop.yml',
        head_branch: 'master',
        head_sha: sha,
        conclusion: 'success',
        event: 'workflow_dispatch',
        run_attempt: 1,
      })
    if (a[0] === 'release' && a[1] === 'download') {
      assert.equal(a[2], 'candidate-13-1')
      writeFileSync(join(a.at(-1), name), exe)
      return ''
    }
    if (a[0] === 'variable' && a[2] === 'WORKBENCH_UPDATES' && a[4] === 'official') return currentBase
    if (a[0] === 'variable' && a[2] === 'WORKBENCH_CLOUD' && a[4] === 'official') return currentCloud
    if (a[0] === 'run' && a[1] === 'view')
      return (
        'Windows (windows-x64) 2026Z UPDATE_SHA256 ' +
        createHash('sha256').update(updates).digest('hex') +
        '\nWindows (windows-x64) 2026Z CLOUD_SHA256 ' +
        createHash('sha256').update(cloud).digest('hex') +
        '\nWindows (windows-x64)\t记录候选原件摘要\t2026Z SHA256 ' +
        name +
        ' ' +
        hash
      )
    const asset = {
      id: assetId,
      name,
      digest: 'sha256:' + (badDigest ? 'changed' : hash),
    }
    if (a[0] === 'release' && a[1] === 'view') {
      assert.equal(a[2], 'candidate-13-1')
      return JSON.stringify({
        isDraft: true,
        databaseId: 902,
        targetCommitish: sha,
        assets: [asset],
      })
    }
    if (a[0] === 'api' && a[2] === 'PATCH') {
      assert(a[3].endsWith('/releases/902'))
      assert(a.includes('prerelease=' + prerelease))
      assert(a.includes('draft=false'))
      tagged = true
      patches++
      release = JSON.stringify({
        id: 902,
        draft: false,
        tag_name: a.find((v) => v.startsWith('tag_name=')).slice(9),
        prerelease,
        assets: [{ ...asset, node_id: asset.id }],
      })
      return release
    }
    if (a[0] === 'api' && a[1].endsWith('releases/902') && tagged) {
      if (uncertain) throw Error('模拟回读超时')
      return release
    }
    if (a[0] === 'api' && a[1].includes('git/ref/tags/') && tagged) return JSON.stringify({ object: { sha } })
  }
  if (cmd === 'workbench' && tagged) {
    if (a[0] === 'upload') {
      published.set(a[1].split('/').pop(), readFileSync(a[1]))
      return ''
    }
    const match = a.at(-1).match(/echo ([A-Za-z0-9+/=]+) \| base64/)
    if (match) manifest = Buffer.from(match[1], 'base64')
    return 'DEPLOY_OK'
  }
  throw Error(cmd + ' ' + a[0])
}
syncBuiltinESMExports()
globalThis.fetch = async (url) => {
  assert(url.startsWith(updates + 'windows-x64/'))
  const b = url.endsWith('latest.json') ? manifest : published.get(url.split('/').pop())
  return b ? new Response(b) : new Response(null, { status: 404 })
}
let report
const out = console.log
console.log = (s) => {
  if (s.startsWith('{')) report = JSON.parse(s)
}
const script = pathToFileURL(join(base, 'scripts/publish-desktop.mjs')).href
try {
  process.argv = ['node', 'release', '--plan', 'windows-x64', version, sha]
  process.env.CI = 'true'
  await assert.rejects(import(script + '?ci'), /维护机/)
  delete process.env.CI
  for (const [platform, v, commit] of [
    ['mac-arm64', version, sha],
    ['windows-x64', '9.9.9', sha],
    ['windows-x64', version, '8'.repeat(40)],
  ]) {
    process.argv = ['node', 'release', '--plan', platform, v, commit]
    await assert.rejects(import(script + '?' + process.argv.join('-')), /用法|批准范围/)
  }
  process.argv = ['node', 'release', '--plan', 'windows-x64', version, sha]
  await import(script + '?planning')
  const { plan } = report
  assert.match(plan, /^[a-f0-9]{64}$/)
  assert(!tagged && !manifest)
  process.argv = ['node', 'release', '13', 'windows-x64']
  badDigest = true
  await assert.rejects(import(script + '?badDigest'), /草稿摘要不符/)
  badDigest = false
  await import(script + '?dry')
  assert(!tagged && !manifest)
  const { fingerprint } = report
  process.argv.push('--publish', fingerprint)
  await assert.rejects(import(script + '?missingPlan'), /用法/)
  process.argv.push('wrong-plan')
  await assert.rejects(import(script + '?wrongPlan'), /发布计划/)
  process.argv[6] = plan
  assetId = 'replacement'
  await assert.rejects(import(script + '?changed'), /候选已变化/)
  assetId = 'asset1'
  master = '8'.repeat(40)
  await assert.rejects(import(script + '?changedMaster'), /master/)
  master = sha
  process.env.RELEASE_REGION = 'cn-test'
  await assert.rejects(import(script + '?changedTarget'), /计划或环境已变化/)
  process.env.RELEASE_REGION = 'cn-shanghai'
  currentCloud = 'https://other.example.org'
  await assert.rejects(import(script + '?changedCloud'), /官方环境不符/)
  currentCloud = cloud
  currentBase = 'https://changed.example.org/updates/desktop/'
  await assert.rejects(import(script + '?changedBase'), /官方环境不符/)
  assert(!tagged && !manifest && !patches && !published.size)
  currentBase = updates
  uncertain = true
  await assert.rejects(import(script + '?uncertain'), /模拟回读超时/)
  assert(tagged && patches === 1 && !published.size && !manifest)
  // Independent clean simulation, not a retry of a partial release.
  tagged = uncertain = false
  patches = 0
  await import(script + '?simulated')
  assert(tagged && patches === 1 && manifest && published.size === 2)
  assert.deepEqual(published.get(name), exe)
  out('离线模拟通过：计划和报告只读，范围、环境、原件变动或结果不明时停止，成功时复核同一原件')
} finally {
  process.chdir(base)
  rmSync(temp, { force: true, recursive: true })
}
