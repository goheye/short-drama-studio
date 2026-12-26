// Only the fields displayed when choosing a project version cross the UI boundary.
type Comparison = {
  name: string
  phase: string
  saved: number
  updated: number
  archived: boolean
  device: string
  change: string
}
export type SyncState = {
  username?: string
  enabled: boolean
  options: { idle: number; minutes: number; confirm: boolean; task: boolean; exit: boolean }
  device: string
  last?: number
  busy: boolean
  initializing: boolean
  error: string
  errors: Record<string, string>
  recovery: { file: string; name: string; date: number }[]
  conflicts: Record<
    string,
    {
      local: Comparison
      remote: { currentRevision: number; summary?: Comparison }
      stamp: string
    }
  >
  pending: string[]
  changed: Record<string, string>
}
