import { archiveProduction } from '../../../shared/domain/confirmation.ts'
import { projectRow, type ProjectChange } from '../../../shared/domain/projects.ts'
import type { ExecutionConfig } from '../../../shared/contracts/settings.ts'
import {
  empty,
  type Stage,
  type Proposal,
  type ProposalBody,
  type Version,
  type Draft,
  type Result,
  type Command,
  type Operation,
  type Progress,
  type Manuscript,
  type Cut,
} from '../../../shared/domain/model.ts'
import { validate } from '../story/story.ts'
import { randomUUID } from 'node:crypto'
import { ProjectDatabase } from '../../infrastructure/persistence/database.ts'
import { requireState } from './conflict.ts'
import { applyReview } from '../review/applyReview.ts'
import { applyOperation } from '../production/applyOperation.ts'
export type Job = {
  proposal: Proposal
  project: string
  stage: Stage
  key: string
  base: Version
  draft: Draft
}
const initial = (head: number) => ({ head, confirmed: false, draft: empty() })
export class Projects {
  private readonly db: ProjectDatabase
  readonly device: string
  constructor(root: string, device = root) {
    this.device = device
    this.db = new ProjectDatabase(root, root !== device)
  }
  get root() {
    return this.db.root
  }
  set onChange(listener: ProjectDatabase['onChange']) {
    this.db.onChange = listener
  }
  get onChange() {
    return this.db.onChange
  }
  get(...args: Parameters<ProjectDatabase['get']>) {
    return this.db.get(...args)
  }
  list(...args: Parameters<ProjectDatabase['list']>) {
    return this.db.list(...args)
  }
  stamp(...args: Parameters<ProjectDatabase['stamp']>) {
    return this.db.stamp(...args)
  }
  history(...args: Parameters<ProjectDatabase['history']>) {
    return this.db.history(...args)
  }
  create(...args: Parameters<ProjectDatabase['create']>) {
    return this.db.create(...args)
  }
  episodes(...args: Parameters<ProjectDatabase['episodes']>) {
    return this.db.episodes(...args)
  }
  scripts(...args: Parameters<ProjectDatabase['scripts']>) {
    return this.db.scripts(...args)
  }
  status(...args: Parameters<ProjectDatabase['status']>) {
    return this.db.status(...args)
  }
  cached(...args: Parameters<ProjectDatabase['cached']>) {
    return this.db.cached(...args)
  }
  cache(...args: Parameters<ProjectDatabase['cache']>) {
    return this.db.cache(...args)
  }

  manage(id: string, serial: number, change: ProjectChange) {
    return this.db.write(id, (_, state) => {
      requireState(state.serial === serial, '项目状态已变化，请重新打开后操作。')
      requireState(!projectRow(state).running, '任务运行期间无法修改项目名称或归档。')
      if (change.type === 'rename') state.name = change.name
      else state.archived = change.type === 'archive'
    }).view
  }
  recover(ids = this.db.ids()) {
    for (const id of ids) {
      const state = this.get(id)
      if (state.source.job || state.plan?.job || (state.production?.run && !state.production.run.error))
        this.db.write(id, (_, s) => {
          if (s.production?.run) s.production.run.error = '服务曾中断，已保留通过验收的内容，请继续执行。'
          for (const book of [s.source, s.plan])
            if (book?.job) {
              delete book.submittedAt
              delete book.job
              book.error = '上次修订中断，草稿已保留，可以重新提交。'
            }
        })
    }
  }
  propose(id: string, stage: Stage, serial: number, body: ProposalBody) {
    return this.db.write(id, (_, s) => {
      const b = s[stage]
      requireState(
        s.serial === serial &&
          !s.archived &&
          b?.head &&
          !b.confirmed &&
          !b.job &&
          (stage === 'source' || s.source.confirmed),
        '资料已变化，请重新生成方案',
      )
      b.proposal = { id: randomUUID(), base: b.head, revision: b.revision ?? 0, body }
    }).view
  }
  act(id: string, c: Command) {
    return this.db.write<Job | undefined>(id, (db, s) => {
      return applyReview(id, c, s, db)
    })
  }
  finish(job: Job, result: Result | Error) {
    return this.db.write(job.project, (db, s) => {
      const b = s[job.stage]
      requireState(
        b && b.head === job.base.id && b.job === job.key && b.proposal?.id === job.proposal.id,
        '已丢弃过期任务',
      )
      const base = db.version(b.head)
      const draft = b.draft
      delete b.submittedAt
      delete b.job
      if (result instanceof Error) {
        b.error = '修订未完成，草稿已保留。' + result.message
        return
      }
      try {
        validate(result, base.map!)
      } catch {
        b.error = '返回内容不完整，未替换原版。请重试。'
        return
      }
      if (job.stage === 'plan') s.production = archiveProduction(s.production, b.head)
      b.head = db.append(job.stage, result, draft, base.id, base.source, b.proposal)
      delete b.proposal
      b.draft = empty()
    }).view
  }
  progress(id: string, key: string, step: NonNullable<Progress['step']>) {
    this.db.update(id, key, (_, p) => {
      p.run!.step = step
    })
  }
  execution(id: string, key: string, config: ExecutionConfig) {
    this.db.update(id, key, (_, p) => {
      p.run!.config = structuredClone(config)
    })
  }
  accept(id: string, key: string, plan: number, m: Manuscript) {
    this.db.update(id, key, (db, p, s) => {
      requireState(
        p.run?.phase === 'write' &&
          s.plan?.confirmed &&
          s.plan.head === plan &&
          !p.saved.includes(m.no) &&
          p.map?.some((row) => row.no === m.no && row.original === m.original),
        '成稿已失效',
      )
      db.put(plan, m)
      p.saved.push(m.no)
      p.saved.sort((a, b) => a - b)
    })
  }
  operate(id: string, serial: number, op: Operation, files?: Buffer[]) {
    return this.db.write<Progress | undefined>(id, (db, s) => {
      return applyOperation(serial, op, s, db, files, (ref, data) => this.db.saveExport(id, ref, data))
    })
  }
  publish(
    id: string,
    key: string,
    out: { source?: Result; plan?: Result; cut?: Cut; problems?: string[]; error?: string },
  ) {
    return this.db.write(id, (db, s) => {
      const p = s.production
      requireState(p && p.run?.key === key && !p.run.error, '已丢弃过期任务')
      if (out.error) {
        p.run.error = out.error
        return
      }
      const run = p.run
      if (run?.config) {
        p.executions = [
          ...(p.executions ?? []),
          {
            ...run.config,
            runtime: run.step?.runtime,
            phase: run.phase,
            started: run.started,
            finished: Date.now(),
            episodes: p.saved.slice(),
          },
        ].slice(-40)
      }
      if (out.source) s.source = initial(db.append('source', out.source, empty()))
      if (out.plan) s.plan = initial(db.append('plan', out.plan, empty(), undefined, s.source.head))
      if (out.cut) p.cut = out.cut
      if (out.problems) {
        p.problems = out.problems
        delete p.resolved
        p.checked = true
        delete p.editedAfterCheck
      }
      delete p.run
    })
  }
}
