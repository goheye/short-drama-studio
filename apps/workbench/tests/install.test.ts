import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { handoff } from '../desktop/install.ts'

test('安装器抛错、发出错误或无响应时只处理一次退出', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const mode of ['throw', 'event', 'silent']) {
    let count = 0
    const u = Object.assign(new EventEmitter(), {
      quitAndInstall() {
        if (mode === 'throw') throw Error()
        if (mode === 'event') u.emit('error', Error())
      },
    })
    handoff(u, () => count++)
    assert.equal(count, mode === 'silent' ? 0 : 1)
    t.mock.timers.tick(30000)
    assert.equal(count, 1)
  }
})

test('应用内更新跳过普通安装向导并在成功后重启', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let args: boolean[] = []
  const updater = Object.assign(new EventEmitter(), {
    quitAndInstall(silent: boolean, run: boolean) {
      args = [silent, run]
    },
  })
  handoff(updater, () => assert.fail('安装器未接手'))
  assert.deepEqual(args, [true, true])
})
