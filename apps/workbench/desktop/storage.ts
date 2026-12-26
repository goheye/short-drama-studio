// Runs only in the bundled Node worker, never in the renderer or the web API.
import { createHash, randomUUID } from 'node:crypto'
import {
  createReadStream,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statfsSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { unzipSync } from 'fflate'
import { projectPattern, verifyZip } from '../../../packages/sync-contracts/validate.ts'
import { projectSnapshot, restore } from '../server/infrastructure/persistence/sync-snapshot.ts'
import { Projects } from '../server/modules/projects/store.ts'
import { outside, bindLibrary, activeLibrary } from './locations.ts'
import { runtime } from '../server/infrastructure/desktop/runtime.ts'
import type { State } from '../shared/domain/model.ts'

async function hash(path: string) {
  const h = createHash('sha256')
  for await (const chunk of createReadStream(path)) h.update(chunk)
  return h.digest('hex')
}
function inventory(root: string, backup: boolean) {
  const files: string[] = [],
    dirs: string[] = []
  let bytes = 0,
    temp = 0
  function visit(rel: string) {
    if (backup && rel.split(/[\\/]/)[1] === 'workspace') return
    const path = join(root, rel),
      stat = lstatSync(path)
    if (stat.isDirectory()) {
      dirs.push(rel)
      for (const child of readdirSync(path)) visit(join(rel, child))
    } else if (stat.isFile()) {
      files.push(rel)
      bytes += stat.size
      if (rel.split(/[\\/]/)[1] === 'workspace') temp += stat.size
    } else throw Error('项目中存在链接或特殊文件，不能安全复制。')
  }
  const projects = readdirSync(root).filter((x) => projectPattern.test(x))
  for (const id of projects) visit(id)
  return { projects, dirs, files, bytes, temp }
}
export async function maintain(root: string, local: string, action: string, path: string) {
  function verifySource() {
    if (activeLibrary(local) !== root) throw Error('源项目库已更换')
  }
  verifySource()
  if (action === 'restore') {
    const match = /^(review-[a-f0-9-]+)\.([a-f0-9]{64})\.zip$/.exec(basename(path))
    if (!match || !projectPattern.test(match[1]) || lstatSync(path).size > 200 * 1024 * 1024)
      throw Error('请选择完整的工作台备份文件。')
    const tmp = mkdtempSync(join(root, '.import-')),
      id = match[1],
      copy = 'review-' + randomUUID()
    try {
      restore(tmp, id, readFileSync(path), match[2], 1, '')
      const source = join(tmp, id),
        db = new DatabaseSync(join(source, 'project.sqlite'))
      try {
        db.exec('pragma trusted_schema=off')
        const s: State = JSON.parse(String(db.prepare('select state from project').get()?.state))
        s.id = copy
        s.name = s.name.slice(0, 53) + '（恢复）'
        s.archived = false
        db.prepare('update project set state=?').run(JSON.stringify(s))
      } finally {
        db.close()
      }
      unlinkSync(join(source, 'sync.json'))
      verifySource()
      renameSync(source, join(root, copy))
      new Projects(root).get(copy)
      return { message: '已恢复为独立项目，原项目未改变。' }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }
  const { projects, files, dirs, bytes, temp } = inventory(root, action === 'backup')
  if (action === 'space') return { bytes, temp, count: projects.length }
  outside(root, path)
  outside(local, path)
  if (action === 'backup') {
    if (!projects.length) return { error: '项目库为空。' }
    const folder = mkdtempSync(join(path, '工作台备份-'))
    for (const id of projects) {
      verifySource()
      const snap = await projectSnapshot(join(root, id), id, runtime.version, 0)
      verifySource()
      verifyZip(snap.data, id, unzipSync, 0)
      const file = join(folder, id + '.' + snap.sha256 + '.zip')
      writeFileSync(file, snap.data, { flag: 'wx', flush: true })
      if ((await hash(file)) !== snap.sha256) throw Error('备份校验失败')
    }
    verifySource()
    return { message: '已备份 ' + projects.length + ' 个项目至 ' + folder }
  }
  if (action !== 'move') throw Error('未知操作')
  const free = statfsSync(path)
  if (free.bavail * free.bsize < bytes) return { error: '目标空间不足。' }
  const folder = mkdtempSync(join(path, '工作台项目库-'))
  for (const dir of dirs) mkdirSync(join(folder, dir))
  for (const name of files) {
    verifySource()
    const src = join(root, name),
      dest = join(folder, name)
    await copyFile(src, dest)
    if ((await hash(src)) !== (await hash(dest))) throw Error('迁移校验失败')
  }
  const db = new Projects(folder)
  for (const id of projects) {
    db.get(id)
    db.episodes(id)
  }
  verifySource()
  bindLibrary(local, folder)
  return { restart: true }
}
