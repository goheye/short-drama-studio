import type { Catalog } from '../../../shared/contracts/settings.ts'
export type Task = {
  kind: string
  prompt: string
  data: unknown
  scope: number[]
  text?: boolean
  shared?: unknown
}
export interface Session {
  reported?: string
  ask(task: Task, problem?: string): Promise<unknown>
  close(): Promise<void>
}
export interface Runtime {
  catalog?: Catalog
  session(): Promise<Session>
  close(): void
}
export type Connect = (workspace: string, signal: AbortSignal, activity?: () => void) => Promise<Runtime>
export type Repair = { task: Task; merge: (value: unknown) => unknown }
export class Invalid extends Error {
  repair?: Repair
}
