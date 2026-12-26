// Only the maintainer maps an explicit release decision to a checked master SHA.
// Neither the plan nor the candidate fingerprint grants permission.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir, homedir } from 'node:os'
import { verifyRelease, newer } from '../apps/workbench/desktop/manifest.ts'
import {
  digest,
  candidate,
  describe,
  notesFor,
  signedFeed,
  verifyAsset,
  approvalId,
} from './desktop-release.mjs'
import { publish } from './publish-workbench.mjs'
import { buildConfig } from '../apps/workbench/server/infrastructure/config.ts'
import { deployment } from './deployment.mjs'

const args = process.argv.slice(2)
const [run, platform, flag, fingerprintInput, planInput] = args
const planning = run === '--plan'
const publishing = flag === '--publish' && args.length === 5 && !planning
if (
  platform !== 'windows-x64' ||
  (planning ? args.length !== 4 : !/^[1-9]\d*$/.test(run) || (args.length !== 2 && !publishing))
)
  throw Error(
    '用法 node scripts/publish-desktop.mjs --plan PLATFORM VERSION SHA 或 RUN_ID PLATFORM [--publish 报告指纹 计划指纹]',
  )
if ((planning || publishing) && (process.env.CI || process.env.GITHUB_ACTIONS))
  throw Error('只允许在维护机核对发布计划或发布')
const repo = 'goheye/short-drama-studio'
const exec = (cmd, ...args) =>
  execFileSync(cmd, args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  }).trim()
const gh = (...args) => exec('gh', ...args)
const api = (path) => JSON.parse(gh('api', 'repos/' + repo + '/' + path))
const sha = exec('git', 'rev-parse', 'HEAD')
if (exec('git', 'status', '--porcelain')) throw Error('请从干净的候选提交执行')
const { version } = JSON.parse(readFileSync('apps/workbench/package.json'))
if (JSON.parse(readFileSync('package-lock.json')).packages['apps/workbench'].version !== version)
  throw Error('版本与锁文件不符')
const notes = notesFor(readFileSync('CHANGELOG.md', 'utf8'), version)
const tag = 'v' + version
const key = readFileSync('apps/workbench/server/release.pub')

function releasePlan() {
  if (api('git/ref/heads/master').object.sha !== sha) throw Error('当前 master 与发布提交不符')
  const variable = (name) =>
    gh('variable', 'get', name, '--env', 'official', '-R', repo, '--json', 'value', '-q', '.value')
  const { cloud, updates } = buildConfig({
    WORKBENCH_OFFICIAL: '1',
    WORKBENCH_CLOUD: variable('WORKBENCH_CLOUD'),
    WORKBENCH_UPDATES: variable('WORKBENCH_UPDATES'),
  })
  const target = deployment()
  const plan = approvalId({ repo, version, platform, sha, notes, key: digest(key), cloud, updates, target })
  return { plan, cloud, updates, target }
}

if (planning) {
  const [, , expectedVersion, expectedSha] = args
  if (expectedVersion !== version || expectedSha !== sha || !/^[a-f0-9]{40}$/.test(sha))
    throw Error('版本或提交与批准范围不符')
  console.log(JSON.stringify({ version, platform, sha, notes, plan: releasePlan().plan }, null, 2))
} else await inspectCandidate()

