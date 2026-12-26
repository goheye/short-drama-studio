import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import { resolve } from 'node:path'
import { accountStore } from '../infrastructure/accounts.ts'
import { database } from '../infrastructure/database.ts'
import { projectStore } from '../infrastructure/projects.ts'
import { sessions } from '../modules/accounts.ts'
import { catalog, maxSnapshot } from '../modules/projects.ts'
function jsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return readBody(req).then((data) => JSON.parse(data.toString('utf8')))
}
async function readBody(req: IncomingMessage, limit = 1_500_000) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const data = Buffer.from(chunk as Buffer)
    size += data.length
    if (size > limit) throw new Error('请求过大')
    chunks.push(data)
  }
  return Buffer.concat(chunks)
}
function send(res: ServerResponse, value: unknown, status = 200) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(value))
}
function bearer(req: IncomingMessage) {
  const value = req.headers.authorization
  return value?.startsWith('Bearer ') ? value.slice(7) : undefined
}
export function cloudServer() {
  const root = resolve(process.env.CLOUD_DATA || './cloud-data')
  const db = database(root)
  const accounts = sessions(accountStore(db))
  const projects = catalog(projectStore(db, root))
  return createServer(async (req, res) => {
    try {
      const path = new URL(req.url || '/', 'http://cloud').pathname
      if (req.method === 'GET' && path === '/health')
        return send(res, { ok: true })
      if (req.method === 'POST' && path === '/api/auth/login') {
        if (!accounts.tryLogin()) return send(res, { error: '请稍后再试' }, 429)
        const session = accounts.login(await jsonBody(req))
        return session
          ? send(res, session)
          : send(res, { error: '账号或密码错误' }, 401)
      }
      const token = bearer(req)
      const user = token && accounts.user(token)
      if (!user || !token) return send(res, { error: '请先登录' }, 401)
      if (req.method === 'GET' && path === '/api/account')
        return send(res, { id: user.id, username: user.username })
      if (req.method === 'POST' && path === '/api/auth/logout') {
        accounts.logout(token)
        return send(res, { ok: true })
      }
      if (req.method === 'POST' && path === '/api/account/password') {
        if (!accounts.changePassword(user, token, await jsonBody(req)))
          return send(res, { error: '原密码错误或新密码不足 10 位' }, 400)
        return send(res, { ok: true })
      }
      if (req.method === 'GET' && path === '/api/projects')
        return send(res, projects.list(user.id))
      if (req.method === 'POST' && path === '/api/projects') {
        const result = projects.create(user.id, await jsonBody(req))
        return result.error
          ? send(res, { error: result.error }, result.status)
          : send(res, result, 201)
      }
      const match = path.match(
        /^\/api\/projects\/([^/]+)(?:\/snapshots(?:\/(current|\d+))?)?$/,
      )
      if (!match) return send(res, { error: '未找到页面' }, 404)
      const [, projectId, snapshot] = match
      const project = projects.get(user.id, projectId)
      if (!project) return send(res, { error: '项目不存在' }, 404)
      if (req.method === 'GET' && !snapshot) return send(res, project)
      if (req.method === 'GET' && snapshot) {
        const row = await projects.download(project, snapshot)
        if (!('data' in row)) return send(res, { error: row.error }, row.status)
        const { data, revision } = row
        res.writeHead(200, {
          'x-sha256': row.sha256,
          'content-type': 'application/zip',
          'content-length': data.length,
          etag: `revision-${revision}`,
          'cache-control': 'no-store',
        })
        return res.end(data)
      }
      if (
        req.method === 'POST' &&
        path === `/api/projects/${projectId}/snapshots`
      ) {
        const base = Number(
          /^revision-(\d+)$/.exec(String(req.headers['if-match']))?.[1],
        )
        const stale = () =>
          send(
            res,
            {
              error: 'cloud_revision_changed',
              cloudRevision: projects.get(user.id, projectId)?.currentRevision,
            },
            409,
          )
        if (base !== project.currentRevision) return stale()
        const data = await readBody(req, maxSnapshot)
        if (req.headers['content-type'] !== 'application/zip')
          return send(res, { error: '需要快照' }, 400)
        const uploaded = await projects.upload(user.id, project, data)
        return uploaded ? send(res, uploaded, 201) : stale()
      }
      return send(res, { error: '操作不可用' }, 405)
    } catch {
      send(res, { error: '同步请求失败，请检查项目快照或服务状态' }, 400)
    }
  }).on('close', () => db.close())
}

if (import.meta.main) {
  const port = Number(process.env.PORT || 4181)
  const host = process.env.HOST || '127.0.0.1'
  cloudServer().listen(port, host, () =>
    console.log(`同步服务 http://${host}:${port}`),
  )
}
