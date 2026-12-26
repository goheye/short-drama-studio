import { mkdirSync, mkdtempSync } from 'node:fs'
import { record } from '../infrastructure/desktop/diagnostics.ts'
import { join } from 'node:path'
import { settings, resolveStage } from '../modules/settings/settings.ts'
import { adapter } from '../infrastructure/agents/engines.ts'
import { type Connect } from '../modules/execution/agentPort.ts'
import { Projects, type Job } from '../modules/projects/store.ts'
import { Conflict } from '../modules/projects/conflict.ts'
import { prepare } from '../infrastructure/documents/prepare.ts'
import { Tasks } from '../modules/execution/tasks.ts'
import { design, reduce } from '../modules/localization/localization.ts'
import { understand } from '../modules/understanding/understanding.ts'
import { revise } from '../modules/review/revision.ts'
import { write, check } from '../modules/production/script.ts'
import { stageScripts } from '../infrastructure/documents/stageScripts.ts'
import { deliver } from '../infrastructure/documents/delivery.ts'
import type { View, Operation } from '../../shared/domain/model.ts'

export class Workflow {
  store: Projects
  connect?: Connect
  activity = new Map<string, number>()
  running = new Map<string, AbortController>()
  constructor(store: Projects, host?: Connect) {
    this.store = store
    this.connect = host
  }
  abort(id: string) {
    this.running.get(id)?.abort()
    this.running.delete(id)
  }
  async command(id: string, serial: number, op: Operation) {
    const store = this.store
    let files: Buffer[] | undefined
    if (op.type === 'export') {
      const v = store.get(id)
      if (
        !v.production?.checked ||
        !v.plan?.confirmed ||
        !v.source.confirmed ||
        v.production.problems?.length
      )
        throw new Conflict('请先核对当前正文')
      files = await deliver(v.production.map!, store.scripts(id, v.plan.head))
    }
    const { view, value } = store.operate(id, serial, op, files)
    if (op.type === 'stop') this.abort(id)
    if (value) void this.run(view, op.start)
    return view
  }
  async run(v: View, start?: number, job?: Job) {
    const { id } = v,
      store = this.store,
      p = v.production!,
      key = job?.key ?? p.run!.key
    const ctl = new AbortController()
    this.abort(id)
    this.running.set(id, ctl)
    let host
    let retries = 0
    try {
      const root = join(store.root, id, 'workspace')
      mkdirSync(root, { recursive: true })
      const workspace = join(mkdtempSync(join(root, 'run-')), 'work')
      mkdirSync(join(workspace, 'inputs'), { recursive: true })
      const phase = p.run?.phase
      const needsRaw = job ? job.stage === 'source' : phase === 'understand' || phase === 'write'
      const episodes = needsRaw ? store.episodes(id) : []
      if (needsRaw) prepare(workspace, episodes)
      const stage =
        job?.stage ??
        (phase === 'understand' ? 'source' : phase === 'design' || phase === 'reduce' ? 'plan' : 'write')
      const config = resolveStage(settings(store.device), stage)
      record(store.device, {
        event: 'task',
        task: key,
        stage,
        engine: config.engine,
        model: config.model,
        batch: config.size,
        limit: config.limit,
      })
      const connect = this.connect ?? adapter(config.engine, config)
      host = await connect(workspace, ctl.signal, () => {
        if (!ctl.signal.aborted && this.running.get(id) === ctl) this.activity.set(key, Date.now())
      })
      if (!job) store.execution(id, key, config)
      const prefix = [v.source.head, v.plan?.head ?? 0].join('-') + '-'
      const t = new Tasks(
        host,
        {
          load: (hash) => (job ? undefined : store.cached(id, prefix + hash)),
          save: (hash, label, data, ms) => {
            if (!job) store.cache(id, key, prefix + hash, label, data, ms)
          },
          progress: (step) => {
            retries = Math.max(retries, ...step.units.map((u) => u.retries ?? 0))
            if (!job) store.progress(id, key, step)
          },
        },
        config,
        ctl.signal,
      )
      const source = v.current.source!,
        plan = v.current.plan!
      if (job) {
        const result = await revise(
          t,
          job.base,
          job.draft,
          job.stage === 'plan' ? source : undefined,
          job.proposal.body,
        )
        store.finish(job, result)
      } else
        switch (p.run!.phase) {
          case 'understand':
            store.publish(id, key, { source: await understand(t, episodes) })
            break
          case 'reduce':
            store.publish(id, key, { cut: await reduce(t, source, start) })
            break
          case 'design':
            store.publish(id, key, { plan: await design(t, source, p.map!, p.cut) })
            break
          case 'write':
          case 'check': {
            if (p.run!.phase === 'write')
              await write(t, source, plan, p.saved, (m) => store.accept(id, key, plan.id, m))
            const scripts = store.scripts(id, plan.id)
            stageScripts(workspace, plan, scripts)
            store.publish(id, key, { problems: await check(t, plan, scripts) })
            break
          }
        }
      record(store.device, { event: 'finished', task: key, retries })
    } catch (e) {
      if (ctl.signal.aborted) record(store.device, { event: 'cancelled', task: key })
      if (!ctl.signal.aborted) {
        const error = e instanceof Error ? e.message : '任务中断'
        record(store.device, {
          event: /429|503|限流/.test(error)
            ? 'rate-limit'
            : /timeout|超时/i.test(error)
              ? 'timeout'
              : 'task-failed',
          task: key,
          retries,
        })
        try {
          if (job) store.finish(job, new Error(error))
          else store.publish(id, key, { error })
        } catch (nested) {
          if (!(nested instanceof Conflict)) console.error('任务记录失败', nested)
        }
      }
    } finally {
      if (this.running.get(id) === ctl) this.running.delete(id)
      this.activity.delete(key)
      host?.close()
    }
  }
}
