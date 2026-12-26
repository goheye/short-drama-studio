import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { agentEnv, buildConfig, cloudEndpoint, driverConfig } from '../server/infrastructure/config.ts'
import { resolveDshCommand, resetAgentDiscovery } from '../server/infrastructure/agents/agent-discovery.ts'
import { Sync } from '../server/modules/sync/sync.ts'
import { Projects } from '../server/modules/projects/store.ts'

const official = {
  WORKBENCH_OFFICIAL: '1',
  WORKBENCH_CLOUD: 'https://service.example.org/',
  WORKBENCH_UPDATES: 'https://feed.example.org/updates/desktop/',
}
test('普通构建忽略地址，官方构建只接收两个有效的公开地址', () => {
  assert.deepEqual(buildConfig({ ...official, WORKBENCH_OFFICIAL: undefined }), { cloud: '', updates: '' })
  assert.deepEqual(buildConfig({ ...official, RELEASE_KEY: 'dummy' }), {
    cloud: 'https://service.example.org',
    updates: official.WORKBENCH_UPDATES,
  })
  assert.throws(() => buildConfig({ ...official, GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'pull_request' }))
  for (const key of ['WORKBENCH_CLOUD', 'WORKBENCH_UPDATES']) {
    for (const bad of [
      undefined,
      '',
      'http://service.example.org',
      'bad',
      'https://127.0.0.1',
      'https://name:secret@example.org',
      'https://example.org?secret',
      'https://example.org/#secret',
      'https://example.org/wrong',
      'https://example.org/../',
      'https://example.org\\secret',
    ]) {
      assert.throws(
        () => buildConfig({ ...official, [key]: bad }),
        (err: Error) => err.message.includes(key) && !err.message.includes('secret'),
      )
    }
  }
})

for (const field of ['WORKBENCH_CLOUD', 'WORKBENCH_UPDATES'] as const) {
  test(field + ' 构建前拒绝 Fetch 禁用端口，保留可用的 HTTPS 端口', () => {
    const withPort = (port: number) => ({
      ...official,
      [field]: official[field].replace('.org/', '.org:' + port + '/'),
    })
    for (const port of [0, 1, 25, 110, 587, 4190, 6667, 10080])
      assert.throws(() => buildConfig(withPort(port)), new RegExp(field))
    assert.deepEqual(buildConfig(withPort(443)), buildConfig(official))
    const config = buildConfig(withPort(8443))
    assert.equal(new URL(field === 'WORKBENCH_CLOUD' ? config.cloud : config.updates).port, '8443')
  })
}

test('没有服务地址时不加载历史账号、不请求网络，退出与本地项目可用', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'wb-local-'))
  const original = process.env.WORKBENCH_CLOUD
  t.after(() => {
    if (original === undefined) delete process.env.WORKBENCH_CLOUD
    else process.env.WORKBENCH_CLOUD = original
    rmSync(dir, { recursive: true, force: true })
  })
  delete process.env.WORKBENCH_CLOUD
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail())
  const projects = new Projects(dir)
  writeFileSync(join(dir, '.cloud-session.json'), JSON.stringify({ endpoint: '', enabled: true }))
  const sync = new Sync(projects)
  sync.start()
  assert.equal(sync.status().enabled, false)
  assert.deepEqual(projects.list(), [])
  await assert.rejects(sync.submitFeedback({}), /未配置云服务/)
  await assert.rejects(sync.action({ action: 'login', username: 'test', password: 'fake' }), /未配置云服务/)
  await sync.action({ action: 'exit' })
  sync.stop()
  assert.equal(network.mock.callCount(), 0)
  process.env.WORKBENCH_CLOUD = 'http://127.0.0.1:4181/'
  assert.equal(cloudEndpoint(), 'http://127.0.0.1:4181')
  process.env.WORKBENCH_CLOUD = 'http://example.org'
  assert.equal(cloudEndpoint(), '')
})

test('驱动环境变量优先，CI 跳过仓库外配置，标准 PATH 仍可发现', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'wb-drivers-'))
  const old = process.env
  t.after(() => {
    process.env = old
    resetAgentDiscovery()
    rmSync(dir, { recursive: true, force: true })
  })
  const config = join(dir, '.config/short-drama-studio')
  mkdirSync(config, { recursive: true })
  const js = join(dir, 'driver.mjs')
  writeFileSync(join(config, 'drivers.env'), 'WORKBENCH_DSH=' + js + '\nRELEASE_KEY=ignored')
  assert.deepEqual(driverConfig({}, dir), { dsh: js, patch: undefined, home: undefined, modelEnv: undefined })
  assert.equal(driverConfig({ CI: 'true' }, dir).dsh, undefined)
  assert.throws(() => driverConfig({ WORKBENCH_DSH: 'relative' }, dir), /绝对路径/)
  for (const key of ['GH_TOKEN', 'RELEASE_KEY', 'NODE_OPTIONS', 'CI_JOB_TOKEN', 'MODEL_REF=secret']) {
    writeFileSync(join(config, 'drivers.env'), 'WORKBENCH_DSH_MODEL_ENV=' + key)
    assert.throws(() => driverConfig({}, dir), /模型变量名无效/)
  }
  for (const key of ['WIN_CSC_LINK', 'WIN_CSC_KEY_PASSWORD', 'Win_Csc_Link', 'win_CSC_key_Password']) {
    writeFileSync(join(config, 'drivers.env'), 'WORKBENCH_DSH_MODEL_ENV=MODEL_REF,' + key)
    assert.throws(() => driverConfig({}, dir), /保留项/, key)
  }
  writeFileSync(join(config, 'drivers.env'), 'WORKBENCH_DSH_MODEL_ENV=MODEL_REF')
  assert.deepEqual(driverConfig({}, dir).modelEnv, ['MODEL_REF'])
  const path = join(dir, process.platform === 'win32' ? 'dsh.cmd' : 'dsh')
  writeFileSync(path, '', { mode: 0o700 })
  process.env = { ...old, CI: 'true', PATH: dir + (process.platform === 'win32' ? ';' : ':') + old.PATH }
  delete process.env.WORKBENCH_DSH
  resetAgentDiscovery()
  assert.equal(resolveDshCommand(), path)
  process.env.WORKBENCH_DSH = js
  resetAgentDiscovery()
  assert.equal(resolveDshCommand(), js)
})

test('模型进程只继承系统环境和自身模型配置', () => {
  for (const engine of ['system', 'codex', 'claude'] as const) {
    const env = agentEnv(engine, {
      PATH: 'bin',
      GH_TOKEN: 'fake',
      GITHUB_TOKEN: 'fake',
      RELEASE_INSTANCE: 'fake',
      RELEASE_KEY: 'fake',
      ALIBABA_CLOUD_ACCESS_KEY_SECRET: 'fake',
      NODE_OPTIONS: 'fake',
      PRIVATE_SECRET: 'fake',
      ...official,
    })
    assert.deepEqual(env, { PATH: 'bin' })
  }
})
