import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import test from 'node:test'
import { projectSnapshot, restore } from '../server/infrastructure/persistence/sync-snapshot.ts'
import { Projects } from '../server/modules/projects/store.ts'
import { word } from './fixture.ts'
import { readWord } from '../server/infrastructure/documents/word.ts'
test('快照白名单、校验与还原到独立工作台', async () => {
  const a = new Projects(mkdtempSync(join(tmpdir(), 'chuhai-a-')))
  const b = new Projects(mkdtempSync(join(tmpdir(), 'chuhai-b-')))
  const data = word(2)
  const { id } = a.create('测试', { data, episodes: readWord(data) })
  const root = join(a.root, id)
  for (const f of ['workspace/log', 'sync.json', 'source/secret']) writeFileSync(join(root, f), 'test')
  const snap = await projectSnapshot(root, id, 'dev', 0)
  assert.deepEqual(Object.keys(unzipSync(snap.data)).sort(), [
    'manifest.json',
    'project.sqlite',
    'source/episodes.json',
    'source/original.docx',
  ])
  assert.throws(() => restore(b.root, id, snap.data, 'wrong', 1, 'owner'))
  assert.equal(existsSync(join(b.root, id)), false)
  restore(b.root, id, snap.data, snap.sha256, 1, 'owner')
  assert.deepEqual(b.episodes(id), a.episodes(id))
  assert.equal(b.get(id).name, '测试')
})
