import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { database } from '../infrastructure/database.ts'
import { accountStore } from '../infrastructure/accounts.ts'
import { sessions } from '../modules/accounts.ts'

test('管理命令与同步服务共用账号，改密保留当前设备，重置撤销全部登录', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cloud-accounts-'))
  const username = 'tester'
  const run = (input: string, ...args: string[]) =>
    execFileSync(
      process.execPath,
      [join(import.meta.dirname, '../app/create-user.ts'), username, ...args],
      {
        input,
        env: { ...process.env, CLOUD_DATA: root },
      },
    )
  run('first password')
  const db = database(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const auth = sessions(accountStore(db))
  const login = (password: string) => {
    assert.ok(auth.tryLogin())
    return auth.login({ username, password })
  }
  const first = login('first password')!
  const second = login('first password')!
  assert.ok(
    auth.changePassword(auth.user(first.token)!, first.token, {
      old: 'first password',
      password: 'second password',
    }),
  )
  assert.equal(auth.user(second.token), undefined)
  assert.equal(auth.user(first.token)?.id, first.user.id)
  assert.equal(login('first password'), undefined)
  assert.ok(login('second password'))
  run('reset password', '--reset')
  assert.equal(auth.user(first.token), undefined)
  assert.equal(login('second password'), undefined)
  assert.equal(login('reset password')?.user.id, first.user.id)
})
