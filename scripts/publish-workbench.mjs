// SWAS transport only. All hashes come from the accepted bytes, never from the upload source.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { digest } from './desktop-release.mjs'
import { verifyRelease } from '../apps/workbench/desktop/manifest.ts'

function matches(bytes, file) {
  return bytes.length === file.size && digest(bytes) === file.sha256
}

export function checkLocal(dir, file) {
  const path = join(dir, file.name)
  if (!matches(readFileSync(path), file)) throw Error('本地文件与验收摘要不符 ' + file.name)
  return path
}

export async function readChannel(endpoint, first = false) {
  const response = await fetch(endpoint + '/latest.json', {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (first && response.status === 404) return null
  if (first || response.status !== 200) throw Error('渠道状态与首发或升级条件不符')
  return Buffer.from(await response.arrayBuffer())
}

const checksum = (sha, path) => `echo "${sha}  ${path}" | sha256sum -c -`

export async function publish({
  dir,
  version,
  platform,
  files,
  endpoint,
  id,
  target,
  previous,
  envelope,
  key,
}) {
  const { region, instance } = target
  const args = ['--region', region, '-i', instance]
  function workbench(command) {
    try {
      return execFileSync('workbench', command, { encoding: 'utf8', stdio: 'pipe' })
    } catch {
      throw Error('部署命令失败，请在维护机核实')
    }
  }
  function remote(command) {
    const result = workbench(['exec', ...args, '-c', 'set -eu; ' + command + '; echo DEPLOY_OK'])
    if (!result.trim().endsWith('DEPLOY_OK')) throw Error('部署结果未确认')
  }
  const root = '/srv/chuhai-updates/desktop/' + platform
  const stage = '/tmp/chuhai-release-' + id
  const path = root + '/' + version
  const latest = root + '/latest.json'
  const swap = root + '/.' + id
  const signed = verifyRelease(envelope, key)
  if (signed.version !== version || signed.platform !== platform || signed.sha256 !== files[0].sha256)
    throw Error('签名清单与验收原件不符')
  remote(`mkdir -m700 ${stage}; sudo mkdir -p ${root}; sudo mkdir ${path}`)
  for (const file of files) {
    const tmp = stage + '/' + file.name
    const dest = path + '/' + file.name
    workbench(['upload', checkLocal(dir, file), tmp, ...args])
    remote(
      `${checksum(file.sha256, tmp)}; sudo install -m644 ${tmp} ${dest}; ${checksum(file.sha256, dest)}; rm ${tmp}`,
    )
    const r = await fetch(endpoint + '/' + version + '/' + file.name, {
      redirect: 'error',
      signal: AbortSignal.timeout(300000),
    })
    if (r.status !== 200 || !matches(Buffer.from(await r.arrayBuffer()), file))
      throw Error('公网文件校验失败，未切换清单')
  }

  const current = await readChannel(endpoint, previous === null)
  if (current && digest(current) !== previous) throw Error('公网先前清单已变化，未切换清单')

  // Compare the exact signed predecessor and installed files under the same platform lock as rename.
  const guard =
    previous === null
      ? `other=$(find ${root} -mindepth 1 -maxdepth 1 ! -name ${version} -print -quit); test -z "$other"`
      : checksum(previous, latest)
  const locked = [
    ...files.map((file) => checksum(file.sha256, path + '/' + file.name)),
    `test ! -L ${latest}`,
    guard,
    `echo ${Buffer.from(envelope).toString('base64')} | base64 -d > ${swap}`,
    `chmod 644 ${swap}`,
    checksum(digest(envelope), swap),
    `mv -T ${swap} ${latest}`,
  ].join('; ')
  try {
    remote(`rmdir ${stage}; sudo flock -n ${root} sh -ec '${locked}'`)
  } catch {
    throw Error('锁、原件或先前清单校验失败，或切换结果未确认')
  }
  try {
    const bytes = await readChannel(endpoint)
    if (!bytes.equals(Buffer.from(envelope))) throw Error('清单内容不符')
    verifyRelease(bytes.toString(), key)
  } catch {
    throw Error('已切换，发布后清单复核失败')
  }
}
