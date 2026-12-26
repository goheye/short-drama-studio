import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBody, serialize, sliceTokens } from '../shared/domain/body.ts'
import type { Item } from '../shared/domain/model.ts'
const items: Item[] = [
  { name: '餐车', group: 'places', id: 'a', info: '', text: '' },
  { name: '小林', group: 'people', id: 'b', info: '', text: '' },
]
const text = '@餐车-日-外 @小林 靠近。\n\n（@小林 内心OS）{怎么了？}\n\n@小林{等一下。}'
test('中文正文、标签与局部选区同源', () => {
  const rows = parseBody(text, items)
  assert.equal(serialize(rows, 'plain'), text)
  assert.match(serialize(rows, 'html'), /data-mention-kind="scene"/)
  assert.match(serialize(rows, 'storage'), /<role>小林<\/role>/)
  assert.equal(serialize([sliceTokens(rows[1], 11, 12)], 'plain'), text.split('\n\n')[1])
  assert.equal(serialize([sliceTokens(rows[2], 4, 6)], 'plain'), '@小林{等一下。}')
})
test('未登记的引用、缺场景、对白错误不得交付', () => {
  for (const bad of [
    '@小林{a}',
    '@餐车 @小林',
    '@餐车-日-外 @路人{你好}',
    '@餐车-日-外 {你好}',
    '@餐车-日-外 @小林{你\n好}',
  ])
    assert.throws(() => parseBody(bad, items))
})

test('独立内心独白缺括号可补齐，混排不猜测对白边界', () => {
  const original = '@餐车-日-外\n\n（@小林 内心OS）怎么了？'
  const parsed = parseBody(original, items)
  assert.equal(serialize(parsed, 'plain'), original.replace('怎么了？', '{怎么了？}'))
  assert.equal(parsed[1].at(-1)?.kind, 'dialogue')
  assert.throws(() => parseBody(original + '@小林{好。}', items), /内心独白/)
})

test('仅规范明确给出的场景时间、内外和对白括号', () => {
  for (const scene of ['@餐车-白天-室外', '@餐车（日/外）', '@餐车－日－外']) {
    const rows = parseBody(scene + ' @小林｛来了！｝', items)
    assert.equal(serialize(rows, 'plain'), '@餐车-日-外 @小林{来了！}')
  }
  for (const scene of ['@餐车-白天', '@餐车-室内', '@餐车（雨/内）'])
    assert.throws(() => parseBody(scene, items), /第 1 段/)
})

test('只补齐行首登记说话人的标记，不猜测其他姓名或描述', () => {
  const rows = parseBody('@餐车-日-外\n小林｛走吧。｝\n小林 {不等了。}', items)
  assert.equal(serialize(rows, 'plain'), '@餐车-日-外\n\n@小林{走吧。}\n\n@小林{不等了。}')
  for (const line of ['大林{走吧。}', '小林转身{走吧。}', '餐车{走吧。}'])
    assert.throws(() => parseBody('@餐车-日-外\n' + line, items))
})
