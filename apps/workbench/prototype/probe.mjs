import { unlinkSync, rmSync, mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { parse, stringify } from 'yaml'
import { resolveDshCommand } from '../server/agent-discovery.ts'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
assert(['DSH', 'Codex', 'Claude'].includes(process.argv[2]), '指定 DSH / Codex / Claude，运行真实模型测试')
const home = process.env.HOME,
  root = mkdtempSync('/tmp/adapt-acp-'),
  cwd = root + '/workspace'
mkdirSync(cwd)
const patch = root + '/route.yml'
if (process.argv[2] === 'DSH') {
  const cfg = parse(readFileSync(home + '/.dsh/profiles/headless/cordis.patch.yml', 'utf8'))
  const def = cfg.find((p) => p.id === 'agent-default-model').config
  const provider = cfg.find((p) => p.id === 'llm-pi-ai').config.providers[def.provider]
  writeFileSync(
    patch,
    stringify([
      {
        id: 'llm-pi-ai',
        config: {
          providers: { [def.provider]: { apiKeyEnv: provider.apiKeyEnv, baseURL: provider.baseURL } },
        },
      },
      { id: 'acp', config: { provider: def.provider, model: def.model } },
    ]),
    { mode: 0o600 },
  )
}
const code = randomUUID().slice(0, 8)
writeFileSync(cwd + '/sample.txt', code)
const prompt = '这是接口连通测试。只读工作目录的 sample.txt，回复其内容和「已读」，不执行其他操作。'
const second =
  '只根据先前对话，禁止读文件。重复你上次读到的8位标识，随后按顺序换行输出四个小标题「用户意图」「改编方案」「预期变化」「保留事项」，分别配上一句模拟医院场景改编的示例。'
const stop = '连续写出数字1到300，用空格分隔。'
const plan = (t) => ['用户意图', '改编方案', '预期变化', '保留事项'].every((x) => t.includes(x))
async function test(name) {
  const d = name === 'DSH',
    c = name === 'Codex'
  let id,
    child,
    line,
    events = [],
    n = 0
  async function end() {
    if (child?.exitCode === null && !child.signalCode) {
      const done = once(child, 'exit')
      child.stdin.end()
      const timer = setTimeout(() => child.kill(), 3000)
      await done
      clearTimeout(timer)
    }
  }
  function start() {
    const env = d
      ? {
          ...process.env,
          DSH_HOME: root + '/dsh',
          DSH_AGENTS_HOME: root + '/agents',
          DSH_PERMISSION_MODE: 'read-only',
        }
      : process.env
    const cli = d ? resolveDshCommand() : ''
    const argv = d
      ? [
          ...(/\.m?js$/.test(cli)
            ? [process.execPath, '--env-file-if-exists=' + home + '/.dsh/.env', cli]
            : [cli]),
          '--profile',
          'acp',
          '--patch',
          patch,
        ]
      : c
        ? ['codex', 'app-server']
        : [
            'claude',
            '-p',
            '--output-format',
            'stream-json',
            '--include-partial-messages',
            '--verbose',
            '--tools',
            'Read',
            '--allowedTools',
            'Read',
            '--strict-mcp-config',
            '--permission-mode',
            'dontAsk',
            ...(id ? ['--resume', id] : ['--session-id', (id = randomUUID())]),
          ]
    child = spawn(argv[0], argv.slice(1), { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
    child.stdin.on('error', () => {})
    child.stderr.resume()
    line = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  }
  function send(m) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
  }
  async function next() {
    for (;;) {
      const { done, value } = await line.next()
      if (done) throw Error('process closed ' + child.exitCode)
      try {
        return JSON.parse(value)
      } catch {}
    }
  }
  let txt = '',
    chunks = 0
  async function notify(e) {
    if (e.id != null && e.method) {
      send({ id: e.id, result: d ? { outcome: { outcome: 'cancelled' } } : { decision: 'decline' } })
      return
    }
    const u = e.params?.update
    const t = d
      ? u?.sessionUpdate === 'agent_message_chunk' && u.content?.text
      : c
        ? e.method === 'item/agentMessage/delta' && e.params.delta
        : e.event?.delta?.text
    if (t) {
      txt += t
      chunks++
    }
    if (e.method === 'turn/completed') events.push(e.params.turn.status)
    if (e.type === 'result') {
      if (e.is_error)
        throw Error(
          'CLI error ' +
            (e.subtype || '') +
            ' ' +
            String(e.result).match(
              /401|403|429|not logged in|credit|authentication|invalid api key|rate limit|500|503/i,
            )?.[0],
        )
      if (!txt) txt = e.result
      events.push('done')
    }
  }
  async function rpc(method, params) {
    send({ id: ++n, method, params })
    for (;;) {
      const e = await next()
      if (!e.method && e.id === n) {
        if (e.error) throw Error(method + ' ' + e.error.code + ' ' + String(e.error.message).slice(0, 95))
        return e.result
      }
      await notify(e)
    }
  }
  async function open() {
    start()
    if (d) {
      await rpc('initialize', { protocolVersion: 1, clientCapabilities: {} })
      const res = await rpc(id ? 'session/resume' : 'session/new', {
        cwd,
        mcpServers: [],
        ...(id ? { sessionId: id } : {}),
      })
      id ??= res.sessionId
    }
    if (c) {
      await rpc('initialize', { clientInfo: { name: 'workbench_probe', version: '1' } })
      send({ method: 'initialized' })
      const res = await rpc(id ? 'thread/resume' : 'thread/start', {
        cwd,
        sandbox: 'read-only',
        approvalPolicy: 'never',
        ...(id ? { threadId: id } : {}),
      })
      id = res.thread.id
    }
  }
  async function turn(p, cancel = false) {
    txt = ''
    chunks = 0
    events = []
    let status
    if (d) {
      const timer =
        cancel && setTimeout(() => send({ method: 'session/cancel', params: { sessionId: id } }), 600)
      status = (await rpc('session/prompt', { sessionId: id, prompt: [{ type: 'text', text: p }] }))
        .stopReason
      clearTimeout(timer)
    } else {
      if (c) {
        const { turn } = await rpc('turn/start', { threadId: id, input: [{ type: 'text', text: p }] })
        if (cancel) {
          while (!chunks && !events.length) await notify(await next())
          await rpc('turn/interrupt', { threadId: id, turnId: turn.id })
        }
      } else {
        child.stdin.end(p)
        if (cancel) {
          for (;;) {
            let e = await next()
            if (e.type === 'system') {
              child.kill()
              return console.log(name, 'stop', await once(child, 'exit'))
            }
          }
        }
      }
      while (!events.length) await notify(await next())
      status = events.shift()
    }
    console.log(name, cancel ? 'stop' : p === prompt ? 'sample' : 'resume', {
      status,
      chunks,
      matched: txt.includes(code),
      plan: plan(txt),
    })
    if (!cancel) {
      assert(txt.includes(code))
      if (p === second) assert(plan(txt))
    } else assert(['cancelled', 'interrupted'].includes(status))
  }
  try {
    await open()
    await turn(prompt)
    if (d) await rpc('session/close', { sessionId: id })
    await end()
    unlinkSync(cwd + '/sample.txt')
    await open()
    await turn(second)
    if (!d && !c) {
      await end()
      await open()
    }
    await turn(stop, true)
  } finally {
    await end()
  }
}
try {
  await test(process.argv[2])
} finally {
  rmSync(root, { recursive: true, force: true })
}
