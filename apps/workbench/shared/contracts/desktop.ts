// Electron and Node can ship different V8 wire versions. Encode binary fields explicitly.
type Wire<T> = Omit<T, 'data'> & { data: string }
export type Query = { url: string; method: 'GET' | 'POST'; mime: string; data: Uint8Array }
export type Reply = { code: number; mime: string; data: Uint8Array; name?: string }
export type RequestMessage = { id: number; query: Wire<Query> } | { cancel: number } | { exit: true }
export type EventMessage =
  | { id: number; reply: Wire<Reply> }
  | { id: number; chunk: string }
  | { ready: true }
  | { busy: string }
  | { finished: string }
  | { exit: string }
