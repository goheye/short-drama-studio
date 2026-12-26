import { Invalid, type Repair } from './agentPort.ts'
import { setTimeout as delay } from 'node:timers/promises'
import { engines, type Engine } from '../../../shared/contracts/settings.ts'
import { createHash } from 'node:crypto'
import type { WorkStep, WorkUnit } from '../../../shared/domain/model.ts'
import type { Runtime, Session, Task } from './agentPort.ts'
export type Keeper = {
  load: (key: string) => unknown
  save: (key: string, label: string, data: unknown, ms: number) => void
  progress: (step: WorkStep) => void
}
export class Tasks {
  host: Runtime
  keeper: Keeper
  private step?: WorkStep
  size: number
  limit: number
  private active = 0
  private wake = Promise.withResolvers<void>()
  private signal: AbortSignal
  private backoff: number
  private engine: Engine
  private following: boolean
  constructor(
    host: Runtime,
    keeper: Keeper,
    config = { size: 10, limit: 3, engine: 'dsh' as Engine, model: '' },
    signal = new AbortController().signal,
    backoff = 30000,
  ) {
    this.host = host
    this.keeper = keeper
    this.size = config.size
    this.limit = config.limit
    this.signal = signal
    this.backoff = backoff
    this.engine = config.engine
    this.following = !config.model
  }
  private async request(slot: Session, task: Task, problem: string, step: WorkStep, unit: WorkUnit) {
    const signal = this.signal
    for (;;) {
      signal.throwIfAborted()
      const wait = (step.cooldown?.until ?? 0) - Date.now()
      if (wait > 0 || this.active >= this.limit) {
        unit.waiting = true
        this.keeper.progress(step)
        if (wait > 0) await delay(wait, undefined, { signal })
        else await this.wake.promise
        continue
      }
      if (step.cooldown) delete step.cooldown
      unit.waiting = false
      const catalog = this.host.catalog
      const name = catalog?.models.find((m) => m.id === catalog.current)?.name
      const describe = () =>
        engines[this.engine] +
        ' · ' +
        (this.following ? '跟随内核配置' : '指定 ' + (name ?? '模型')) +
        (slot.reported ? '（会话确认 ' + slot.reported + '）' : '（型号未确认）')
      step.runtime = describe()
      this.keeper.progress(step)
      this.active++
      try {
        const result = await slot.ask(task, problem)
        step.runtime = describe()
        signal.throwIfAborted()
        return result
      } catch (e) {
        const code = e instanceof Error && e.message.match(/\b(429|503)\b/)?.[1]
        if (!code || e instanceof Invalid || e instanceof SyntaxError || signal.aborted) throw e
        if ((unit.retries ?? 0) >= 2)
          throw Error(code + ' · 工作台已重试 2 次，请稍后降低并发或切换模型再继续。')
        unit.retries = (unit.retries ?? 0) + 1
        const cooldown = this.step?.cooldown
        if (!cooldown || cooldown.until <= Date.now()) this.limit = Math.max(1, Math.floor(this.limit / 2))
        step.limit = this.limit
        step.reduced = true
        step.cooldown = {
          code,
          until: Math.max(cooldown?.until ?? 0, Date.now() + unit.retries * this.backoff),
        }
      } finally {
        this.active--
        this.wake.resolve()
        this.wake = Promise.withResolvers<void>()
      }
    }
  }
  async one<T>(label: string, task: Task, parse: (data: unknown) => T, session?: Session): Promise<T> {
    const hash = createHash('sha256').update(JSON.stringify(task)).digest('hex')
    const saved = this.keeper.load(hash)
    if (this.step?.kind !== task.kind)
      this.step = { kind: task.kind, size: this.size, limit: this.limit, units: [] }
    const step = this.step
    const unit: WorkUnit = { episodes: task.scope, started: Date.now() }
    step.units.push(unit)
    const report = () => this.keeper.progress(step)
    if (saved !== undefined) {
      const result = parse(saved)
      unit.reused = true
      unit.finished = Date.now()
      report()
      return result
    }
    report()
    let slot = session
    try {
      slot ??= await this.host.session()
      let error = ''
      let repair: Repair | undefined
      for (let i = 0; i < 2; i++) {
        let raw: unknown, result: T
        try {
          raw = await this.request(slot, repair?.task ?? task, error, step, unit)
          if (repair) raw = repair.merge(raw)
          this.signal.throwIfAborted()
          result = parse(raw)
        } catch (e) {
          if (
            i ||
            (!(e instanceof SyntaxError) &&
              !(e instanceof Invalid) &&
              !(e instanceof Error && e.name === 'ZodError'))
          )
            throw e
          if (e instanceof Invalid) repair = e.repair
          error = repair ? '' : (e instanceof Error ? e.message : String(e)).slice(0, 1200)
          unit.retry = true
          report()
          continue
        }
        this.keeper.save(hash, label, raw, Date.now() - unit.started)
        unit.finished = Date.now()
        report()
        return result
      }
      throw Error(error)
    } catch (e) {
      unit.failed = true
      unit.waiting = false
      if (!this.signal.aborted) report()
      throw Error(label + ' · ' + (e instanceof Error ? e.message.slice(0, 550) : '执行失败'), { cause: e })
    } finally {
      if (!session) await slot?.close()
    }
  }
  async batches<T>(numbers: number[], fn: (scope: number[], neighbors: number[]) => Promise<T>) {
    const tasks: T[] = []
    let i = 0
    let failed = false
    const worker = async () => {
      while (!failed && i < numbers.length) {
        this.signal.throwIfAborted()
        const start = i
        i += this.size
        tasks[start / this.size] = await fn(
          numbers.slice(start, start + this.size),
          numbers.slice(Math.max(0, start - 1), start + this.size + 1),
        )
      }
    }
    const settled = await Promise.allSettled(
      Array.from({ length: Math.min(this.limit, Math.ceil(numbers.length / this.size)) }, async () => {
        try {
          await worker()
        } catch (error) {
          failed = true
          throw error
        }
      }),
    )
    const failure = settled.find((r) => r.status === 'rejected')
    if (failure) throw failure.reason
    return tasks
  }
}
export const sourcePath = (n: number) => 'inputs/' + n + '.txt'
