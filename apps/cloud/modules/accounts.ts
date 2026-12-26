import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto'

export type User = { id: string; username: string; password_hash: string }
export type Accounts = {
  byUsername(name: string): User | undefined
  byToken(hash: string): User | undefined
  issue(hash: string, userId: string): void
  revoke(hash: string): void
  changePassword(userId: string, passwordHash: string, keep: string): void
}

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex')
}
export function passwordHash(password: string) {
  const salt = randomBytes(16)
  return `scrypt:${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`
}
function passwordMatches(password: string, encoded: string) {
  const [, saltHex, digestHex] = encoded.split(':')
  if (!saltHex || !digestHex) return false
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), 64)
  const expected = Buffer.from(digestHex, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

// Reserve a slot before reading the request so concurrent attempts share the same limit.
export function sessions(accounts: Accounts) {
  let attempts = 0,
    windowStart = Date.now()
  return {
    tryLogin() {
      if (Date.now() - windowStart > 60000) {
        windowStart = Date.now()
        attempts = 0
      }
      if (attempts >= 30) return false
      attempts++
      return true
    },
    login(body: Record<string, unknown>) {
      const row = accounts.byUsername(String(body.username))
      if (!row || !passwordMatches(String(body.password), row.password_hash))
        return
      attempts--
      const token = randomBytes(32).toString('base64url')
      accounts.issue(hash(token), row.id)
      return { token, user: { id: row.id, username: row.username } }
    },
    user(token: string) {
      return accounts.byToken(hash(token))
    },
    logout(token: string) {
      accounts.revoke(hash(token))
    },
    changePassword(user: User, token: string, b: Record<string, unknown>) {
      if (
        typeof b.password !== 'string' ||
        b.password.length < 10 ||
        !passwordMatches(String(b.old), user.password_hash)
      )
        return false
      accounts.changePassword(user.id, passwordHash(b.password), hash(token))
      return true
    },
  }
}
