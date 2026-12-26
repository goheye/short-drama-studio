import { createHash, sign } from 'node:crypto'
import { desktopVersion, release } from '../apps/workbench/shared/contracts/updates.ts'
import { verifyRelease, validatePackage } from '../apps/workbench/desktop/manifest.ts'

export const digest = (data) => createHash('sha256').update(data).digest('hex')
export function notesFor(changelog, version) {
  desktopVersion.parse(version)
  const sections = changelog.split(/^## /m).filter((s) => s.split(/\s/)[0] === version)
  if (sections.length !== 1) throw Error('需要唯一的版本说明')
  const notes = sections[0]
    .split(/\r?\n/)
    .filter((l) => l.startsWith('- '))
    .map((l) => l.slice(2).trim())
  return release.shape.notes.parse(notes)
}

export function candidate(info, run, sha) {
  if (
    !/^\d+$/.test(run) ||
    info.id !== Number(run) ||
    !Number.isSafeInteger(info.run_attempt) ||
    info.run_attempt < 1 ||
    info.path !== '.github/workflows/desktop.yml' ||
    info.event !== 'workflow_dispatch' ||
    info.status !== 'completed' ||
    info.conclusion !== 'success' ||
    info.head_branch !== 'master' ||
    info.head_sha !== sha ||
    !/^[a-f0-9]{40}$/.test(sha)
  )
    throw Error('仅接受当前提交对应的主分支手动构建成功记录')
}

export function describe(platform, version, notes, data) {
  return release.parse({
    platform,
    version,
    notes,
    size: data.length,
    sha256: digest(data),
    sha512: createHash('sha512').update(data).digest('base64'),
    publishedAt: new Date().toISOString(),
  })
}

export function signedFeed(item, secret, key) {
  const payload = Buffer.from(JSON.stringify(item))
  const envelope = JSON.stringify({
    payload: payload.toString('base64'),
    signature: sign(null, payload, secret).toString('base64'),
  })
  const { version, platform, size, sha512, publishedAt } = verifyRelease(envelope, key)
  const name = platform === 'windows-x64' ? 'ScriptAdapt-Setup.exe' : 'desktop.zip'
  const metadata = {
    version,
    files: [{ url: name, sha512, size }],
    path: name,
    sha512,
    releaseDate: publishedAt,
  }
  validatePackage(item, metadata)
  return {
    envelope,
    metadata: JSON.stringify(metadata),
    channel: platform === 'windows-x64' ? 'latest.yml' : 'latest-mac.yml',
  }
}

export function approvalId(report) {
  return digest(JSON.stringify(report))
}
export function verifyAsset(name, bytes, log, platform) {
  const sha256 = digest(bytes)
  const label = 'SHA256 ' + name + ' '
  const lines = log.split(/\r?\n/).filter((line) => line.includes(platform) && line.includes(label))
  if (lines.length !== 1 || !lines[0].endsWith(label + sha256))
    throw Error('未找到唯一匹配的构建机摘要 ' + name)
  return { name, size: bytes.length, sha256 }
}
