import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { Projects, Project } from '../modules/projects.ts'

export function projectStore(db: DatabaseSync, root: string): Projects {
  return {
    create(userId, id, name, device) {
      db.prepare('insert or ignore into projects values(?,?,?,?,?,?)').run(
        id,
        userId,
        name,
        0,
        new Date().toISOString(),
        device,
      )
      return (
        db
          .prepare(
            'select current_revision from projects where id=? and user_id=?',
          )
          .get(id, userId)?.current_revision === 0
      )
    },
    get(userId, id) {
      return db
        .prepare(
          'select id,name,current_revision as currentRevision,updated_at as updatedAt,device from projects where id=? and user_id=?',
        )
        .get(id, userId) as Project | undefined
    },
    list(userId) {
      const rows = db
        .prepare(
          `select p.id,name,current_revision as currentRevision,updated_at as updatedAt,p.device,s.sha256,m.data from projects p join snapshots s on p.id=s.project_id and p.current_revision=s.revision left join summaries m on m.project_id=p.id where user_id=?`,
        )
        .all(userId)
      return rows.map(({ data, ...r }) => ({
        ...r,
        summary: data ? JSON.parse(String(data)) : undefined,
      }))
    },
    async read(id, revision) {
      const row = db
        .prepare(
          'select path,sha256 from snapshots where project_id=? and revision=?',
        )
        .get(id, revision)
      if (!row) return
      return {
        data: await readFile(String(row.path)),
        sha256: String(row.sha256),
      }
    },
    async commit(
      {
        id: projectId,
        userId,
        revision,
        updatedAt: now,
        name,
        summary,
        data,
        sha256: sha,
      },
      retain,
    ) {
      const device = summary?.device ?? null,
        base = revision - 1
      const dir = join(root, 'snapshots', userId, projectId)
      await mkdir(dir, { recursive: true })
      const file = join(dir, randomBytes(16).toString('hex') + '.zip')
      await writeFile(file, data, { flag: 'wx', mode: 0o600, flush: true })
      db.exec('begin immediate')
      try {
        const changed = db
          .prepare(
            'update projects set current_revision=?,updated_at=?,device=?,name=? where id=? and user_id=? and current_revision=?',
          )
          .run(revision, now, device, name, projectId, userId, base)
        if (!changed.changes) {
          db.exec('rollback')
          await rm(file)
          return false
        }
        db.prepare('insert into snapshots values(?,?,?,?,?,?,?)').run(
          projectId,
          revision,
          file,
          sha,
          data.length,
          now,
          device,
        )
        db.prepare('insert or replace into summaries values(?,?)').run(
          projectId,
          JSON.stringify(summary ?? null),
        )
        db.exec('commit')
      } catch (e) {
        db.exec('rollback')
        await rm(file)
        throw e
      }
      const expired = db
        .prepare(
          'delete from snapshots where project_id=? and revision<=? returning path',
        )
        .all(projectId, revision - retain)
      for (const row of expired)
        void rm(String(row.path)).catch(() => console.warn('快照清理失败'))
      return true
    },
  }
}
