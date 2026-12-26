import { binding, checkLibrary } from './library.ts'
import { projectRow } from '../../../shared/domain/projects.ts'
import {
  changed,
  empty,
  type Production,
  type Manuscript,
  type Proposal,
  type State,
  type Stage,
  type Version,
  type Result,
  type Draft,
  type History,
  type View,
  type Review,
} from '../../../shared/domain/model.ts'
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { Episode } from '../../../shared/contracts/word.ts'
import { requireState } from '../../modules/projects/conflict.ts'
import { names } from '../documents/delivery.ts'
function readRecord<T>(raw: unknown): T {
  return JSON.parse(String(raw), (_, value) => {
    if (value?.group === 'episodes') delete value.name
    return value
  })
}
function load(db: DatabaseSync): State {
  const r = db.prepare('select state from project').get()
  if (!r) throw new Error('缺少项目记录')
  return readRecord<State>(r.state)
}
function version(db: DatabaseSync, id: number): Version {
  const r = db.prepare('select data from versions where id=?').get(id)
  requireState(r, '找不到版本')
  return readRecord<Version>(r.data)
}
function append(
  db: DatabaseSync,
  stage: Stage,
  body: Result,
  submitted: Draft,
  parent?: number,
  source?: number,
  proposal?: Proposal,
) {
  const id = Number(db.prepare('select coalesce(max(id),0)+1 n from versions').get()!.n)
  const number = Number(db.prepare('select count(*)+1 n from versions where stage=?').get(stage)!.n)
  const v: Version = {
    ...body,
    stage,
    id,
    number,
    submitted,
    proposal,
    parent,
    source,
    personal: parent ? changed(version(db, parent), submitted) : [],
    date: Date.now(),
  }
  db.prepare('insert into versions values(?,?,?)').run(id, stage, JSON.stringify(v))
  return id
}
function view(db: DatabaseSync, state: State): View {
  const history = db
    .prepare(
      `select id,stage,json_extract(data,'$.number') number,json_extract(data,'$.date') date,
    json_extract(data,'$.parent') parent,json_extract(data,'$.source') source from versions order by id desc`,
    )
    .all() as History[]
  return {
    ...state,
    current: {
      source: state.source.head ? version(db, state.source.head) : undefined,
      plan: state.plan && version(db, state.plan.head),
    },
    history,
  }
}
function manuscripts(db: DatabaseSync, plan: number): Manuscript[] {
  return db
    .prepare('select data,max(revision) from scripts where plan=? group by no order by no')
    .all(plan)
    .map((r) => JSON.parse(String(r.data)))
}
function put(db: DatabaseSync, plan: number, m: Manuscript) {
  db.prepare('insert into scripts values(?,?,?,?)').run(plan, m.no, m.revision, JSON.stringify(m))
}
export class ProjectDatabase {
  onChange?: (id: string, state: State) => void
  stamp(id: string) {
    return this.read(id, (db) =>
      String(
        db.prepare("select json_extract(state,'$.syncStamp') stamp from project").get()?.stamp ?? 'initial',
      ),
    )
  }
  private readonly directory: string
  private readonly identity?: string
  get root() {
    if (this.identity) checkLibrary(this.directory, this.identity)
    return this.directory
  }
  constructor(root: string, device = root) {
    this.directory = root
    if (root === device) mkdirSync(root, { recursive: true })
    else {
      const { path, id } = binding(join(device, '..'))
      if (path !== root) throw Error('项目库位置已改变')
      this.identity = id
    }
  }
  private file(id: string) {
    return join(this.root, id, 'project.sqlite')
  }
  ids() {
    return readdirSync(this.root, { withFileTypes: true })
      .filter(
        (d) =>
          d.isDirectory() &&
          /^review-[a-f0-9-]{36}$/.test(d.name) &&
          existsSync(this.file(d.name)) &&
          existsSync(join(this.root, d.name, 'source', 'episodes.json')),
      )
      .map((d) => d.name)
  }
  private read<T>(id: string, fn: (db: DatabaseSync) => T): T {
    requireState(this.ids().includes(id), '项目不存在')
    const db = new DatabaseSync(this.file(id))
    try {
      return fn(db)
    } finally {
      db.close()
    }
  }
  write<T>(id: string, fn: (db: Records, state: State) => T) {
    return this.read(id, (db) => {
      db.exec('begin immediate')
      const state = load(db)
      const value = fn(records(db), state)
      state.serial++
      state.updated = Date.now()
      db.prepare('update project set state=?').run(JSON.stringify({ ...state, syncStamp: randomUUID() }))
      const result = view(db, state)
      db.exec('COMMIT')
      this.onChange?.(id, state)
      return { value, view: result }
    })
  }
  create(name: string, word: { data: Buffer; episodes: Episode[] }) {
    const id = 'review-' + randomUUID()
    for (const dir of ['source', 'workspace', 'exports'])
      mkdirSync(join(this.root, id, dir), { recursive: true })
    const db = new DatabaseSync(this.file(id))
    try {
      db.exec(`begin immediate;
        create table project(state text not null);
        create table versions(id integer primary key, stage text not null, data text not null);`)
      db.exec(`create table tasks(key text primary key,label text,data text,ms integer);
        create table scripts(plan integer,no integer,revision integer,data text,primary key(plan,no,revision));
        create table paused(plan integer primary key,data text);`)
      const dir = join(this.root, id, 'source')
      writeFileSync(join(dir, 'original.docx'), word.data)
      writeFileSync(join(dir, 'episodes.json'), JSON.stringify(word.episodes))
      const state: State = {
        id,
        name,
        updated: Date.now(),
        serial: 1,
        source: { head: 0, confirmed: false, draft: empty() },
        production: {
          numbers: word.episodes.map((e) => e.no),
          parts: word.episodes.reduce((n, e) => n + new Set(e.lines.map((l) => l.part)).size, 0),
          saved: [],
          exports: [],
        },
      }
      db.prepare('insert into project values(?)').run(JSON.stringify(state))
      db.exec('COMMIT')
      this.onChange?.(id, state)
      return view(db, state)
    } finally {
      db.close()
    }
  }
  list() {
    return this.ids()
      .map((id) => this.read(id, (db) => projectRow(load(db))))
      .sort((a, b) => b.updated - a.updated)
  }
  get(id: string) {
    return this.read(id, (db) => view(db, load(db)))
  }
  history(id: string, num: number) {
    return this.read(id, (db) => {
      const v = version(db, num)
      if (v.stage === 'plan') {
        const pending = db.prepare('select data from paused where plan=?').get(num)
        if (pending) {
          const saved = JSON.parse(String(pending.data))
          return { ...v, paused: changed(v, saved.draft ?? saved), pausedProposal: saved.proposal }
        }
      }
      return v
    })
  }
  episodes(id: string): Episode[] {
    requireState(this.ids().includes(id), '找不到原文')
    return JSON.parse(readFileSync(join(this.root, id, 'source', 'episodes.json'), 'utf8'))
  }
  scripts(id: string, plan: number) {
    return this.read(id, (db) => manuscripts(db, plan))
  }
  status(id: string) {
    return this.read(id, (db) => {
      const s = load(db)
      return { serial: s.serial, production: s.production }
    })
  }
  cached(id: string, key: string) {
    return this.read(id, (db) => {
      const row = db.prepare('select data from tasks where key=?').get(key)
      if (row) return JSON.parse(String(row.data))
    })
  }
  update(id: string, key: string, fn: (db: Records, p: Production, s: State) => void) {
    return this.read(id, (db) => {
      db.exec('begin immediate')
      const s = load(db),
        p = s.production
      requireState(p && p.run?.key === key && !p.run.error, '已丢弃过期任务')
      fn(records(db), p, s)
      db.prepare('update project set state=?').run(JSON.stringify({ ...s, syncStamp: randomUUID() }))
      db.exec('COMMIT')
      this.onChange?.(id, s)
    })
  }
  cache(id: string, key: string, hash: string, label: string, data: unknown, ms: number) {
    this.update(id, key, (db) => {
      db.cache(hash, label, data, ms)
    })
  }

  saveExport(id: string, ref: string, files: Buffer[]) {
    const dir = join(this.root, id, 'exports', ref)
    mkdirSync(dir)
    files.forEach((data, i) => writeFileSync(join(dir, names[i]), data))
  }
}
function records(db: DatabaseSync) {
  return {
    version: (id: number) => version(db, id),
    append: (
      stage: Stage,
      body: Result,
      submitted: Draft,
      parent?: number,
      source?: number,
      proposal?: Proposal,
    ) => append(db, stage, body, submitted, parent, source, proposal),
    pause(review: Review) {
      db.prepare('insert or replace into paused values(?,?)').run(
        review.head,
        JSON.stringify({ draft: review.draft, proposal: review.proposal }),
      )
    },
    manuscripts: (plan: number) => manuscripts(db, plan),
    put: (plan: number, m: Manuscript) => put(db, plan, m),
    cache(hash: string, label: string, data: unknown, ms: number) {
      db.prepare('insert or replace into tasks values (?,?,?,?)').run(hash, label, JSON.stringify(data), ms)
    },
  }
}
type Records = ReturnType<typeof records>
