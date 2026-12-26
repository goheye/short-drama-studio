import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { saveUser } from '../infrastructure/accounts.ts'
import { database } from '../infrastructure/database.ts'
import { passwordHash } from '../modules/accounts.ts'
const [username, mode] = process.argv.slice(2)
if (!username || (mode && mode !== '--reset'))
  throw Error('用法：create-user 用户名 [--reset]，从标准输入读取密码')
const password = readFileSync(0, 'utf8').trimEnd()
if (password.length < 10) throw Error('密码至少 10 位')
const root = resolve(process.env.CLOUD_DATA || './cloud-data')
const db = database(root)
try {
  saveUser(db, username, passwordHash(password), Boolean(mode))
} finally {
  db.close()
}
