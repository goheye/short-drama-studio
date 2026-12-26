import { FeedbackSessions } from '../modules/feedback/session.ts'
import { buildIntake } from '../modules/feedback/submit.ts'
import { reviewCommand } from './reviewCommand.ts'
import { Discussions, input } from '../modules/assistant/index.ts'
import type { Open } from '../infrastructure/agents/channel.ts'
import type { Query, Reply } from '../../shared/contracts/desktop.ts'
import { diagnostics, record } from '../infrastructure/desktop/diagnostics.ts'
import { runtime } from '../infrastructure/desktop/runtime.ts'
import { randomUUID } from 'node:crypto'
import { Sync } from '../modules/sync/sync.ts'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ZodError } from 'zod'
import { command, projectName, operation } from '../../shared/contracts/validation.ts'
import { Conflict } from '../modules/projects/conflict.ts'
import { Projects } from '../modules/projects/store.ts'

import { settings, schema, engine, save } from '../modules/settings/settings.ts'
import { discover, verifySettings } from '../infrastructure/agents/engines.ts'
import { resetAgentDiscovery } from '../infrastructure/agents/agent-discovery.ts'
import { z } from 'zod'
import { Workflow } from './workflow.ts'
import { readWord } from '../infrastructure/documents/word.ts'
import { names } from '../infrastructure/documents/delivery.ts'
import type { Connect } from '../modules/execution/agentPort.ts'
function json(req: Query, limit = 1500000) {
  if (!req.mime.startsWith('application/json')) throw new Conflict('需要 JSON')
  if (req.data.length > limit) throw new Conflict('输入过长')
  return JSON.parse(Buffer.from(req.data).toString())
}
export function application(root: string, host?: Connect, open?: Open, library = root) {
  const feedback = new FeedbackSessions(root, open)
  const discussions = new Discussions(open)
  const store = new Projects(library, root)
  const sync = new Sync(store)
  const flow = new Workflow(store, host)
  const instance = randomUUID()
  let closing = false
  let writes = 0
  let maintaining = false
  const editors = new Map<string, number>()
  const blocked = (verifyDisk = false) => {
    for (const [id, until] of editors) if (until < Date.now()) editors.delete(id)
    if (maintaining) return '项目库维护中。'
    if (editors.size) return '请先保存或关闭编辑窗口。'
    if (writes) return '正在保存，请稍后重试。'
    if (sync.status().busy) return '正在同步，请完成后再试。'
    if (flow.running.size) return '正在执行任务，请完成后再试。'
    if (verifyDisk && store.list().some((p) => p.running)) return '正在执行任务，请完成后再试。'
    return ''
  }
  async function exit() {
    let reason
    try {
      reason = blocked(true)
    } catch {
      return '请重新连接项目库后再退出。'
    }
    if (closing || reason) return reason || '正在退出'
    closing = true
    try {
      await sync.action({ action: 'exit' })
      return ''
    } catch {
      closing = false
      return '退出同步失败，请检查同步状态。'
    }
  }
  let preview: ReturnType<typeof diagnostics> | undefined
  async function dispatch(req: Query, emit: (s: string) => void, signal: AbortSignal): Promise<Reply> {
    function send(data: unknown, code = 200): Reply {
      return { code, mime: 'application/json; charset=utf-8', data: Buffer.from(JSON.stringify(data)) }
    }
    let writing = false
    try {
      const path = req.url.split('?')[0]
      if (closing || (maintaining && req.method === 'POST')) return send({ error: '工作台正在关闭' }, 503)
      if (path === '/api/runtime' && req.method === 'GET')
        return send({ ...runtime, instance, busy: !!blocked() })
      if (path === '/api/runtime/editor' && req.method === 'POST') {
        const { id, active } = z.strictObject({ id: z.uuid(), active: z.boolean() }).parse(await json(req))
        if (active) editors.set(id, Date.now() + 90000)
        else editors.delete(id)
        return send({ ok: true })
      }
      if (req.method === 'POST') {
        writing = true
        writes++
      }
      if (req.method === 'POST' && path.startsWith('/api/feedback/')) {
        if (path === '/api/feedback/stop') {
          feedback.stop(z.strictObject({ session: z.uuid() }).parse(await json(req, 256)).session)
          return send({ ok: true })
        }
        if (path === '/api/feedback/chat') {
          const data = await json(req, 4500000)
          const session = z.uuid().parse(data?.session)
          signal.addEventListener('abort', () => {
            feedback.stop(session)
          })
          return send(await feedback.chat(data))
        }
        if (path === '/api/feedback/submit') {
          const report = buildIntake(root, await json(req, 4500000))
          return send(await sync.submitFeedback(report))
        }
        return send({ error: '操作不可用' }, 404)
      }
      if (path === '/api/diagnostics') {
        if (req.method === 'GET') {
          preview = diagnostics(root)
          return send(preview)
        }
        if (req.method === 'POST') {
          const input = z.strictObject({ report: z.string().max(40000) }).parse(await json(req))
          if (!preview || JSON.stringify(preview) !== input.report)
            throw new Conflict('请先重新预览诊断内容。')
          return send(await sync.feedback(preview))
        }
      }
      if (path === '/api/sync') {
        if (req.method === 'GET') return send(sync.status())
        if (req.method === 'POST') {
          const body = await json(req)
          if (body?.action === 'check') return send(sync.check())
          return send(await sync.action(body))
        }
      }
      if (path === '/api/settings') {
        if (req.method === 'GET') return send(settings(root))
        if (req.method === 'POST') {
          const value = schema.parse(await json(req))
          try {
            await verifySettings(value)
          } catch {
            return send({ error: '内核不可用或模型选项已变化，请重新检测后保存。' }, 409)
          }
          save(root, value)
          return send(value)
        }
      }
      if (path === '/api/catalog' && req.method === 'POST') {
        const query = z.strictObject({ engine, model: schema.shape.model }).parse(await json(req))
        try {
          resetAgentDiscovery()
          return send(await discover(query.engine, query.model))
        } catch {
          return send({ error: '未能连接内核或读取模型，请检查本机安装与配置。' }, 409)
        }
      }
      if (path === '/api/projects') {
        if (req.method === 'GET') return send(store.list())
      }
      if (path === '/api/import' && req.method === 'POST') {
        if (req.mime !== 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
          throw new Conflict('请上传 DOCX 文件')
        const name = projectName.parse(new URL(req.url!, 'http://localhost').searchParams.get('name'))
        if (req.data.length > 16000000) throw new Conflict('Word 文件超过 16 MB')
        const data = Buffer.from(req.data)
        let episodes
        try {
          episodes = readWord(data)
        } catch (e) {
          throw new Conflict(e instanceof Error ? e.message : '解析 Word 失败')
        }
        return send(store.create(name, { data, episodes }), 201)
      }
      const assist = path.match(/^\/api\/projects\/(review-[a-f0-9-]+)\/assistant(\/stop)?$/)
      if (assist && req.method === 'POST') {
        const id = assist[1]
        if (assist[2]) {
          discussions.stop(id, z.uuid().parse((await json(req)).session))
          return send({ ok: true })
        }
        const q = input.parse(await json(req, 6_000_000))
        const publish = (event: object) => emit(JSON.stringify(event) + '\n')
        signal.addEventListener('abort', () => {
          discussions.stop(id, q.session)
        })
        try {
          const result = await discussions.run(store, id, q, publish, () => sync.assertWritable(id))
          publish({ done: true, ...result })
        } catch (e) {
          publish({ error: e instanceof Conflict ? e.message : '讨论失败，请重新发起。' })
        }
        return { code: 200, mime: 'application/x-ndjson', data: Buffer.alloc(0) }
      }
      const manage = path.match(/^\/api\/projects\/(review-[a-f0-9-]+)\/manage$/)
      if (manage && req.method === 'POST') {
        const { serial, change } = z
          .strictObject({
            serial: z.int().nonnegative(),
            change: z.union([
              z.strictObject({ type: z.literal('rename'), name: projectName }),
              z.strictObject({ type: z.enum(['archive', 'restore']) }),
            ]),
          })
          .parse(await json(req))
        sync.assertWritable(manage[1])
        return send(store.manage(manage[1], serial, change))
      }
      const api = path.match(
        /^\/api\/projects\/(review-[a-f0-9-]+)\/(status|operate|raw|scripts|exports)(?:\/([a-f0-9-]+))?(?:\/([01]))?$/,
      )
      if (api) {
        const [, id, action, arg, index] = api
        if (action === 'operate' && req.method === 'POST') {
          const op = operation.parse(await json(req))
          sync.assertWritable(id)
          return send(await flow.command(id, op.serial, op))
        }
        if (req.method !== 'GET') throw new Conflict('操作不可用')
        if (action === 'status') {
          const status = store.status(id)
          const task = status.production.run
          if (task) task.activity = flow.activity.get(task.key)
          return send(status)
        }
        const v = store.get(id)
        if (!v.production) throw new Conflict('请先导入 Word')
        if (action === 'raw') return send(store.episodes(id).find((e) => e.no === Number(arg)) ?? null)
        if (action === 'scripts' && arg) return send(store.scripts(id, Number(arg)))
        if (action === 'exports' && index && v.production.exports.some((e) => e.id === arg)) {
          const name = names[Number(index)]
          const data = await readFile(join(library, id, 'exports', arg, name))
          return {
            code: 200,
            name,
            data,
            mime:
              index === '0'
                ? 'text/markdown; charset=utf-8'
                : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          }
        }
        return send({ error: '内容不存在' }, 404)
      }
      const route = path.match(/^\/api\/projects\/(review-[a-f0-9-]+)(?:\/(\d+))?$/)
      if (!route) return send({ error: '未找到页面' }, 404)
      const [, id, num] = route
      if (req.method === 'GET') return send(num ? store.history(id, Number(num)) : store.get(id))
      if (req.method !== 'POST' || num) return send({ error: '操作不可用' }, 405)
      const c = command.parse(await json(req))
      return send(reviewCommand(store, flow, sync, id, c))
    } catch (e) {
      if (e instanceof Conflict) return send({ error: e.message }, 409)
      if (e instanceof ZodError || e instanceof SyntaxError)
        return send({ error: '请核对必填项、长度与格式。' }, 400)
      record(root, { event: 'server-error' })
      console.error(e)
      return send({ error: '本地读写失败，请检查服务日志。' }, 500)
    } finally {
      if (writing) writes--
    }
  }
  record(root, { event: 'start' })
  store.recover()
  sync.start()
  return {
    async maintenance(
      fn: () => Promise<{ restart?: boolean; message?: string; error?: string; bytes?: number }>,
    ) {
      const error = blocked(true)
      if (error || closing) return { error: error || '工作台正在关闭' }
      maintaining = sync.paused = true
      try {
        const result = await fn()
        if (result.restart) {
          closing = true
          sync.stop()
        }
        return result
      } finally {
        maintaining = sync.paused = false
      }
    },
    dispatch,
    blocked,
    exit,
    running: flow.running,
    close() {
      feedback.close()
      discussions.close()
      record(root, { event: 'stop' })
      sync.stop()
      for (const id of flow.running.keys()) flow.abort(id)
    },
  }
}
