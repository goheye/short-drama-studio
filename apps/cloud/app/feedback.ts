// Run separately from sync. No access to snapshot files, user passwords or database.
import { createServer } from 'node:http'
import { reports, readReport } from '../infrastructure/reports.ts'
import { isIntake } from '../../../packages/feedback-contracts/index.ts'
import { intakeStore } from '../infrastructure/intake.ts'
import { configuredPublisher } from '../infrastructure/github.ts'
import { deliverNext, type Publisher } from '../modules/intake.ts'
import { isIP } from 'node:net'
import { valid } from '../modules/feedback.ts'
export function feedbackServer(
  dir: string,
  auth = 'http://127.0.0.1:4182',
  github?: Publisher,
) {
  const store = reports(dir)
  const inbox = intakeStore(dir)
  let busy = false,
    closed = false
  const tick = async () => {
    if (!github || busy || closed) return
    busy = true
    try {
      await deliverNext(inbox, github)
    } catch {
      console.warn('反馈投递队列暂不可用')
    } finally {
      busy = false
      if (closed) inbox.close()
    }
  }
  inbox.clean()
  const cleanup = setInterval(inbox.clean, 3600_000).unref()
  const timer = setInterval(tick, 15000).unref()
  void tick()
  return createServer(async (req, res) => {
    const reply = (code: number, value: unknown = {}) => {
      res.writeHead(code, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      })
      res.end(JSON.stringify(value))
    }
    const intake = req.url === '/api/feedback/intake'
    if ((!intake && req.url !== '/api/feedback') || req.method !== 'POST')
      return reply(404)
    const authorization = req.headers.authorization
    if (
      (!intake || authorization !== undefined) &&
      !authorization?.startsWith('Bearer ')
    )
      return reply(401)
    try {
      let account: string | undefined
      if (authorization) {
        const user = await fetch(auth + '/api/account', {
          headers: { authorization },
          redirect: 'error',
          signal: AbortSignal.timeout(4000),
        })
        if (!user.ok) return reply(user.status === 401 ? 401 : 503)
        const { id } = await user.json()
        if (typeof id !== 'string' || !id) return reply(503)
        account = id
      }
      let size = 0
      const parts: Buffer[] = []
      for await (const part of req) {
        size += part.length
        if (size > (intake ? 4500000 : 40000)) return reply(413)
        parts.push(part)
      }
      const report = JSON.parse(Buffer.concat(parts).toString())
      if (intake) {
        if (
          !isIntake(report) ||
          (report.diagnostics !== undefined &&
            (!valid(report.diagnostics) ||
              Buffer.byteLength(JSON.stringify(report.diagnostics)) > 40000))
        )
          return reply(400)
        // Only the loopback reverse proxy can assert an origin, never use caller-controlled X-Forwarded-For.
        const remote = req.socket.remoteAddress || ''
        const source = req.headers['x-feedback-source']
        const ip =
          remote === '127.0.0.1' && typeof source === 'string' && isIP(source)
            ? source
            : remote
        const status = inbox.accept(report, ip, account)
        if (status === 200 || status === 201) {
          reply(status, { id: report.id })
          void tick()
          return
        }
        return reply(status)
      }
      if (!account || !valid(report)) return reply(400)
      const id = store.add(account, report)
      if (!id) return reply(429)
      reply(201, { id })
    } catch (e) {
      reply(e instanceof SyntaxError ? 400 : 503)
    }
  }).on('close', () => {
    clearInterval(timer)
    clearInterval(cleanup)
    closed = true
    if (!busy) inbox.close()
    store.close()
  })
}
if (import.meta.main) {
  const dir = process.env.STATE_DIRECTORY || '/var/lib/chuhai-feedback'
  const [, , command, id] = process.argv
  if (command) {
    const store = intakeStore(dir)
    try {
      if (command === 'show')
        console.log(
          JSON.stringify(store.read(id) ?? readReport(dir, id), null, 2),
        )
      else if (command === 'pending')
        console.log(JSON.stringify(store.pending()))
      else if (command === 'retry-confirmed-missing') store.requeue(id)
      else throw Error('命令无效')
    } finally {
      store.close()
    }
  } else {
    const github = configuredPublisher()
    if (!github) console.warn('尚未配置 GitHub App，反馈暂存在本机投递队列')
    feedbackServer(dir, undefined, github).listen(4183, '127.0.0.1')
  }
}
