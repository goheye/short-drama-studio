// Standalone process. GitHub, Git, SWAS and HTTP are all fakes. On Linux exercise
// the actual flock/compare/rename command in a disposable, unprivileged directory.
import child from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { generateKeyPairSync } from 'node:crypto'
import fs, { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import assert from 'node:assert/strict'
import { describe, digest, signedFeed } from '../desktop-release.mjs'
import { verifyRelease, validatePackage } from '../../apps/workbench/desktop/manifest.ts'

const base = process.cwd()
const temp = mkdtempSync(join(tmpdir(), 'mock-release-'))
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const exe = Buffer.from('MZ fake candidate')
const name = 'ScriptAdapt-Setup.exe'
const metadata = 'latest.yml'
const sha = '9'.repeat(40)
const platform = 'windows-x64'
const updates = 'https://updates.example.org/updates/desktop/'
const cloud = 'https://service.example.org'
const fixture = (v) => signedFeed(describe(platform, v, ['fixture'], exe), privateKey, publicKey).envelope
const old = fixture('0.1.0')
const newer = fixture('999999.0.0')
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

let state
let calls = 0
async function run(args, change = {}) {
  // Each scenario starts with independent simulated services and records all writes.
  state = {
    master: sha,
    updates,
    cloud,
    attempt: 1,
    draft: 902,
    id: 'asset1',
    manifest: old,
    keyReads: 0,
    patches: 0,
    uploads: new Map(),
    swaps: 0,
    ...change,
  }
  process.argv = ['node', 'release', ...args]
  await import('../publish-desktop.mjs?case=' + ++calls)
  return state.report
}

const read = fs.readFileSync
fs.readFileSync = (file, ...args) => {
  if (file === process.env.RELEASE_KEY) state.keyReads++
  return read(file, ...args)
}
const out = console.log
console.log = (s) => {
  if (s.startsWith('{')) state.report = JSON.parse(s)
}

function switchManifest(command) {
  state.beforeLock?.()
  const root = '/srv/chuhai-updates/desktop/' + platform
  const prefix = 'sudo flock -n ' + root + " sh -ec '"
  assert(command.includes(prefix))
  const body = command.split(prefix)[1].split("'")[0].replaceAll(root, '.')
  const encoded = body.match(/echo ([A-Za-z0-9+/=]+) \| base64/)[1]
  const next = Buffer.from(encoded, 'base64').toString()
  assert(body.includes(digest(next) + '  ./'))
  assert(body.endsWith(' ./latest.json'))
  if (process.platform === 'linux') {
    const cwd = mkdtempSync(join(temp, 'platform-'))
    mkdirSync(join(cwd, version))
    if (state.manifest) writeFileSync(join(cwd, 'latest.json'), state.manifest)
    for (const [file, bytes] of state.uploads) writeFileSync(join(cwd, version, file), bytes)
    const lock = ['-n', '.', 'sh', '-ec', body]
    const result = child.spawnSync('flock', state.busy ? ['.', 'flock', ...lock] : lock, {
      cwd,
      env: { PATH: '/usr/bin:/bin' },
    })
    const file = join(cwd, 'latest.json')
    state.manifest = fs.existsSync(file) ? readFileSync(file, 'utf8') : null
    assert.equal(result.status, 0)
  } else {
    // Local substitute for Linux util-linux on developer machines.
    assert(!state.busy)
    if (body.includes('find ./') || body.includes('find . ')) assert.equal(state.manifest, null)
    else assert(body.includes(digest(state.manifest) + '  ./latest.json'))
    state.manifest = next
  }
  assert.equal(state.manifest, next)
  state.swaps++
}

child.execFileSync = (cmd, a) => {
  if (cmd === 'git') {
    if (a[0] === 'rev-parse') return sha
    if (['status', 'ls-remote'].includes(a[0])) return ''
  }
  if (cmd === 'gh') {
    if (a[0] === 'api' && a[1].endsWith('git/ref/heads/master'))
      return JSON.stringify({ object: { sha: state.master } })
    if (a[0] === 'api' && a[1].endsWith('runs/13'))
      return JSON.stringify({
        id: 13,
        path: '.github/workflows/desktop.yml',
        head_branch: 'master',
        head_sha: sha,
        status: 'completed',
        conclusion: 'success',
        event: 'workflow_dispatch',
        run_attempt: state.attempt,
      })
    if (a[0] === 'release' && a[1] === 'download') {
      assert.equal(a[2], 'candidate-13-1')
      state.dir = a.at(-1)
      writeFileSync(join(state.dir, name), exe)
      return ''
    }
    if (a[0] === 'variable' && a[2] === 'WORKBENCH_UPDATES' && a[4] === 'official') return state.updates
    if (a[0] === 'variable' && a[2] === 'WORKBENCH_CLOUD' && a[4] === 'official') return state.cloud
    if (a[0] === 'run' && a[1] === 'view') {
      assert.deepEqual(a.slice(-3), ['--attempt', '1', '--log'])
      return [
        'UPDATE_SHA256 ' + digest(updates),
        'CLOUD_SHA256 ' + digest(cloud),
        'SHA256 ' + name + ' ' + digest(exe),
      ]
        .map((s) => 'Windows (windows-x64) 2026Z ' + s)
        .join('\n')
    }
    const asset = {
      id: state.id,
      name,
      size: exe.length,
      state: 'uploaded',
      digest: 'sha256:' + (state.badDigest ? 'changed' : digest(exe)),
    }
    if (a[0] === 'release' && a[1] === 'view') {
      assert.equal(a[2], 'candidate-13-1')
      return JSON.stringify({
        isDraft: true,
        databaseId: state.draft,
        targetCommitish: sha,
        assets: state.extra ? [asset, asset] : [asset],
      })
    }
    if (a[0] === 'api' && a[2] === 'PATCH') {
      state.patches++
      assert(a[3].endsWith('/releases/902'))
      assert(a.includes('prerelease=' + version.includes('-')))
      assert(a.includes('draft=false'))
      state.afterPatch?.()
      state.release = JSON.stringify({
        id: 902,
        draft: false,
        tag_name: a.find((v) => v.startsWith('tag_name=')).slice(9),
        prerelease: version.includes('-'),
        assets: [{ ...asset, node_id: asset.id }],
      })
      return state.release
    }
    if (a[0] === 'api' && a[1].endsWith('releases/902') && state.release) {
      if (state.uncertain) throw Error('模拟回读超时')
      return state.release
    }
    if (a[0] === 'api' && a[1].includes('git/ref/tags/') && state.release)
      return JSON.stringify({ object: { sha } })
  }
  if (cmd === 'workbench' && state.release) {
    if (a[0] === 'upload') {
      const file = basename(a[1])
      state.uploads.set(file, state.tamperUpload === file ? Buffer.from('changed') : readFileSync(a[1]))
      if (file === metadata) state.duringUpload?.()
      return ''
    }
    const command = a.at(-1)
    if (command.includes('install -m644')) {
      const file = basename(command.match(/install -m644 (\S+)/)[1])
      assert(command.includes(digest(state.uploads.get(file)) + '  /tmp/'))
    }
    if (command.includes('mv -T')) switchManifest(command)
    return 'DEPLOY_OK'
  }
  throw Error(cmd + ' ' + a[0])
}
syncBuiltinESMExports()
globalThis.fetch = async (url) => {
  assert(url.startsWith(updates + platform + '/'))
  const file = basename(url)
  if (file === 'latest.json') {
    if (!state.patches) state.duringCheck?.()
    if (state.swaps && state.badReadback) return new Response(old)
    return state.manifest ? new Response(state.manifest) : new Response(null, { status: 404 })
  }
  return new Response(state.tamperPublic === file ? 'changed' : state.uploads.get(file))
}

const planning = ['--plan', platform, version, sha]
const dry = ['13', platform]
try {
  process.env.CI = 'true'
  await assert.rejects(run(planning), /维护机/)
  delete process.env.CI
  for (const args of [
    ['mac-arm64', version, sha],
    [platform, '9.9.9', sha],
    [platform, version, '8'.repeat(40)],
  ])
    await assert.rejects(run(['--plan', ...args]), /用法|批准范围/)
  await assert.rejects(run(planning, { manifest: null }), /渠道状态/)
  await assert.rejects(run([...planning, '--first']), /渠道状态/)
  const first = await run([...planning, '--first'], { manifest: null })
  const { plan, previous } = await run(planning)
  assert.equal(previous, digest(old))
  assert.notEqual(first.plan, plan)
  assert(!state.keyReads && !state.patches)
  await assert.rejects(run(dry, { badDigest: true }), /草稿摘要/)
  const { fingerprint } = await run(dry)
  assert(!state.keyReads && !state.patches && !state.uploads.size)
  const publish = [...dry, '--publish', fingerprint, plan]
  const initial = [...dry, '--publish', fingerprint, first.plan, '--first']
  await assert.rejects(run(publish.slice(0, -1)), /用法/)
  await assert.rejects(run([...publish.slice(0, -1), 'wrong-plan']), /发布计划/)
  await assert.rejects(run(publish, { id: 'replacement' }), /候选已变化/)
  await assert.rejects(run(publish, { manifest: null }), /渠道状态/)
  await assert.rejects(run(publish, { manifest: newer }), /版本必须递增/)
  await assert.rejects(run(publish, { manifest: old + '\n' }), /计划或环境/)
  process.env.RELEASE_REGION = 'cn-test'
  await assert.rejects(run(publish), /计划或环境/)
  process.env.RELEASE_REGION = 'cn-shanghai'
  for (const phase of [0, 1]) {
    for (const change of [
      { master: '8'.repeat(40) },
      { cloud: 'https://changed.example.org' },
      { updates: 'https://changed.example.org/updates/desktop/' },
      { attempt: 2 },
      { draft: 903 },
      { extra: true },
      { id: 'replacement' },
      { badDigest: true },
    ]) {
      await assert.rejects(
        run(publish, {
          duringCheck() {
            if (state.keyReads === phase) Object.assign(state, change)
          },
        }),
        /master|环境|尝试|草稿|附件/,
      )
      assert.equal(state.keyReads, phase)
      assert.equal(state.patches, 0)
    }
  }
  for (const file of [name, metadata]) {
    const replace = () => writeFileSync(join(state.dir, file), 'changed')
    await assert.rejects(
      run(publish, {
        duringCheck() {
          if (state.keyReads) replace()
        },
      }),
      /本地文件/,
    )
    assert.equal(state.patches, 0)
    for (const change of [{ afterPatch: replace }, { tamperUpload: file }, { tamperPublic: file }]) {
      await assert.rejects(run(publish, change), /GitHub 已公开.*禁止重发/)
      assert.equal(state.patches, 1)
      assert.equal(state.manifest, old)
      assert.equal(state.swaps, 0)
    }
  }
  await assert.rejects(run(publish, { uncertain: true }), /GitHub 已公开.*回读超时/)
  assert(state.patches === 1 && !state.uploads.size)
  await assert.rejects(
    run(publish, {
      afterPatch() {
        throw Error('模拟提交超时')
      },
    }),
    /公开结果不明.*禁止重发/,
  )
  assert(state.patches === 1 && !state.uploads.size)
  await assert.rejects(run(publish, { busy: true }), /GitHub 已公开.*锁/)
  assert.equal(state.manifest, old)
  for (const [args, manifest] of [
    [publish, old],
    [initial, null],
  ]) {
    for (const event of ['duringUpload', 'beforeLock']) {
      await assert.rejects(
        run(args, {
          manifest,
          [event]() {
            state.manifest = newer
          },
        }),
        /GitHub 已公开.*(先前清单|渠道状态)/,
      )
      assert.equal(state.manifest, newer)
      assert.equal(state.patches, 1)
    }
    await run(args, {
      manifest,
      afterPatch() {
        writeFileSync(join(state.dir, 'latest.json'), 'fake')
      },
    })
    assert(state.patches === 1 && state.swaps === 1 && state.uploads.size === 2)
    assert.deepEqual(state.uploads.get(name), exe)
    const item = verifyRelease(state.manifest, publicKey)
    assert.equal(item.sha256, digest(exe))
    validatePackage(item, JSON.parse(state.uploads.get(metadata)))
  }
  await assert.rejects(run(publish, { badReadback: true }), /已切换.*复核失败/)
  assert(state.patches === 1 && state.swaps === 1)
  out('离线演练通过，共 ' + calls + ' 个场景，含两次复验、原件、首次发布、渠道并发与部分发布')
} finally {
  process.chdir(base)
  rmSync(temp, { force: true, recursive: true })
}
