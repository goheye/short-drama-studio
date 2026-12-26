import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, existsSync, mkdtempSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { zipSync, unzipSync } from 'fflate'
import { verifyZip, digest, projectPattern } from '../../../../../packages/sync-contracts/validate.ts'
import type { SyncSnapshotManifest } from '../../../../../packages/sync-contracts/index.ts'
import type { State } from '../../../shared/domain/model.ts'
import { projectRow } from '../../../shared/domain/projects.ts'
import { Projects } from '../../modules/projects/store.ts'
import { names } from '../documents/delivery.ts'

export function summary(s: State, device: string) {
  const { phase, archived } = projectRow(s)
  const book = s.plan ?? s.source
  const edits = Object.keys(book.draft.edits).length + Object.keys(book.draft.threadEdits ?? {}).length,
    notes = Object.keys(book.draft.notes).length
  return {
    name: s.name,
    phase,
    saved: s.production.saved.length,
    updated: s.updated,
    archived,
    device,
    change:
      '原剧 ' +
      (s.source.confirmed ? '已确认' : '未确认') +
      ' · 蓝本 ' +
      (s.plan?.confirmed ? '已确认' : '未确认') +
      ' · ' +
      edits +
      ' 处编辑 · ' +
      notes +
      ' 条意见' +
      (book.proposal ? ' · 有待审方案' : ''),
  }
}
function paths(s: State) {
  return [
    'source/original.docx',
    'source/episodes.json',
    ...s.production.exports.flatMap((e) => {
      if (!/^[a-f0-9-]{36}$/.test(e.id)) throw Error('交付记录无效')
      return names.map((n) => 'exports/' + e.id + '/' + n)
    }),
  ]
}
function readState(db: DatabaseSync): State {
  return JSON.parse(String(db.prepare('select state from project').get()?.state))
}
export async function projectSnapshot(
  projectRoot: string,
  projectId: string,
  appVersion: string,
  baseRevision: number,
  device = '本机',
) {
  const entries: Record<string, Uint8Array> = {}
  const tmp = mkdtempSync(join(tmpdir(), 'chuhai-copy-'))
  try {
    const db = new DatabaseSync(join(projectRoot, 'project.sqlite'), { readOnly: true })
    const copy = join(tmp, 'project.sqlite')
    try {
      db.prepare('vacuum into ?').run(copy)
    } finally {
      db.close()
    }
    const replica = new DatabaseSync(copy)
    let s: State
    try {
      s = readState(replica)
      if (s.id !== projectId || !projectPattern.test(s.id)) throw Error('项目标识不匹配')
      // Raw provider errors can contain credentials. Keep the interruption state only.
      if (s.production.run?.error) s.production.run.error = '上次任务中断，请继续执行。'
      for (const r of [s.source, s.plan]) if (r?.error) r.error = '上次修订中断，请重新提交。'
      replica.prepare('update project set state=?').run(JSON.stringify(s))
      replica.exec('vacuum')
    } finally {
      replica.close()
    }
    entries['project.sqlite'] = readFileSync(copy)
    for (const path of paths(s)) entries[path] = readFileSync(join(projectRoot, path))
    const manifest: SyncSnapshotManifest = {
      projectId,
      appVersion,
      baseRevision,
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      summary: summary(s, device),
      files: Object.entries(entries).map(([path, value]) => ({
        path,
        sha256: digest(value),
        size: value.length,
      })),
    }
    entries['manifest.json'] = Buffer.from(JSON.stringify(manifest))
    const data = Buffer.from(zipSync(entries, { level: 6 }))
    return { data, manifest, sha256: digest(data) }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

// Validate in a separate directory before replacing the active project.
export function restore(
  root: string,
  id: string,
  data: Buffer,
  sha: string,
  revision: number,
  owner: string,
  recoveredBase?: number,
) {
  if (!projectPattern.test(id) || sha !== digest(data)) throw Error('下载校验失败')
  const { files } = verifyZip(data, id, unzipSync, revision - 1)
  const tmp = mkdtempSync(join(root, '.restore-')),
    dir = join(tmp, id),
    live = join(root, id),
    old = join(tmp, 'previous')
  try {
    for (const [path, bytes] of Object.entries(files)) {
      if (path === 'manifest.json') continue
      const dest = join(dir, path)
      mkdirSync(dirname(dest), { recursive: true })
      writeFileSync(dest, bytes)
    }
    for (const path of ['exports', 'workspace/tasks', 'workspace/inputs'])
      mkdirSync(join(dir, path), { recursive: true })
    const db = new DatabaseSync(join(dir, 'project.sqlite'))
    try {
      db.exec('pragma trusted_schema=off')
      const s = readState(db)
      if (
        db.prepare('pragma quick_check').get()?.quick_check !== 'ok' ||
        s.id !== id ||
        paths(s).some((p) => !files[p])
      )
        throw Error('项目数据不完整')
      // Invalidate any previously opened editor for this ID.
      s.serial = Math.max(Date.now(), s.serial + 1)
      db.prepare('update project set state=?').run(JSON.stringify(s))
    } finally {
      db.close()
    }
    const test = new Projects(tmp)
    test.get(id)
    test.episodes(id)
    test.recover([id])
    writeFileSync(
      join(dir, 'sync.json'),
      JSON.stringify({
        owner,
        revision: recoveredBase ?? revision,
        stamp: recoveredBase === undefined ? test.stamp(id) : undefined,
      }),
    )
    if (existsSync(live)) renameSync(live, old)
    try {
      renameSync(dir, live)
    } catch (e) {
      if (existsSync(old)) renameSync(old, live)
      throw e
    }
  } finally {
    if (!existsSync(old) || existsSync(live)) rmSync(tmp, { recursive: true, force: true })
  }
}
