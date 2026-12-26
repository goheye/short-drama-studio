import { agentEnv } from '../config.ts'
import { taskAccess } from './access.ts'
import childProcess from 'node:child_process'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { z } from 'zod'
import { dsh, fileSession } from './agent.ts'
import { type Connect, type Session } from '../../modules/execution/agentPort.ts'
import {
  engines,
  type Engine,
  type Catalog,
  type Choice,
  type Settings,
} from '../../../shared/contracts/settings.ts'

// Consume only protocol events. Never forward stderr, prompts or CLI configuration.
async function events<T>(
  engine: 'codex' | 'claude',
  cwd: string,
  args: string[],
  input: string,
  signal: AbortSignal,
  read: (event: Record<string, unknown>) => T | undefined,
  probe = false,
) {
  signal.throwIfAborted()
  const child = childProcess.spawn(engine, args, {
    cwd,
    env: agentEnv(engine),
    stdio: 'pipe',
    detached: process.platform !== 'win32',
    windowsHide: true,
  })
  child.stderr.resume()
  child.stdin.on('error', () => {})
  const stop = () => {
    if (child.exitCode === null && !child.signalCode && child.pid)
      try {
        if (process.platform === 'win32') child.kill('SIGKILL')
        else process.kill(-child.pid, 'SIGKILL')
      } catch {
        /* already exited */
      }
  }
  signal.addEventListener('abort', stop, { once: true })
  const timer = setTimeout(stop, probe ? 20000 : 900000)
  try {
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve)
      child.once('error', () => reject(Error('未找到 ' + engines[engine])))
    })
    const lines = createInterface({ input: child.stdout })
    if (probe) child.stdin.write(input)
    else child.stdin.end(input)
    let completed: T | undefined
    for await (const line of lines) {
      let event
      try {
        event = JSON.parse(line)
      } catch {
        continue
      }
      if (!event || typeof event !== 'object') continue
      const result = read(event)
      if (result !== undefined) {
        if (probe) return result
        // Give CLI hosts time to flush conversation history before the next resume.
        completed = result
      }
    }
    signal.throwIfAborted()
    if (completed !== undefined) return completed
    throw Error(engines[engine] + ' 未返回有效结果，请检查登录状态、权限或连接超时')
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
    stop()
  }
}
const codexModels = z.object({
  data: z.array(
    z.object({
      model: z.string(),
      displayName: z.string(),
      isDefault: z.boolean(),
      supportedReasoningEfforts: z.array(z.object({ reasoningEffort: z.string() })),
    }),
  ),
})
const claudeModels = z.object({
  response: z.object({
    response: z.object({
      models: z
        .array(
          z.object({
            value: z.string(),
            displayName: z.string(),
            resolvedModel: z.string().optional(),
            supportedEffortLevels: z.array(z.string()).optional(),
          }),
        )
        .optional(),
    }),
  }),
})
export async function discover(engine: Engine, model = '', workspace?: string): Promise<Catalog> {
  const result = await probe(engine, model, workspace)
  validate({ model, effort: '' }, result)
  return result
}
async function probe(engine: Engine, model: string, workspace?: string): Promise<Catalog> {
  const root = mkdtempSync(join(tmpdir(), 'workbench-agent-')),
    cwd = workspace ?? join(root, 'workspace')
  if (!workspace) mkdirSync(cwd)
  const signal = AbortSignal.timeout(25000)
  try {
    if (engine === 'dsh') {
      const runtime = await dsh({ model, effort: '' })(cwd, signal)
      try {
        const session = await runtime.session()
        await session.close()
        return runtime.catalog ?? { models: [] }
      } finally {
        runtime.close()
      }
    }
    if (engine === 'codex')
      return await events(
        engine,
        cwd,
        ['app-server'],
        [
          { method: 'initialize', id: 1, params: { clientInfo: { name: 'workbench', version: '1' } } },
          { method: 'initialized' },
          { method: 'model/list', id: 2, params: {} },
        ]
          .map((m) => JSON.stringify(m) + '\n')
          .join(''),
        signal,
        (e) => {
          if (e.id === 1 && e.error) throw Error('Codex 初始化失败')
          if (e.id !== 2) return
          const parsed = codexModels.safeParse(e.result)
          if (!parsed.success) return { models: [] }
          const list = parsed.data.data
          return {
            current: list.find((m) => m.isDefault)?.model,
            models: list.map((m) => ({
              id: m.model,
              name: m.displayName,
              efforts: m.supportedReasoningEfforts.map((v) => v.reasoningEffort),
            })),
          }
        },
        true,
      )
    return await events(
      engine,
      cwd,
      [
        '-p',
        '--input-format',
        'stream-json',
        '--output-format',
        'stream-json',
        '--verbose',
        '--strict-mcp-config',
      ],
      JSON.stringify({ type: 'control_request', request_id: 'catalog', request: { subtype: 'initialize' } }) +
        '\n',
      signal,
      (e) => {
        if (e.type !== 'control_response') return
        const list = claudeModels.parse(e).response.response.models ?? []
        return {
          current: list.find((m) => m.value === 'default')?.value,
          models: list.map((m) => ({
            id: m.value,
            resolvedModel: m.resolvedModel,
            name: m.displayName + (m.resolvedModel ? ' · ' + m.resolvedModel : ''),
            efforts: m.supportedEffortLevels ?? [],
          })),
        }
      },
      true,
    )
  } finally {
    // Windows keeps the working directory locked until the Agent exits.
    await rm(root, { recursive: true, force: true, maxRetries: 9, retryDelay: 100 })
  }
}
export function validate(choice: Choice, catalog: Catalog) {
  const selected = catalog.models.find((m) => m.id === (choice.model || catalog.current))
  if (
    !catalog.models.length ||
    (choice.model && !selected) ||
    (choice.effort && !selected?.efforts.includes(choice.effort))
  )
    throw Error('请重新检测模型与推理强度')
}
export async function verifySettings(s: Settings) {
  const catalog = await discover(s.engine, s.model)
  validate(s, catalog)
  for (const { model } of Object.values(s.stages)) validate({ model, effort: '' }, catalog)
}
function failed(event: unknown) {
  const message = JSON.stringify(event)
  if (/\b429\b|rate_limit_error|rate limit exceeded/i.test(message)) throw Error('429 请求受限')
  if (/\b503\b|overloaded_error/.test(message)) throw Error('503 服务繁忙')
  throw Error('内核执行失败，请检查登录、额度与工作区权限')
}
export function adapter(engine: Engine, choice: Choice): Connect {
  if (engine === 'dsh') return dsh(choice)
  return async (cwd, signal, activity) => {
    const catalog = await discover(engine, choice.model, cwd)
    validate(choice, catalog)
    const model = choice.model ? ['--model', choice.model] : []
    return {
      catalog: { ...catalog, current: choice.model || catalog.current },
      close() {},
      async session() {
        let thread = ''
        const selected = catalog.models.find((m) => m.id === choice.model)
        const session: Session = fileSession(
          cwd,
          signal,
          async (text) => {
            session.reported = undefined
            function confirm(value: unknown) {
              if (typeof value !== 'string' || !value) return
              if (selected && value !== selected.id && value !== selected.resolvedModel)
                throw Error('内核报告的模型与指定模型不符，已停止，请重新检测。')
              session.reported = value
            }
            if (engine === 'claude') {
              const id = thread || randomUUID()
              await events(
                engine,
                cwd,
                [
                  '-p',
                  '--output-format',
                  'json',
                  '--strict-mcp-config',
                  '--tools',
                  taskAccess.tools,
                  '--allowedTools',
                  taskAccess.tools,
                  '--permission-mode',
                  taskAccess.permissionMode,
                  ...model,
                  ...(choice.effort ? ['--effort', choice.effort] : []),
                  thread ? '--resume' : '--session-id',
                  id,
                ],
                text,
                signal,
                (e) => {
                  if (e.type === 'system' && e.subtype === 'init') confirm(e.model)
                  if (e.type !== 'result') return
                  confirm(e.model)
                  if (e.is_error || e.subtype !== 'success') failed(e)
                  activity?.()
                  thread = id
                  return true
                },
              )
            } else {
              const args = [
                'exec',
                '--sandbox',
                taskAccess.sandbox,
                '-c',
                'approval_policy=' + JSON.stringify(taskAccess.approvalPolicy),
                '--skip-git-repo-check',
                '--json',
                ...model,
                ...(choice.effort ? ['-c', 'model_reasoning_effort=' + JSON.stringify(choice.effort)] : []),
                ...(thread ? ['resume', thread] : []),
                '-',
              ]
              let id = thread
              await events(engine, cwd, args, text, signal, (e) => {
                activity?.()
                if (e.type === 'thread.started' || e.type === 'turn.started' || e.type === 'turn.completed')
                  confirm(e.model)
                if (e.type === 'thread.started') id = z.uuid().parse(e.thread_id)
                if (e.type === 'turn.failed') failed(e)
                if (e.type === 'turn.completed' && id) {
                  thread = id
                  return true
                }
              })
            }
          },
          async () => {},
        )
        return session
      },
    }
  }
}
