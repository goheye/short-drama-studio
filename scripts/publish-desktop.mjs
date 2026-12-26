// Default mode only reads the candidate. Explicit approval binds the exact run and bytes.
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
import { updateBase } from '../apps/workbench/server/infrastructure/config.ts'
import { deployment } from './deployment.mjs'

const [run, platform, flag, approval, ...extra] = process.argv.slice(2)
if (
  !/^\d+$/.test(run) ||
  platform !== 'windows-x64' ||
  (flag !== undefined && (flag !== '--publish' || !approval || extra.length))
)
  throw Error('用法 node scripts/publish-desktop.mjs RUN_ID PLATFORM [--publish 报告指纹]')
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
const info = api('actions/runs/' + run)
candidate(info, run, sha)
const { version } = JSON.parse(readFileSync('apps/workbench/package.json'))
const notes = notesFor(readFileSync('CHANGELOG.md', 'utf8'), version)
const tag = 'v' + version
const key = readFileSync('apps/workbench/server/release.pub')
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
  const bases = log
    .split(/\r?\n/)
    .filter((line) => line.includes(platform))
    .flatMap((line) => line.match(/ UPDATE_SHA256 ([a-f0-9]{64})$/)?.[1] ?? [])
  if (bases.length !== 1) throw Error('缺少唯一的候选更新地址摘要')
  const report = {
    updateDigest: bases[0],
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
  if (!flag) console.log('仅核对候选，未签名、打标签或发布。')
  else {
    if (approval !== fingerprint) throw Error('候选已变化，请重新审批')
    const base = updateBase(
      gh(
        'variable',
        'get',
        'WORKBENCH_UPDATES',
        '--env',
        'official',
        '-R',
        repo,
        '--json',
        'value',
        '-q',
        '.value',
      ),
    )
    if (digest(base) !== report.updateDigest) throw Error('候选更新地址已变化，停止发布')
    const endpoint = base + platform
    deployment() // Fail before creating a tag or publishing a Release.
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
    const ref = 'refs/tags/' + tag
    if (exec('git', 'ls-remote', '--refs', 'https://github.com/' + repo + '.git', ref))
      throw Error('标签已存在，请核实发行状态，不要覆盖')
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
    if (
      published.draft ||
      published.tag_name !== tag ||
      published.prerelease !== version.includes('-') ||
      published.assets.length !== 1 ||
      published.assets[0].digest !== asset.digest ||
      published.assets[0].name !== names[0]
    )
      throw Error('发布附件或版本不符，停止分发')
    if (api('git/ref/tags/' + tag).object.sha !== sha) throw Error('Tag 提交不符，停止分发')
    await publish({
      dir,
      version,
      platform,
      files: [...names, channel],
      endpoint,
      id: randomUUID(),
    })
    console.log('渠道已核实', tag, sha, item.sha256)
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
