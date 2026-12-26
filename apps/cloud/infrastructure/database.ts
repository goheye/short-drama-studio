import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
export function database(root: string) {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(root, 'cloud.sqlite'))
  db.exec(`
    pragma journal_mode = wal;
    create table if not exists users (
      id text primary key, username text not null unique, password_hash text not null,
      created_at text not null
    );
    create table if not exists tokens (
      hash text primary key, user_id text not null references users(id), created_at text not null
    );
    create table if not exists projects (
      id text primary key, user_id text not null references users(id), name text not null,
      current_revision integer not null default 0, updated_at text not null, device text
    );
    create table if not exists snapshots (
      project_id text not null references projects(id), revision integer not null,
      path text not null, sha256 text not null, size integer not null,
      created_at text not null, device text, primary key(project_id, revision)
    );
  `)
  db.exec(
    'create table if not exists summaries(project_id text primary key, data text not null)',
  )
  return db
}
