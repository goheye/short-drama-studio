import { randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Accounts, User } from '../modules/accounts.ts'

export function accountStore(db: DatabaseSync): Accounts {
  return {
    byUsername(name) {
      return db.prepare('select * from users where username=?').get(name) as
        User | undefined
    },
    byToken(hash) {
      return db
        .prepare(
          "select users.* from tokens join users on users.id=tokens.user_id where tokens.hash=? and datetime(tokens.created_at)>datetime('now','-90 days')",
        )
        .get(hash) as User | undefined
    },
    issue(hash, userId) {
      db.prepare('insert into tokens values(?,?,?)').run(
        hash,
        userId,
        new Date().toISOString(),
      )
    },
    revoke(hash) {
      db.prepare('delete from tokens where hash=?').run(hash)
    },
    changePassword(userId, passwordHash, keep) {
      db.prepare('update users set password_hash=? where id=?').run(
        passwordHash,
        userId,
      )
      db.prepare('delete from tokens where user_id=? and hash<>?').run(
        userId,
        keep,
      )
    },
  }
}

export function saveUser(
  db: DatabaseSync,
  username: string,
  encoded: string,
  reset: boolean,
) {
  if (reset) {
    db.exec('begin immediate')
    if (
      !db
        .prepare('update users set password_hash=? where username=?')
        .run(encoded, username).changes
    )
      throw Error('账号不存在')
    db.prepare(
      'delete from tokens where user_id=(select id from users where username=?)',
    ).run(username)
    db.exec('commit')
  } else
    db.prepare('insert into users values(?,?,?,?)').run(
      'user-' + randomBytes(12).toString('hex'),
      username,
      encoded,
      new Date().toISOString(),
    )
}
