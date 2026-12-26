import test from 'node:test'
import assert from 'node:assert/strict'
import { full } from '../server/modules/understanding/episode.ts'
import { readWord } from '../server/infrastructure/documents/word.ts'
import { doc } from './fixture.ts'
test('原稿保留集内顺序、段号、软换行和无署名对白', () => {
  const a = readWord(
    doc(['剧名', '第1集', '第1集 第4段', '@门口</w:t><w:br/><w:t>{好。}', '第 2 集', '回答']),
  )
  assert.equal(full(a[0]), '@门口\n{好。}')
  assert.equal(a[0].lines[1].part, 4)
  assert.equal(a[1].lines[0].paragraph, 6)
})
test('空集、缺集、重复集和损坏的文件均不可进入理解', () => {
  for (const lines of [
    ['第1集'],
    ['第1集', '内容', '第3集'],
    ['第1集', '第1集'],
    ['第1集', '第2集 第3段'],
    ['空文档'],
  ])
    assert.throws(() => readWord(doc(lines)))
  assert.throws(() => readWord(new Uint8Array()))
})
