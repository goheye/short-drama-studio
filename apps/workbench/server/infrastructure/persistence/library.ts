import { readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

export const marker = '.workbench-library'
export function checkLibrary(path: string, id: string) {
  try {
    if (
      isAbsolute(path) &&
      typeof id === 'string' &&
      /^[a-f0-9-]{36}$/.test(id) &&
      readFileSync(join(path, marker), 'utf8') === id
    )
      return
  } catch {}
  throw Error('项目库不可用，请重新连接原存储设备。')
}
export function binding(root: string) {
  const { path, id } = JSON.parse(readFileSync(join(root, 'library.path'), 'utf8'))
  checkLibrary(path, id)
  return { path: path as string, id: id as string }
}
