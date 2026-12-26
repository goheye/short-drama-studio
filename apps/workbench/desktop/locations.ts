import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
  realpathSync,
  statSync,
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
export function activeLibrary(root: string, install?: string) {
  const base = join(root, 'library'),
    file = join(root, 'library.path')
  if (existsSync(file)) {
    const value = readFileSync(file, 'utf8')
    if (
      !isAbsolute(value) ||
      !statSync(value, { throwIfNoEntry: false })?.isDirectory() ||
      !existsSync(join(value, '.workbench-library'))
    )
      throw Error('项目库不可用。请重新连接存储设备后再启动。\n' + value)
    return value
  }
  const seed = install && join(install, 'initial-library.txt')
  if (
    seed &&
    existsSync(seed) &&
    (!existsSync(base) || !readdirSync(base).some((x) => x.startsWith('review-')))
  ) {
    const path = readFileSync(seed, 'utf16le').replace(/^\uFEFF/, '')
    if (!isAbsolute(path)) throw Error('项目库位置无效')
    outside(install!, join(path, '..'))
    outside(root, join(path, '..'))
    mkdirSync(path)
    writeFileSync(join(path, '.workbench-library'), '1', { flag: 'wx' })
    preference(root, 'library', path)
    return path
  }
  return base
}
