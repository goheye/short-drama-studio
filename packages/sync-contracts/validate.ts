import { createHash } from 'node:crypto'
import type { SyncSnapshotManifest } from './index.ts'
export const digest = (data: Uint8Array) =>
  createHash('sha256').update(data).digest('hex')
export const projectPattern =
  /^review-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export function verifyZip(
  data: Uint8Array,
  id: string,
  unzip: (
    bytes: Uint8Array,
    opts: { filter: (file: { name: string; originalSize: number }) => boolean },
  ) => Record<string, Uint8Array>,
  base?: number,
) {
  const names = new Set<string>()
  let total = 0
  function invalid(): never {
    throw Error('项目快照损坏或版本不兼容')
  }
  const files = unzip(data, {
    filter: ({ name, originalSize }) => {
      total += originalSize
      if (
        total > 192 * 1024 * 1024 ||
        names.size > 1024 ||
        names.has(name) ||
        !/^(manifest\.json|project\.sqlite|source\/(original\.docx|episodes\.json)|exports\/[a-f0-9-]{36}\/(海外版剧本\.md|剧集映射表\.xlsx))$/.test(
          name,
        )
      )
        invalid()
      names.add(name)
      return true
    },
  })
  for (const name of [
    'manifest.json',
    'project.sqlite',
    'source/original.docx',
    'source/episodes.json',
  ])
    if (!files[name]?.length) invalid()
  const m: SyncSnapshotManifest = JSON.parse(
    Buffer.from(files['manifest.json']).toString(),
  )
  if (
    m.schemaVersion !== 1 ||
    m.projectId !== id ||
    (base !== undefined && m.baseRevision !== base) ||
    !Array.isArray(m.files)
  )
    invalid()
  names.delete('manifest.json')
  for (const f of m.files)
    if (
      !names.delete(f.path) ||
      files[f.path].length !== f.size ||
      digest(files[f.path]) !== f.sha256
    )
      invalid()
  if (names.size) invalid()
  return { files, manifest: m }
}
