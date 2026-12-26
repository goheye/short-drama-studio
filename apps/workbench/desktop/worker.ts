import { join } from 'node:path'
import { maintain } from './storage.ts'
import { application } from '../server/app/application.ts'
import type { RequestMessage, EventMessage } from '../shared/contracts/desktop.ts'
if (process.platform === 'darwin')
  process.env.PATH = [
    process.env.PATH,
    '/opt/homebrew/bin',
    '/usr/local/bin',
    process.env.HOME + '/.local/bin',
  ].join(':')
const [library, device] = process.argv.slice(2)
const local = application(device, undefined, undefined, library)
const jobs = new Map<number, AbortController>()
const send = (msg: EventMessage) => process.send?.(msg)
let previous = new Set<string>(),
  busy = ''
function status() {
  const reason = local.blocked()
  if (reason !== busy) send({ busy: (busy = reason) })
  for (const id of previous) if (!local.running.has(id)) send({ finished: id })
  previous = new Set(local.running.keys())
}
setInterval(status, 500).unref()
process.on('disconnect', () => {
  local.close()
  process.exit()
})
process.on('message', async (msg: RequestMessage) => {
  if ('exit' in msg) {
    send({ exit: await local.exit() })
    return
  }
  if ('cancel' in msg) {
    jobs.get(msg.cancel)?.abort()
    return
  }
  const { id, query } = msg
  // This address is not reachable through workbench://local/api/*.
  if (query.url === 'storage') {
    try {
      const { action, path } = JSON.parse(Buffer.from(query.data, 'base64').toString())
      const result = await local.maintenance(() => maintain(library, join(device, '..'), action, path))
      send({
        id,
        reply: {
          code: 200,
          mime: 'application/json',
          data: Buffer.from(JSON.stringify(result)).toString('base64'),
        },
      })
    } catch {
      send({
        id,
        reply: {
          code: 500,
          mime: 'application/json',
          data: Buffer.from(
            JSON.stringify({ error: '项目库操作失败。请检查文件、存储空间与权限。原库已保留。' }),
          ).toString('base64'),
        },
      })
    }
    return
  }
  const ctl = new AbortController()
  jobs.set(id, ctl)
  try {
    const reply = await local.dispatch(
      { ...query, data: Buffer.from(query.data, 'base64') },
      (chunk) => send({ id, chunk }),
      ctl.signal,
    )
    send({ id, reply: { ...reply, data: Buffer.from(reply.data).toString('base64') } })
  } finally {
    jobs.delete(id)
    status()
  }
})
send({ ready: true })
