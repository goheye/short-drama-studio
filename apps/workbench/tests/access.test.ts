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
