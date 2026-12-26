import { test } from 'node:test'
import assert from 'node:assert/strict'
import { discussionGuide, skill } from '../server/modules/execution/skills.ts'
import { nameConflicts } from '../shared/domain/nameConflicts.ts'
import { screenshot, claudeInput, codexInput } from '../server/infrastructure/agents/image.ts'
import { setup } from './setup.ts'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

test('阶段知识按需装入，交付讨论只加载操作指南', () => {
  assert.equal(discussionGuide('delivery'), skill('workbench-guide'))
  assert(!discussionGuide('source').includes(skill('localization')))
  assert(discussionGuide('plan').includes(skill('localization')))
  assert(discussionGuide('script').includes(skill('script-writing')))
})
test('人物和场景共享名称空间，只检查名称字段', () => {
  const r = { id: 'p1', group: 'people' as const, name: '顾伯伯（顾震岳）', info: '@顾氏', text: '含{讹写}' }
  assert.deepEqual(nameConflicts([r]), [])
  const issues = nameConflicts([r, { ...r, id: 's1', group: 'places' }, { ...r, id: 'p2', name: '@客人' }])
  assert.deepEqual(
    issues[0].entries.map((e) => e.kind),
    ['人物', '场景'],
  )
  assert.equal(issues.length, 2)
})
test('每次生产独立建立候选工作区，改编看不到上次原稿和任务输出', async (t) => {
  const a = setup(t, 2)
  const seen: string[] = []
  a.flow.connect = async (dir, ...rest) => {
    seen.push(dir)
    assert(!existsSync(join(dir, 'project.sqlite')))
    assert(!existsSync(join(dir, 'prior.txt')))
    assert.equal(existsSync(join(dir, 'inputs', '1.txt')), seen.length === 1)
    writeFileSync(join(dir, 'prior.txt'), 'only here')
    return a.connect(dir, ...rest)
  }
  await a.run('understand')
  a.act('source', 'confirm')
  await a.run('design')
  assert.equal(new Set(seen).size, 2)
})
test('图片经原生内容块发送，拒绝无效格式', () => {
  const img = screenshot.parse({ mimeType: 'image/jpeg', data: '/9j/AA==' })
  assert.equal(codexInput('询问', img)[0].url, 'data:image/jpeg;base64,' + img.data)
  assert.equal(JSON.parse(claudeInput('询问', img)).message.content[0].source.data, img.data)
  assert(!screenshot.safeParse({ ...img, mimeType: 'image/png' }).success)
})
