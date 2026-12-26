import { unzipSync } from 'fflate'
import {
  digest,
  verifyZip,
  projectPattern,
} from '../../../packages/sync-contracts/validate.ts'
import type { SyncSnapshotManifest } from '../../../packages/sync-contracts/index.ts'

export type Project = {
  id: string
  name: string
  currentRevision: number
  updatedAt: string
  device: string | null
}
export type Upload = {
  userId: string
  id: string
  revision: number
  updatedAt: string
  sha256: string
  name: string
  summary: SyncSnapshotManifest['summary']
  data: Buffer
}
export type Projects = {
  create(
    userId: string,
    id: string,
    name: string,
    device: string | null,
  ): boolean
  get(userId: string, id: string): Project | undefined
  list(userId: string): unknown[]
  read(
    id: string,
    revision: number,
  ): Promise<{ sha256: string; data: Buffer } | undefined>
  commit(upload: Upload, retain: number): Promise<boolean>
}
export const maxSnapshot = 128 * 1024 * 1024

export function catalog(store: Projects) {
  return {
    get: store.get,
    list: store.list,
    create(userId: string, body: Record<string, unknown>) {
      const id = String(body.id),
        name = String(body.name)
      if (!projectPattern.test(id) || !name || name.length > 120)
        return { error: '项目标识或名称无效', status: 400 }
      if (
        !store.create(
          userId,
          id,
          name,
          body.device ? String(body.device) : null,
        )
      )
        return { error: '项目已存在', status: 409 }
      return { id, name, currentRevision: 0 }
    },
    async download(project: Project, snapshot: string) {
      const revision =
        snapshot === 'current' ? project.currentRevision : Number(snapshot)
      const row = await store.read(project.id, revision)
      if (!row) return { error: '快照不存在', status: 404 }
      if (digest(row.data) !== row.sha256)
        return { error: '快照校验失败', status: 500 }
      return { ...row, revision }
    },
    async upload(userId: string, project: Project, data: Buffer) {
      const { id, currentRevision: base } = project
      const {
        manifest: { summary },
      } = verifyZip(data, id, unzipSync, base)
      const name = summary?.name ?? project.name
      if (
        typeof name !== 'string' ||
        !name ||
        name.length > 120 ||
        JSON.stringify(summary ?? null).length > 4096
      )
        throw Error()
      const result = {
        id,
        revision: base + 1,
        updatedAt: new Date().toISOString(),
        sha256: digest(data),
      }
      const committed = await store.commit(
        { ...result, userId, name, summary, data },
        5,
      )
      return committed ? result : undefined
    },
  }
}
