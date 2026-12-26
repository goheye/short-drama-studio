import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync, readFileSync, mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dsh } from '../server/infrastructure/agents/agent.ts'
import { ImageUnsupported } from '../server/infrastructure/agents/image.ts'
import { openChannel } from '../server/infrastructure/agents/channel.ts'
import { resetAgentDiscovery } from '../server/infrastructure/agents/agent-discovery.ts'

test('DSH 讨论与生产锁定不同原生权限，按 ACP 能力声明发送图片', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-acp-'))
  const cwd = join(root, 'work')
  mkdirSync(cwd)
  const script = join(root, 'acp.mjs')
  writeFileSync(
    script,
    `
 import {createInterface} from 'node:readline'
 import {appendFileSync,existsSync} from 'node:fs'
 if(process.env.RELEASE_KEY || process.env.GH_TOKEN || process.env.WORKBENCH_DSH) process.exit(1)
 appendFileSync('modes',process.env.DSH_PERMISSION_MODE+'\\n')
 for await(const line of createInterface({input:process.stdin})){
   const {method,id,params}=JSON.parse(line)
   let result
   if(method==='initialize')result={protocolVersion:1,agentCapabilities:{promptCapabilities:{image:existsSync('images')}}}
   else if(method==='session/new')result={sessionId:'a',configOptions:[{id:'model',type:'select',name:'Model',currentValue:'test',options:[{name:'Test',value:'test'}]}]}
   else if(method==='session/prompt'){
     appendFileSync('sent',params.prompt.map(x=>x.type).join(',')+'\\n')
     result={stopReason:'end_turn'}
   }else continue
   console.log(JSON.stringify({jsonrpc:'2.0',id,result}))
 }`,
  )
  const env = {
    DSH_HOME: root,
    WORKBENCH_DSH: script,
    DSH_PERMISSION_MODE: 'danger-full-access',
    RELEASE_KEY: 'synthetic',
    GH_TOKEN: 'synthetic',
  }
  const old = { ...process.env }
  t.after(async () => {
    for (const key of Object.keys(env)) {
      if (old[key] === undefined) delete process.env[key]
      else process.env[key] = old[key]
    }
    resetAgentDiscovery()
    // Let the mock ACP processes finish closing stdin and release their working directory on Windows.
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
  })
  Object.assign(process.env, env)
  resetAgentDiscovery()
  const pic = { mimeType: 'image/jpeg' as const, data: '/9j/AA==' }
  for (const enabled of [false, true]) {
    if (enabled) writeFileSync(join(cwd, 'images'), '')
    const ctl = new AbortController()
    try {
      const ask = await openChannel('dsh', '', cwd, ctl.signal)
      const sent = ask('查看', () => {}, false, pic)
      if (enabled) await sent
      else {
        await assert.rejects(sent, ImageUnsupported)
        await ask('纯文本', () => {})
      }
    } finally {
      ctl.abort()
    }
  }
  const runtime = await dsh({ model: '', effort: '' })(cwd, AbortSignal.timeout(5000))
  runtime.close()
  assert.equal(readFileSync(join(cwd, 'modes'), 'utf8'), 'read-only\nread-only\nworkspace-write\n')
  assert.equal(readFileSync(join(cwd, 'sent'), 'utf8'), 'text\nimage,text\n')
})