async function inspectCandidate() {
  const info = api('actions/runs/' + run)
  candidate(info, run, sha)
  const dir = mkdtempSync(join(tmpdir(), 'release-'))
  try {
    const source = 'candidate-' + run + '-' + info.run_attempt
    const names = ['ScriptAdapt-Setup.exe']
    const draft = JSON.parse(
      gh('release', 'view', source, '-R', repo, '--json', 'databaseId,assets,targetCommitish,isDraft'),
    )
    const asset = draft.assets[0]
    if (
      !draft.isDraft ||
      draft.targetCommitish !== sha ||
      draft.assets.length !== 1 ||
      asset.name !== names[0] ||
      !draft.databaseId ||
      !asset.id
    )
      throw Error('候选草稿、附件或目标提交不符')
    gh('release', 'download', source, '-R', repo, '-p', names[0], '-D', dir)
    const log = gh('run', 'view', run, '-R', repo, '--log')
    const files = names.map((name) => verifyAsset(name, readFileSync(join(dir, name)), log, platform))
    const item = describe(platform, version, notes, readFileSync(join(dir, names[0])))
    if (asset.digest !== 'sha256:' + item.sha256) throw Error('草稿摘要不符')
    function buildDigest(label) {
      const pattern = new RegExp(' ' + label + ' ([a-f0-9]{64})$')
      const values = log
        .split(/\r?\n/)
        .filter((line) => line.includes(platform))
        .flatMap((line) => line.match(pattern)?.[1] ?? [])
      if (values.length !== 1) throw Error('缺少唯一的候选地址摘要 ' + label)
      return values[0]
    }
    const report = {
      updateDigest: buildDigest('UPDATE_SHA256'),
      cloudDigest: buildDigest('CLOUD_SHA256'),
      version,
      platform,
      run,
      attempt: info.run_attempt,
      sha,
      draft: draft.databaseId,
      asset: asset.id,
      files,
      notes,
    }
    const fingerprint = approvalId(report)
    console.log(JSON.stringify({ ...report, fingerprint }, null, 2))
    if (!publishing) return console.log('仅核对候选，未签名、打标签或发布。')
    if (fingerprintInput !== fingerprint) throw Error('候选已变化，停止并报告')
    const { plan, cloud, updates, target } = releasePlan()
    if (digest(updates) !== report.updateDigest || digest(cloud) !== report.cloudDigest)
      throw Error('候选与当前官方环境不符，停止发布')
    if (planInput !== plan) throw Error('发布计划或环境已变化，停止并报告')
    const endpoint = updates + platform
    const current = await fetch(endpoint + '/latest.json', {
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    if (current.status !== 404) {
      if (!current.ok) throw Error('无法确认当前渠道')
      const old = verifyRelease(await current.text(), key)
      if (old.platform !== platform || !newer(version, old.version)) throw Error('发布版本必须递增')
    }
    function signCandidate() {
      try {
        const secret = readFileSync(
          process.env.RELEASE_KEY || join(homedir(), '.config/chuhai-release/signing.pem'),
        )
        return signedFeed(item, secret, key)
      } catch {
        throw Error('请检查本机签名配置和候选公钥')
      }
    }
    const ref = 'refs/tags/' + tag
    if (exec('git', 'ls-remote', '--refs', 'https://github.com/' + repo + '.git', ref))
      throw Error('标签已存在，请核实发行状态，不要覆盖')
    const { metadata, envelope, channel } = signCandidate()
    writeFileSync(join(dir, channel), metadata)
    writeFileSync(join(dir, 'latest.json'), envelope)
    const body = [
      ...notes.map((n) => '- ' + n),
      '',
      'Windows x64 · ' + sha,
      '构建 https://github.com/' + repo + '/actions/runs/' + run,
      'SHA256 ' + item.sha256,
    ].join('\n')
    const published = JSON.parse(
      gh(
        'api',
        '--method',
        'PATCH',
        'repos/' + repo + '/releases/' + draft.databaseId,
        '-f',
        'tag_name=' + tag,
        '-f',
        'target_commitish=' + sha,
        '-f',
        'name=' + tag,
        '-f',
        'body=' + body,
        '-F',
        'draft=false',
        '-F',
        'prerelease=' + version.includes('-'),
      ),
    )
    for (const release of [published, api('releases/' + draft.databaseId)]) {
      if (
        release.id !== draft.databaseId ||
        release.draft !== false ||
        release.tag_name !== tag ||
        release.prerelease !== version.includes('-') ||
        release.assets.length !== 1 ||
        release.assets[0].node_id !== asset.id ||
        release.assets[0].digest !== asset.digest ||
        release.assets[0].name !== names[0]
      )
        throw Error('发布附件或版本不符，停止分发')
    }
    if (api('git/ref/tags/' + tag).object.sha !== sha) throw Error('Tag 提交不符，停止分发')
    await publish({
      target,
      dir,
      version,
      platform,
      files: [...names, channel],
      endpoint,
      id: randomUUID(),
    })
    console.log('渠道已核实', tag, sha, item.sha256)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
