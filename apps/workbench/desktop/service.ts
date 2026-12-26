import { fork } from 'node:child_process'
import { join } from 'node:path'
import type { EventMessage, Query, RequestMessage } from '../shared/contracts/desktop.ts'
export function startService(
  dir: string,
  root: string,
  finished: (id: string) => void,
  failed: () => void,
  device = root,
) {
  const child = fork(join(dir, 'worker.mjs'), [root, device], {
    execPath: join(dir, process.platform === 'win32' ? 'node.exe' : 'node'),
    cwd: dir,
    // The GUI has no console to inherit. Keep only the service IPC on Windows.
    windowsHide: true,
    stdio: process.platform === 'win32' ? ['ignore', 'ignore', 'ignore', 'ipc'] : undefined,
    execArgv: [],
    serialization: 'json',
    env: { ...process.env, WORKBENCH_PACKAGED: '1' },
  })
  const send = (m: RequestMessage) => child.send(m)
  const pending = new Map<number, (m: EventMessage | undefined) => void>()
  let counter = 0,
    busy = '',
    stopped = false
  const ready = Promise.withResolvers<void>()
  let quitting: ((error: string) => void) | undefined
  child.on('message', (m: EventMessage) => {
    if ('ready' in m) ready.resolve()
    if ('busy' in m) busy = m.busy
    if ('finished' in m) finished(m.finished)
    if ('id' in m) pending.get(m.id)?.(m)
    if ('exit' in m) {
      quitting?.(m.exit)
      quitting = undefined
    }
  })
  function failure() {
    if (stopped) return
    stopped = true
    ready.reject(Error('业务进程启动失败'))
    for (const cb of pending.values()) cb(undefined)
    quitting?.('业务进程异常退出')
    failed()
  }
  child.on('error', failure).on('exit', failure)
  function request(query: Query, signal: AbortSignal) {
    return new Promise<Response>((resolve) => {
      const id = ++counter
      let stream: ReadableStreamDefaultController<Uint8Array> | undefined
      const abort = () => {
        if (pending.delete(id) && child.connected) send({ cancel: id })
        if (!stream) resolve(new Response(null, { status: 499 }))
      }
      signal.addEventListener('abort', abort, { once: true })
      pending.set(id, (m) => {
        if (m && 'chunk' in m) {
          if (!stream)
            resolve(
              new Response(
                new ReadableStream<Uint8Array>({
                  start(c) {
                    stream = c
                  },
                  cancel: abort,
                }),
                { headers: { 'Content-Type': 'application/x-ndjson' } },
              ),
            )
          stream?.enqueue(Buffer.from(m.chunk))
          return
        }
        pending.delete(id)
        signal.removeEventListener('abort', abort)
        if (stream) {
          if (m) stream.close()
          else stream.error(Error('连接中断'))
          return
        }
        if (!m || !('reply' in m)) {
          resolve(Response.json({ error: '业务进程已退出' }, { status: 503 }))
          return
        }
        const { code, mime, data, name } = m.reply
        resolve(
          new Response(Buffer.from(data, 'base64'), {
            status: code,
            headers: {
              'Content-Type': mime,
              'Cache-Control': 'no-store',
              ...(name
                ? { 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(name) }
                : {}),
            },
          }),
        )
      })
      if (stopped) pending.get(id)?.(undefined)
      else if (signal.aborted) abort()
      else send({ id, query: { ...query, data: Buffer.from(query.data).toString('base64') } })
    })
  }
  return {
    ready: ready.promise,
    request,
    get busy() {
      return busy
    },
    async exit() {
      if (stopped) return ''
      if (quitting) return '正在退出'
      const err = await new Promise<string>((resolve) => {
        quitting = resolve
        send({ exit: true })
      })
      if (!err) {
        stopped = true
        child.disconnect()
      }
      return err
    },
  }
}
