import { agentEnv } from '../config.ts'
import { claudeInput, codexInput, type Screenshot } from './image.ts'
import { discussionAccess } from './access.ts'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import type { Engine } from '../../../shared/contracts/settings.ts'
import { dsh } from './agent.ts'
import { discover, validate } from './engines.ts'

export type Emit = (text: string) => void
export type Open = (
  engine: Engine,
  model: string,
  cwd: string,
  signal: AbortSignal,
) => Promise<(prompt: string, emit: Emit, structured?: boolean, image?: Screenshot) => Promise<void>>

// The handle belongs to one discussion. Never replay transcripts through the application.
export const openChannel: Open = async (engine, model, cwd, signal) => {
  const choice = { model, effort: '' }
  if (engine === 'dsh') {
    const channel: { emit: Emit; prompt?: (text: string, image?: Screenshot) => Promise<void> } = {
      emit() {},
    }
    const runtime = await dsh(choice, channel)(cwd, signal)
    await runtime.session()
    return async (prompt, emit, _, image) => {
      channel.emit = emit
      await channel.prompt!(prompt, image)
    }
  }
  if (model) validate(choice, await discover(engine, model, cwd))
  let id = ''
  return async (prompt, emit, structured, image) => {
    signal.throwIfAborted()
    const codex = engine === 'codex'
    const child = spawn(
      engine,
      codex
        ? ['app-server']
        : [
            '-p',
            ...(image ? ['--input-format', 'stream-json'] : []),
            '--output-format',
            'stream-json',
            '--include-partial-messages',
            '--verbose',
            '--tools',
            discussionAccess.tools,
            '--allowedTools',
            discussionAccess.tools,
            '--strict-mcp-config',
            '--permission-mode',
            discussionAccess.permissionMode,
            ...(model ? ['--model', model] : []),
            ...(id ? ['--resume', id] : []),
          ],
      { cwd, windowsHide: true, env: agentEnv(engine), stdio: 'pipe' },
    )
    child.stdin.on('error', () => {})
    child.stderr.resume()
    const kill = () => {
      if (child.exitCode === null && !child.signalCode) child.kill()
    }
    signal.addEventListener('abort', kill, { once: true })
    try {
      const lines = createInterface({ input: child.stdout })
      await once(child, 'spawn')
      const send = (value: object) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n')
      if (codex)
        send({
          id: 1,
          method: 'initialize',
          params: { clientInfo: { name: 'adapt_assistant', version: '0.3.0' } },
        })
      else child.stdin.end(image ? claudeInput(prompt, image) : prompt)
      let received = false,
        final = ''
      for await (const line of lines) {
        signal.throwIfAborted()
        if (!line.startsWith('{')) continue
        const e = JSON.parse(line)
        if (!codex) {
          if (e.type === 'system' && e.subtype === 'init') id = e.session_id
          const text = e.event?.delta?.text
          if (text && !structured) {
            emit(text)
            received = true
          }
          if (e.type === 'result') {
            if (e.is_error || !id) throw Error()
            if (!received && e.result) emit(e.result)
            return
          }
          continue
        }
        if (e.method && e.id != null) {
          send({ id: e.id, error: { code: -32601, message: 'Unavailable' } })
          continue
        }
        if (e.error) throw Error()
        if (e.id === 1) {
          send({ method: 'initialized' })
          send({
            id: 2,
            method: id ? 'thread/resume' : 'thread/start',
            params: {
              cwd,
              sandbox: discussionAccess.sandbox,
              approvalPolicy: discussionAccess.approvalPolicy,
              ...(model ? { model } : {}),
              ...(id ? { threadId: id } : {}),
            },
          })
        } else if (e.id === 2) {
          id = e.result.thread.id
          send({
            id: 3,
            method: 'turn/start',
            params: { threadId: id, input: codexInput(prompt, image) },
          })
        } else if (e.method === 'item/agentMessage/delta' && !structured) emit(e.params.delta)
        else if (e.method === 'item/completed' && e.params.item.type === 'agentMessage')
          final = e.params.item.text
        else if (e.method === 'turn/completed') {
          if (e.params.turn.status !== 'completed') throw Error()
          if (structured) emit(final)
          return
        }
      }
      throw Error()
    } finally {
      signal.removeEventListener('abort', kill)
      kill()
    }
  }
}