test(
  'headless 只使用本机授权的模型变量，JS 的专用环境文件不能扩大授权',
  { skip: process.platform === 'win32' },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), 'wb-route-'))
    const config = join(home, '.dsh')
    const profile = join(config, 'profiles/headless')
    const drivers = join(home, '.config/short-drama-studio')
    const cwd = join(home, 'work')
    for (const path of [profile, drivers, cwd]) mkdirSync(path, { recursive: true })
    const cli = join(home, 'fake.mjs')
    const forbidden = [
      'RELEASE_KEY',
      'RELEASE_INSTANCE',
      'RELEASE_REGION',
      'GITHUB_TOKEN',
      'GH_TOKEN',
      'CI_JOB_TOKEN',
      'ALIBABA_CLOUD_ACCESS_KEY_SECRET',
      'CSC_KEY_PASSWORD',
      'WIN_CSC_LINK',
      'WIN_CSC_KEY_PASSWORD',
      'NODE_OPTIONS',
      'PRIVATE_REF',
    ]
    const injected = Object.fromEntries(
      forbidden.map((name) => [name, name === 'NODE_OPTIONS' ? '--trace-warnings' : 'fake']),
    )
    const env: NodeJS.ProcessEnv = {
      ...injected,
      HOME: home,
      CI: undefined,
      GITHUB_ACTIONS: undefined,
      DSH_HOME: config,
      WORKBENCH_DSH: cli,
      WORKBENCH_PATCH: undefined,
      MODEL_REF: 'from-parent',
      WORKBENCH_DSH_MODEL_ENV: 'PRIVATE_REF',
      DEEPSEEK_API_KEY: undefined,
      OPENAI_API_KEY: undefined,
      ANTHROPIC_API_KEY: undefined,
    }
    const old = { ...process.env }
    t.after(async () => {
      for (const key of Object.keys(env)) {
        if (old[key] === undefined) delete process.env[key]
        else process.env[key] = old[key]
      }
      resetAgentDiscovery()
      await rm(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
    })
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    resetAgentDiscovery()
    writeFileSync(
      join(profile, 'cordis.patch.yml'),
      JSON.stringify([
        { id: 'agent-default-model', config: { provider: 'demo', model: 'test' } },
        {
          id: 'llm-pi-ai',
          config: {
            providers: {
              demo: { apiKeyEnv: 'MODEL_REF' },
              untrusted: { apiKeyEnv: 'PRIVATE_REF' },
              unrelated: { apiKeyEnv: 'GH_TOKEN' },
            },
          },
        },
      ]),
    )
    writeFileSync(
      cli,
      `
    import {createInterface} from 'node:readline'
    import {readFileSync} from 'node:fs'
    const route = readFileSync(process.argv[process.argv.indexOf('--patch')+1], 'utf8')
    if (!route.includes('apiKeyEnv: MODEL_REF') || route.includes('from-parent') || route.includes('from-file')) process.exit(1)
    if (${JSON.stringify(forbidden)}.some(name => name in process.env)) process.exit(1)
    if (process.execArgv.some(arg=>arg.startsWith('--env-file'))) process.exit(1)
    const expected = readFileSync('expected','utf8')
    if (expected==='from-file' && process.env.DEEPSEEK_API_KEY!=='builtin') process.exit(1)
    if ((process.env.MODEL_REF ?? '') !== expected) process.exit(1)
    for await(const line of createInterface({input:process.stdin})){
      const {method,id}=JSON.parse(line)
      const result=method==='initialize'?{protocolVersion:1,agentCapabilities:{}}:
        {sessionId:'test',configOptions:[{id:'model',type:'select',name:'Model',currentValue:'test',options:[{name:'Test',value:'test'}]}]}
      console.log(JSON.stringify({jsonrpc:'2.0',id,result}))
    }
  `,
    )
    const check = async (expected: string) => {
      writeFileSync(join(cwd, 'expected'), expected)
      const runtime = await dsh({ model: '', effort: '' })(cwd, AbortSignal.timeout(5000))
      try {
        await runtime.session()
        assert.equal(runtime.catalog?.models[0]?.name, 'Test')
      } finally {
        runtime.close()
      }
    }
    writeFileSync(join(drivers, 'drivers.env'), 'WORKBENCH_DSH_MODEL_ENV=MODEL_REF')
    await check('from-parent')
    writeFileSync(
      join(config, '.env'),
      [
        'MODEL_REF=from-file',
        'DEEPSEEK_API_KEY=builtin',
        'WORKBENCH_DSH_MODEL_ENV=PRIVATE_REF',
        ...Object.entries(injected).map(([key, v]) => key + '=' + v),
      ].join('\n'),
    )
    await check('from-parent')
    delete process.env.MODEL_REF
    for (const name of forbidden) delete process.env[name]
    await check('from-file')
    writeFileSync(join(drivers, 'drivers.env'), '')
    await check('')
  },
)
