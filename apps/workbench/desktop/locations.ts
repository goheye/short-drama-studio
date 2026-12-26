import { binding, marker } from '../server/infrastructure/persistence/library.ts'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
  realpathSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { isAbsolute, join, relative, sep } from 'node:path'

export function outside(parent: string, dir: string) {
  const rel = relative(realpathSync(parent), realpathSync(dir))
  if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
    throw Error('请选择当前项目库和安装目录之外的位置。')
}
export function preference(root: string, key: 'library' | 'exports', path: string) {
  const file = join(root, key + '.path'),
    tmp = file + '.' + randomUUID()
  writeFileSync(tmp, path, { flag: 'wx', flush: true })
  renameSync(tmp, file)
}
export function bindLibrary(root: string, path: string) {
  const id = randomUUID()
  writeFileSync(join(path, marker), id, { flag: 'wx', flush: true })
  preference(root, 'library', JSON.stringify({ path, id }))
  return path
}
export class InitialLocationError extends Error {}
export function activeLibrary(root: string, install?: string, retry?: string) {
  const base = join(root, 'library')
  if (existsSync(join(root, 'library.path'))) return binding(root).path
  if (!install) return base
  const seed = join(install, 'initial-library.txt')
  if (!existsSync(seed) || (existsSync(base) && readdirSync(base).some((x) => x.startsWith('review-'))))
    return base
  try {
    const path = retry ? join(retry, '工作台项目库') : readFileSync(seed, 'utf16le').replace(/^\uFEFF/, '')
    if (!isAbsolute(path)) throw Error('项目库位置无效')
    outside(install, join(path, '..'))
    outside(root, join(path, '..'))
    mkdirSync(path)
    return bindLibrary(root, path)
  } catch {
    throw new InitialLocationError(
      '无法创建项目库。请选择有写入权限且没有同名项目库的其他父目录。已有内容会保留。',
    )
  }
}
