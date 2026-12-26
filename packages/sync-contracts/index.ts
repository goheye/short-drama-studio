export type SyncProject = {
  id: string
  name: string
  currentRevision: number
  sha256?: string
  summary?: SyncSnapshotManifest['summary']
  updatedAt: string
  device?: string
}

export type SyncSnapshotManifest = {
  projectId: string
  schemaVersion: 1
  appVersion: string
  baseRevision: number
  summary?: {
    name: string
    phase: string
    saved: number
    updated: number
    archived: boolean
    device: string
    change: string
  }
  createdAt: string
  files: { path: string; sha256: string; size: number }[]
}

export type SyncStatus =
  'local-only' | 'syncing' | 'synced' | 'local-pending' | 'offline' | 'conflict'
