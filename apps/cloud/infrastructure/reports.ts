import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

export function reports(dir: string) {
  const db = new DatabaseSync(join(dir, 'reports.sqlite'))
  db.exec(
    'CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY,account TEXT NOT NULL,created TEXT DEFAULT CURRENT_TIMESTAMP,report TEXT NOT NULL)',
  )
  return {
    close: () => db.close(),
    add(account: string, report: unknown) {
      if (
        db
          .prepare(
            "SELECT 1 FROM reports WHERE account=? AND created>datetime('now','-1 hour') LIMIT 1 OFFSET 19",
          )
          .get(account)
      )
        return
      const id = randomUUID()
      db.prepare(
        "DELETE FROM reports WHERE created<datetime('now','-30 days')",
      ).run()
      db.prepare('INSERT INTO reports(id,account,report) VALUES(?,?,?)').run(
        id,
        account,
        JSON.stringify(report),
      )
      return id
    },
  }
}
export function readReport(dir: string, id: string) {
  const db = new DatabaseSync(join(dir, 'reports.sqlite'), { readOnly: true })
  try {
    const row = db.prepare('SELECT * FROM reports WHERE id=?').get(id)
    if (!row) throw Error('未找到反馈编号')
    return { ...row, report: JSON.parse(String(row.report)) }
  } finally {
    db.close()
  }
}
