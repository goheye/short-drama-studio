import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import type { Intake } from '../../../packages/feedback-contracts/index.ts'
import { issueFor } from '../modules/intake.ts'

const hour = 3600_000
export function intakeStore(
  dir: string,
  now = Date.now,
  maxAttachmentBytes = 256 * 1024 * 1024,
) {
  const db = new DatabaseSync(join(dir, 'reports.sqlite'))
  db.exec(`
   CREATE TABLE IF NOT EXISTS intake (
     id TEXT PRIMARY KEY, actor TEXT NOT NULL, created INTEGER NOT NULL,
     digest TEXT NOT NULL, report TEXT, issue TEXT, attachment_bytes INTEGER NOT NULL,
     uncertain INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
     due INTEGER NOT NULL DEFAULT 0, github INTEGER
   );
   CREATE INDEX IF NOT EXISTS intake_due ON intake(due) WHERE github IS NULL;
   CREATE INDEX IF NOT EXISTS intake_created ON intake(created);
   CREATE TABLE IF NOT EXISTS source_key(id INTEGER PRIMARY KEY, secret BLOB NOT NULL);
 `)
  db.prepare('INSERT OR IGNORE INTO source_key VALUES(1,?)').run(
    randomBytes(32),
  )
  const secret = db.prepare('SELECT secret FROM source_key WHERE id=1').get()!
    .secret as Uint8Array
  const recent = db.prepare(
    'SELECT count(*) AS n FROM intake WHERE actor=? AND created>?',
  )
  return {
    close: () => db.close(),
    accept(report: Intake, source: string, account?: string) {
      const actor = account
        ? 'user:' + account
        : 'anonymous:' +
          createHmac('sha256', secret).update(source).digest('hex')
      const { id } = report
      const body = JSON.stringify(report)
      // Rolling diagnostics can change between two attempts. The first accepted copy is authoritative.
      const { context: c } = report
      const digest = createHash('sha256')
        .update(
          JSON.stringify([
            report.summary,
            report.category,
            c.page,
            c.episode,
            c.failed,
            c.confirmed,
            report.version,
            report.image?.data,
          ]),
        )
        .digest('hex')
      const previous = db
        .prepare('SELECT digest FROM intake WHERE id=?')
        .get(id)
      if (previous) return previous.digest === digest ? 200 : 409
      const time = now()
      if (Number(recent.get(actor, time - hour)?.n) >= (account ? 20 : 5))
        return 429
      if (
        !account &&
        db
          .prepare(
            "SELECT 1 FROM intake WHERE actor LIKE 'anonymous:%' AND created>? LIMIT 1 OFFSET 59",
          )
          .get(time - hour)
      )
        return 429
      const attachment = report.image?.data.length ?? 0
      if (
        attachment &&
        Number(
          db
            .prepare(
              'SELECT coalesce(sum(attachment_bytes),0) AS n FROM intake WHERE report IS NOT NULL',
            )
            .get()?.n,
        ) +
          attachment >
          maxAttachmentBytes
      )
        return 413
      // One insert is both the durable receipt and the outbox item.
      db.prepare(
        'INSERT INTO intake(id,actor,created,digest,report,issue,attachment_bytes) VALUES(?,?,?,?,?,?,?)',
      ).run(
        id,
        actor,
        time,
        digest,
        body,
        JSON.stringify(issueFor(report)),
        attachment,
      )
      return 201
    },
    next() {
      const row = db
        .prepare(
          'SELECT issue,uncertain FROM intake WHERE github IS NULL AND due<=? ORDER BY due,created LIMIT 1',
        )
        .get(now())
      if (row)
        return {
          issue: JSON.parse(String(row.issue)),
          uncertain: Boolean(row.uncertain),
        }
    },
    sending(id: string) {
      db.prepare('UPDATE intake SET uncertain=1 WHERE id=?').run(id)
    },
    delivered(id: string, number: number) {
      db.prepare(
        'UPDATE intake SET github=?,issue=NULL,uncertain=0 WHERE id=?',
      ).run(number, id)
    },
    failed(id: string, retryPost: boolean) {
      db.prepare(
        'UPDATE intake SET due=?+min(3600000,60000 << min(attempts,6)),attempts=attempts+1,uncertain=CASE WHEN ? THEN 0 ELSE uncertain END WHERE id=?',
      ).run(now(), Number(retryPost), id)
    },
    clean() {
      db.prepare(
        "UPDATE intake SET report=NULL,actor='' WHERE created<? AND report IS NOT NULL",
      ).run(now() - 30 * 24 * hour)
    },
    requeue(id: string) {
      if (
        !db
          .prepare(
            'UPDATE intake SET uncertain=0,due=0 WHERE id=? AND uncertain=1 AND github IS NULL',
          )
          .run(id).changes
      )
        throw Error('未找到待核实反馈')
    },
    pending() {
      return db
        .prepare(
          'SELECT id,attempts,uncertain FROM intake WHERE github IS NULL',
        )
        .all()
    },
    read(id: string) {
      const row = db
        .prepare('SELECT report,github FROM intake WHERE id=?')
        .get(id)
      if (row)
        return {
          id,
          github: row.github,
          report: row.report ? JSON.parse(String(row.report)) : null,
        }
    },
  }
}
