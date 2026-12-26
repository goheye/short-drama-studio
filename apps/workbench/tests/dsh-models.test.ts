import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { desktopModels, sessionCatalog } from '../server/infrastructure/agents/dsh-models.ts'
import { validate } from '../server/infrastructure/agents/engines.ts'

test('桌面模型来源随设备变化，只传递模型字段和凭据引用', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'desktop config-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  assert.equal(desktopModels(root), undefined)
  const dir = join(root, 'profiles/desktop')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'cordis.patch.yml')
  for (const id of ['alpha', 'beta']) {
    const route = { provider: id, model: 'shared' }
    writeFileSync(
      path,
      JSON.stringify([
        { id: 'ui', config: { secret: 'private' } },
        {
          id: 'llm-pi-ai',
          config: {
            providers: {
              [id]: {
                apiKeyEnv: 'MODEL_REF',
                apiKey: 'private',
                models: [{ id: 'shared', name: 'Shared', headers: { key: 'private' } }],
              },
              second: { displayName: 'Other' },
            },
          },
        },
        { id: 'agent-default-model', config: route },
      ]),
    )
    const result = desktopModels(root)!
    assert.equal(result.expected, JSON.stringify([id, 'shared']))
    assert.deepEqual(result.patches, [
      {
        id: 'llm-pi-ai',
        config: {
          providers: {
            [id]: { apiKeyEnv: 'MODEL_REF', models: [{ id: 'shared', name: 'Shared' }] },
            second: { displayName: 'Other' },
          },
        },
      },
      { id: 'acp', config: route },
    ])
  }
  writeFileSync(path, '[')
  assert.throws(() => desktopModels(root), /桌面模型/)
})

test('同名模型按来源区分，核对默认、显式切换、推理强度和空目录', () => {
  const [a, b] = ['a', 'b'].map((id) => JSON.stringify([id, 'shared']))
  const options = [
    {
      type: 'select' as const,
      id: 'model',
      name: 'Model',
      currentValue: a,
      options: [a, b].map((value, i) => ({
        group: String(i),
        name: 'group' + i,
        options: [{ name: 'Shared', value }],
      })),
    },
  ]
  const follow = { model: '', effort: '' }
  const catalog = sessionCatalog(options, follow, a)
  assert.equal(catalog.models.length, 2)
  assert.notEqual(catalog.models[0].id, catalog.models[1].id)
  assert.equal(catalog.models[1].group, 'group1')
  const selection = { model: catalog.models[1].id, effort: '' }
  assert.throws(() => sessionCatalog(options, selection, a))
  assert.throws(() => sessionCatalog(options, follow, b))
  options[0].currentValue = b
  assert.equal(sessionCatalog(options, selection, a).current, selection.model)
  assert.throws(() => sessionCatalog(options, { ...selection, effort: 'high' }))
  assert.throws(() => validate(follow, { models: [] }))
})
