import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  existsSync,
  readdirSync,
  writeFileSync,
  readFileSync,
  renameSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { unzipSync } from 'fflate'
import { Projects } from '../server/modules/projects/store.ts'
import { word } from './fixture.ts'
import { readWord } from '../server/infrastructure/documents/word.ts'
import { maintain } from '../desktop/storage.ts'
import { activeLibrary, InitialLocationError, bindLibrary } from '../desktop/locations.ts'
function setup() {
  const home = mkdtempSync(join(tmpdir(), 'workbench-lib-'))
  function sub(name: string) {
    const path = join(home, name)
    mkdirSync(path)
    return path
  }
  const local = sub('device'),
    install = sub('app'),
    dest = sub('disk'),
    backup = sub('backup')
  const root = activeLibrary(local)
  const store = new Projects(root)
  return { local, install, dest, backup, root, store }
}
test('首次安装选库，已有项目优先，磁盘缺失不退回空库', () => {
  const { local, install, dest } = setup()
  const chosen = join(dest, '工作台项目库')
  writeFileSync(join(install, 'initial-library.txt'), chosen, 'utf16le')
  assert.equal(activeLibrary(local, install), chosen)
  assert.equal(activeLibrary(local), chosen)
  renameSync(chosen, chosen + '-old')
  assert.throws(() => activeLibrary(local, install), /不可用/)
})
test('迁移保留旧库与项目同步标识，凭据留在本机', async () => {
  const { local, install, dest, root, store } = setup()
  const data = word(2),
    { id } = store.create('测试', { data, episodes: readWord(data) })
  writeFileSync(join(install, 'initial-library.txt'), join(dest, 'x'), 'utf16le')
  assert.equal(activeLibrary(local, install), root)
  writeFileSync(join(root, '.cloud-session.json'), 'private')
  writeFileSync(join(root, id, 'sync.json'), 'link')
  await assert.rejects(maintain(root, local, 'move', root))
  assert.equal((await maintain(root, local, 'move', dest)).restart, true)
  const path = activeLibrary(local)
  assert.deepEqual(new Projects(path).episodes(id), store.episodes(id))
  assert.equal(readFileSync(join(path, id, 'sync.json'), 'utf8'), 'link')
  assert.ok(!existsSync(join(path, '.cloud-session.json')))
  const live = new Projects(path, root)
  renameSync(path, path + '-detached')
  assert.throws(() => live.create('不能写入', { data, episodes: readWord(data) }), /不可用/)
  assert.ok(!existsSync(path))
  mkdirSync(path)
  bindLibrary(install, path)
  assert.throws(() => activeLibrary(local), /不可用/)
  assert.throws(() => live.list(), /不可用/)
})
test('备份只含项目白名单，重复恢复互不覆盖，损坏不入库', async () => {
  const { local, backup, root, store } = setup()
  const data = word(2),
    { id } = store.create('测试', { data, episodes: readWord(data) })
  writeFileSync(join(root, id, 'workspace', 'log'), 'private')
  symlinkSync(backup, join(root, id, 'workspace', 'linked'), 'junction')
  await assert.rejects(maintain(root, local, 'move', backup))
  await maintain(root, local, 'backup', backup)
  const folder = join(backup, readdirSync(backup)[0])
  const file = join(folder, readdirSync(folder)[0])
  assert.ok(!Object.keys(unzipSync(readFileSync(file))).some((x) => x.includes('workspace')))
  for (let n = 0; n < 2; n++) await maintain(root, local, 'restore', file)
  writeFileSync(file, 'broken')
  await assert.rejects(maintain(root, local, 'restore', file))
  const copies = readdirSync(root).filter((x) => x.startsWith('review-') && x !== id)
  assert.equal(copies.length, 2)
  for (const copy of copies) {
    assert.equal(store.get(copy).id, copy)
    assert.deepEqual(store.episodes(copy), store.episodes(id))
    assert.ok(!existsSync(join(root, copy, 'sync.json')))
  }
  assert.equal(store.get(id).name, '测试')
})

test('首装位置被占用时保留原文件并允许重新选址', () => {
  const { local, install, dest, backup } = setup()
  const path = join(dest, '工作台项目库')
  writeFileSync(join(install, 'initial-library.txt'), path, 'utf16le')
  mkdirSync(path)
  writeFileSync(join(path, 'keep'), '原资料')
  assert.throws(() => activeLibrary(local, install), InitialLocationError)
  assert.equal(activeLibrary(local, install, backup), join(backup, '工作台项目库'))
  assert.equal(readFileSync(join(path, 'keep'), 'utf8'), '原资料')
})

test('备份读取后库标识改变时停止写出', async () => {
  const { local, dest, backup } = setup()
  const path = bindLibrary(local, dest)
  const data = word(1)
  new Projects(path).create('合成', { data, episodes: readWord(data) })
  const pending = maintain(path, local, 'backup', backup)
  writeFileSync(join(path, '.workbench-library'), '已换盘')
  await assert.rejects(pending, /不可用/)
  assert.equal(
    readdirSync(backup, { recursive: true }).filter((file) => String(file).endsWith('.zip')).length,
    0,
  )
})
