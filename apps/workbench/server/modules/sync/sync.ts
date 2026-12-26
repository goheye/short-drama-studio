import { cloudEndpoint } from '../../infrastructure/config.ts'
import { cloudRequest } from '../../infrastructure/network/cloudRequest.ts'
import type { SyncState } from '../../../shared/contracts/sync.ts'
import { record } from '../../infrastructure/desktop/diagnostics.ts'
import {
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  readdirSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import { hostname } from 'node:os'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { runtime } from '../../infrastructure/desktop/runtime.ts'
import { z } from 'zod'
import { projectPattern, digest } from '../../../../../packages/sync-contracts/validate.ts'
import type { SyncProject } from '../../../../../packages/sync-contracts/index.ts'
import { Conflict } from '../projects/conflict.ts'
import { Projects } from '../projects/store.ts'
import { projectSnapshot, restore, summary } from '../../infrastructure/persistence/sync-snapshot.ts'
import { projectRow } from '../../../shared/domain/projects.ts'

const options = z.object({
  idle: z.int().min(5).max(3600),
  minutes: z.int().min(1).max(120),
  confirm: z.boolean(),
  task: z.boolean(),
  exit: z.boolean(),
})
const defaults = { idle: 30, minutes: 5, confirm: true, task: true, exit: true }
const password = z.string().min(1).max(512)
const command = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('recover'),
    file: z.string().regex(/^review-[a-f0-9-]{36}-[0-9]+-[0-9]+\.zip$/),
  }),
  z.object({ action: z.literal('login'), username: z.string().trim().min(1).max(100), password }),
  z.object({ action: z.literal('password'), old: password, password: password.min(10) }),
  z.object({ action: z.literal('settings'), options }),
  z.object({ action: z.enum(['enable', 'disable', 'logout', 'now', 'exit']) }),
  z.object({
    action: z.enum(['local', 'remote']),
    id: z.string().regex(projectPattern),
    revision: z.int(),
    stamp: z.string(),
  }),
])
type Account = {
  token: string
  user: { id: string; username: string }
  endpoint: string
  enabled: boolean
  options: typeof defaults
  last?: number
}
type Link = { owner: string; revision: number; stamp?: string; pending?: { sha: string; stamp: string } }
type Choice = { local: ReturnType<typeof summary>; remote: SyncProject; stamp: string }
const { version } = runtime
function save(path: string, obj: unknown) {
  const tmp = path + '.' + randomUUID()
  writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600, flush: true })
  renameSync(tmp, path)
}
function read<T>(path: string): T | undefined {
  if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8'))
}
export class Sync {
  store: Projects
  private account?: Account
  private session: string
  private endpoint: string
  private device = hostname()
  private errors: Record<string, string> = {}
  private conflicts: Record<string, Choice> = {}
  private pending = new Set<string>()
  private timer?: NodeJS.Timeout
  private idle?: NodeJS.Timeout
  private job?: Promise<void>
  private again = false
  private next = 0
  private lastError = ''
  private initializing = false
  private processing = false
  private closed = false
  paused = false
  private recovery: { file: string; name: string; date: number }[] = []
  private copies() {
    const dir = join(this.store.device, '.recovery')
    this.recovery = []
    if (!existsSync(dir)) return
    for (const file of readdirSync(dir)) {
      if (!/^review-[a-f0-9-]{36}-[0-9]+-[0-9]+\.zip$/.test(file)) continue
      const path = join(dir, file),
        date = statSync(path).mtimeMs,
        id = file.slice(0, 43)
      if (date < Date.now() - 7 * 86400000) {
        unlinkSync(path)
        continue
      }
      if (read<Link>(this.path(id))?.owner === this.account?.user.id && this.account)
        this.recovery.push({ file, date, name: this.store.get(id).name })
    }
  }
  private changed: Record<string, string> = {}
  constructor(store: Projects, endpoint = cloudEndpoint()) {
    this.store = store
    this.session = join(store.device, '.cloud-session.json')
    this.endpoint = endpoint.replace(/\/$/, '')
    if (!this.endpoint) return
    try {
      const session = read<Account>(this.session)
      if (session?.endpoint === this.endpoint) {
        this.account = session
        this.copies()
      }
    } catch {
      this.lastError = '请重新登录'
    }
  }
  start() {
    if (!this.endpoint) return
    const active = new Set<string>()
    this.store.onChange = (id, s) => {
      if (!this.account?.enabled) return
      const o = this.account.options
      const finished = active.has(id) && !projectRow(s).running
      if (projectRow(s).running) active.add(id)
      else active.delete(id)
      this.pending.add(id)
      clearTimeout(this.idle)
      this.idle = setTimeout(() => void this.run(), finished && o.task ? 10 : o.idle * 1000)
      this.idle.unref()
    }
    this.timer = setInterval(() => {
      if (Date.now() >= this.next && !this.processing && !this.job) void this.run()
    }, 5000)
    this.timer.unref()
    if (this.account?.enabled) {
      this.initializing = true
      void this.run()
    }
  }
  stop() {
    this.closed = true
    clearInterval(this.timer)
    clearTimeout(this.idle)
    this.store.onChange = undefined
  }
  assertWritable(id: string) {
    if (this.account?.enabled && (this.initializing || this.conflicts[id]))
      throw new Conflict('请先完成同步检查或选择项目版本')
  }
  confirmed() {
    if (this.account?.enabled && this.account.options.confirm) void this.run()
  }
  status(): SyncState {
    const a = this.account
    return {
      username: a?.user.username,
      enabled: !!a?.enabled,
      options: a?.options ?? defaults,
      device: this.device,
      last: a?.last,
      busy: !!this.job || this.processing,
      initializing: this.initializing,
      error: this.lastError,
      errors: this.errors,
      recovery: this.recovery,
      conflicts: this.conflicts,
      pending: [...this.pending],
      changed: this.changed,
    }
  }
  async submitFeedback(report: unknown) {
    try {
      const response = await cloudRequest(
        this.endpoint,
        this.account?.token,
        () => {},
        'feedback/intake',
        report,
      )
      return z.object({ id: z.uuid() }).parse(await response.json())
    } catch (e) {
      if (e instanceof Conflict) throw e
      throw new Conflict('暂时无法确认是否提交成功，请稍后重试。')
    }
  }
  async feedback(report: unknown) {
    if (!this.account) throw new Conflict('请先登录账号，或直接导出诊断文件。')
    try {
      return await (await this.request('feedback', report)).json()
    } catch (e) {
      if (e instanceof Conflict) throw e
      throw new Conflict('反馈服务暂时不可用，请导出诊断文件。')
    }
  }
  private request(path: string, body?: unknown, base?: number) {
    return cloudRequest(
      this.endpoint,
      this.account?.token,
      () => {
        this.again = true
      },
      path,
      body,
      base,
    )
  }
  check() {
    if (this.account?.enabled && !this.processing && !this.job) {
      this.initializing = true
      void this.run()
    }
    return this.status()
  }
  async action(input: unknown) {
    const c = command.parse(input)
    if (this.processing) throw new Conflict('请稍后再试')
    if (c.action === 'exit') {
      if (this.account?.options.exit) await this.run()
      return this.status()
    }
    if (c.action === 'now') {
      await this.run()
      return this.status()
    }
    this.processing = true
    try {
      if (this.job) await this.job
      const a = this.account
      if (c.action === 'login') {
        if (a) throw new Conflict('请先退出当前账号')
        const { token, user } = await (await this.request('auth/login', c)).json()
        this.account = { token, user, enabled: false, options: defaults, endpoint: this.endpoint }
        this.lastError = ''
        this.copies()
      } else if (!a) throw new Conflict('请登录')
      else if (c.action === 'logout') {
        await this.request('auth/logout', {}).catch(() => {})
        this.account = undefined
        this.recovery = []
        clearTimeout(this.idle)
        unlinkSync(this.session)
        this.clear()
      } else if (c.action === 'recover') {
        const id = c.file.slice(0, 43)
        this.assertWritable(id)
        if (
          !a.enabled ||
          !this.recovery.some((v) => v.file === c.file) ||
          projectRow(this.store.get(id)).running
        )
          throw new Conflict('当前无法恢复')
        const link = read<Link>(this.path(id))!
        const dir = join(this.store.device, '.recovery')
        const snap = await projectSnapshot(join(this.store.root, id), id, version, link.revision, this.device)
        writeFileSync(join(dir, id + '-' + Date.now() + '-' + link.revision + '.zip'), snap.data, {
          mode: 0o600,
        })
        const data = readFileSync(join(dir, c.file))
        restore(
          this.store.root,
          id,
          data,
          digest(data),
          Number(c.file.split('-').at(-1)!.slice(0, -4)) + 1,
          a.user.id,
          link.revision,
        )
        this.changed[id] = randomUUID()
        this.copies()
        await this.run(true)
      } else if (c.action === 'password') await this.request('account/password', c)
      else if (c.action === 'settings') {
        a.options = c.options
        this.next = 0
      } else if (c.action === 'disable') {
        a.enabled = false
        clearTimeout(this.idle)
        this.clear()
      } else if (c.action === 'enable') {
        for (const p of this.store.list()) {
          const link = read<Link>(this.path(p.id))
          if (link && link.owner !== a.user.id) throw new Conflict('本机项目已关联其他账号，请使用原账号')
        }
        a.enabled = true
        this.initializing = true
        save(this.session, a)
        await this.run(true)
      } else {
        if (!('id' in c)) throw new Conflict('无效操作')
        const choice = this.conflicts[c.id]
        if (
          !a.enabled ||
          !choice ||
          choice.remote.currentRevision !== c.revision ||
          choice.stamp !== c.stamp ||
          this.store.stamp(c.id) !== c.stamp
        )
          throw new Conflict('内容已变化，请立即同步后重新选择')
        await this.resolve(c.id, choice, c.action)
        delete this.conflicts[c.id]
        this.copies()
        await this.run(true)
      }
      if (this.account) save(this.session, this.account)
    } catch (e) {
      if (e instanceof Conflict) throw e
      throw new Conflict('操作失败，请检查网络或本机存储后重试')
    } finally {
      this.processing = false
    }
    return this.status()
  }
  private clear() {
    this.conflicts = {}
    this.errors = {}
    this.pending.clear()
    this.lastError = ''
    this.initializing = false
  }
  private path(id: string) {
    return join(this.store.root, id, 'sync.json')
  }
  run(internal = false): Promise<void> {
    if (this.processing && !internal) {
      this.next = 0
      return Promise.resolve()
    }
    if (this.paused || !this.account?.enabled || this.closed) return Promise.resolve()
    if (this.job) {
      this.again = true
      return this.job
    }
    this.again = false
    this.job = this.round(this.account)
      .catch((e) => {
        record(this.store.device, { event: 'sync-failed' })
        this.lastError = e instanceof Conflict ? e.message : '云端连接失败，已保存到本机'
      })
      .finally(() => {
        this.job = undefined
        this.initializing = false
        this.next =
          Date.now() +
          (this.again
            ? 1000
            : this.lastError || Object.keys(this.errors).length
              ? 30000
              : (this.account?.options.minutes ?? 5) * 60000)
      })
    return this.job
  }
  private async round(a: Account) {
    const remote: SyncProject[] = await (await this.request('projects')).json()
    const local = this.store.list()
    this.lastError = ''
    const ids = new Set([...local.map((x) => x.id), ...remote.map((x) => x.id)])
    for (const id of ids) {
      if (!projectPattern.test(id) || this.closed) continue
      try {
        await this.one(
          id,
          a.user.id,
          remote.find((x) => x.id === id),
        )
        delete this.errors[id]
      } catch (e) {
        this.errors[id] =
          (local.find((x) => x.id === id)?.name ?? remote.find((x) => x.id === id)?.name ?? '项目') +
          ' · ' +
          (e instanceof Conflict ? e.message : '同步未完成，已保留本机数据')
      }
    }
    if (!Object.keys(this.errors).length && !Object.keys(this.conflicts).length && !this.pending.size) {
      a.last = Date.now()
      save(this.session, a)
    }
  }
  private async one(id: string, owner: string, remote?: SyncProject) {
    const exists = existsSync(join(this.store.root, id, 'project.sqlite'))
    if (!exists) {
      if (remote) await this.pull(remote, owner)
      return
    }
    const stamp = this.store.stamp(id)
    let link = read<Link>(this.path(id)) ?? { owner, revision: 0 }
    if (link.owner !== owner) throw new Conflict('此项目已关联其他账号')
    if (remote && link.pending?.sha === remote.sha256 && link.pending) {
      link = { owner, revision: remote.currentRevision, stamp: link.pending.stamp }
      save(this.path(id), link)
    }
    if ((remote?.currentRevision ?? 0) < link.revision)
      throw new Conflict('云端缺少已同步的版本，已保留本机数据')
    if (remote && remote.currentRevision !== link.revision) {
      const s = this.store.get(id)
      if (projectRow(s).running) throw new Conflict('等待本机任务结束')
      if (stamp === link.stamp) await this.pull(remote, owner, stamp)
      else this.conflicts[id] = { local: summary(s, this.device), remote, stamp }
      return
    }
    if (link.stamp !== stamp) {
      this.pending.add(id)
      if (!remote) await this.request('projects', { id, name: this.store.get(id).name })
      await this.push(id, link)
    } else this.pending.delete(id)
  }
  private async push(id: string, link: Link) {
    const stamp = this.store.stamp(id)
    const snap = await projectSnapshot(join(this.store.root, id), id, version, link.revision, this.device)
    save(this.path(id), { ...link, pending: { sha: snap.sha256, stamp } })
    const r = await this.request('projects/' + id + '/snapshots', snap.data, link.revision)
    const result = await r.json()
    if (result.sha256 !== snap.sha256 || result.revision !== link.revision + 1) throw Error()
    save(this.path(id), { owner: link.owner, revision: result.revision, stamp })
    if (this.store.stamp(id) === stamp) this.pending.delete(id)
    else this.again = true
  }
  private async download(r: SyncProject) {
    const res = await this.request('projects/' + r.id + '/snapshots/' + r.currentRevision)
    const data = Buffer.from(await res.arrayBuffer())
    if (digest(data) !== r.sha256) throw Error()
    return data
  }
  private async pull(r: SyncProject, owner: string, stamp?: string) {
    const data = await this.download(r)
    if (stamp ? this.store.stamp(r.id) !== stamp : existsSync(join(this.store.root, r.id)))
      throw new Conflict('本机有新修改，请重新同步')
    restore(this.store.root, r.id, data, r.sha256!, r.currentRevision, owner)
    this.changed[r.id] = randomUUID()
    this.pending.delete(r.id)
  }
  private async resolve(id: string, choice: Choice, side: 'local' | 'remote') {
    const a = this.account!,
      r = choice.remote
    const dir = join(this.store.device, '.recovery')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const recovery = join(dir, id + '-' + Date.now() + '-')
    const link = read<Link>(this.path(id)) ?? { owner: a.user.id, revision: 0 }
    if (side === 'remote') {
      const snap = await projectSnapshot(join(this.store.root, id), id, version, link.revision, this.device)
      writeFileSync(recovery + link.revision + '.zip', snap.data, { mode: 0o600 })
      await this.pull(r, a.user.id, choice.stamp)
    } else {
      writeFileSync(recovery + (r.currentRevision - 1) + '.zip', await this.download(r), { mode: 0o600 })
      await this.push(id, { ...link, revision: r.currentRevision })
    }
  }
}
