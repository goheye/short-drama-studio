import { useProjectPolling } from './useProjectPolling.ts'
import { readPreference, savePreference } from '../../shared/preferences.ts'
import { projectRow, type ProjectRow, type ProjectChange } from '../../../shared/domain/projects.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  stages,
  type Group,
  type Item,
  type Stage,
  type Version,
  type View,
} from '../../../shared/domain/model.ts'

import { useDesk } from '../assistant/useDesk.ts'
import { api, request } from './api.ts'
import type { Operation } from '../../../shared/domain/model.ts'
type Popup =
  | { kind: 'edit'; row: Item }
  | { kind: 'note'; id: string }
  | { kind: 'help' }
  | { kind: 'names' }
  | { kind: 'history' | 'changes' | 'confirm' | 'reopen' | 'back' }
// Only navigation state lives here. Never retain manuscript text or unsaved edits.
export type ReviewPosition = {
  group: Group
  focus: string
  solo: boolean
  thread?: number
  top: number
  episode?: { id: string; top: number }
}
export type ScriptPosition = { project: string; version: number; no: number; revision: number; top: number }

export function useProjects() {
  const [page, screen] = useState<'review' | 'script' | 'delivery'>('review')
  const [archive, readArchive] = useState<Version>()
  const [loaded, ready] = useState(false)
  const [projects, list] = useState<ProjectRow[]>([])
  const [p, set] = useState<View>()
  const [stage, switchStage] = useState<Stage>('source')
  const [popup, show] = useState<Popup>()
  const [history, inspect] = useState<Version>()
  const [origin, loadOrigin] = useState<Version>()
  const [reviewing, readPlan] = useState(false)
  const [diff, compare] = useState(false)
  const [busy, working] = useState(false)
  const [error, fail] = useState('')
  const [searchSlot, setSearchSlot] = useState<HTMLDivElement | null>(null)
  const [directory, toggleDirectory] = useState(false)
  const [solo, only] = useState(false)
  const [group, select] = useState<Group>('people')
  const [focus, focusOn] = useState('')
  const positions = useRef<Partial<Record<Stage, { project: string; version: number; at: ReviewPosition }>>>(
    {},
  )
  const readPosition = useRef<(() => ReviewPosition) | null>(null)
  const scriptPosition = useRef<ScriptPosition | null>(null)
  const [resume, restore] = useState<ReviewPosition>()
  // Only the transition back to the stage may apply the snapshot. Later remounts
  // (for example returning from the changes list) must use the current selection.
  useLayoutEffect(() => {
    if (resume) restore(undefined)
  }, [resume])
  function leaveReader() {
    const version = p?.current[stage]
    if (p && version && !history && page === 'review' && readPosition.current)
      positions.current[stage] = { project: p.id, version: version.id, at: readPosition.current() }
  }
  function reset(stage: Stage) {
    restore(undefined)
    readPlan(false)
    only(false)
    toggleDirectory(false)
    switchStage(stage)
    screen('review')
    readArchive(undefined)
    inspect(undefined)
    show(undefined)
    select('people')
    focusOn('')
    compare(false)
    window.scrollTo(0, 0)
  }
  async function perform(task: () => Promise<void>) {
    working(true)
    fail('')
    try {
      await task()
    } catch (e) {
      fail(e instanceof Error ? e.message : '读取失败')
    } finally {
      working(false)
    }
  }
  function remember(v: View) {
    list((items) =>
      [projectRow(v), ...items.filter((m) => m.id !== v.id)].sort((a, b) => b.updated - a.updated),
    )
  }
  useEffect(
    () =>
      (
        window as Window & { workbench?: { onProject(fn: (id: string) => void): () => void } }
      ).workbench?.onProject((id) => {
        if (!document.querySelector('dialog[open]')) void perform(() => open(id))
      }),
    [],
  )
  async function open(id: string) {
    const current = await request<View>(api + '/' + id)
    if (current.archived) throw Error('请从侧栏恢复已归档项目')
    set(current)
    const saved = readPreference(id)
    reset(current.source.confirmed && saved !== 'source' ? 'plan' : 'source')
    if (
      current.production &&
      current.source.confirmed &&
      current.plan?.confirmed &&
      (saved === 'script' || saved === 'delivery')
    )
      screen(saved)
    savePreference('last-workbench-project', id)
  }
  useEffect(() => {
    void perform(async () => {
      const items = await request<ProjectRow[]>(api)
      list(items)
      const last = items.find((m) => !m.archived && m.id === readPreference('last-workbench-project'))
      try {
        if (last) await open(last.id)
      } finally {
        ready(true)
      }
    })
  }, [])
  useEffect(() => {
    if (p) remember(p)
    else document.title = '新建项目 · 编剧工作台'
  }, [p?.id, p?.serial])
  useEffect(() => {
    async function refreshCloud() {
      const items = await request<ProjectRow[]>(api)
      list(items)
      const latest = items.find((m) => m.id === p?.id)
      if (latest && latest.serial !== p?.serial) {
        if (latest.archived) create()
        else await open(latest.id)
      }
    }
    const pull = () => void perform(refreshCloud)
    window.addEventListener('sync-pulled', pull)
    return () => window.removeEventListener('sync-pulled', pull)
  }, [p?.id, p?.serial])
  const background = projects.some((m) => m.running && m.id !== p?.id)
  useEffect(() => {
    if (!loaded) return
    let live = true
    async function refresh() {
      if (document.hidden) return
      try {
        const items = await request<ProjectRow[]>(api)
        if (live) list(items)
      } catch {
        /* Keep the last successful list until the next refresh. */
      }
    }
    const timer = background ? window.setInterval(refresh, 5000) : undefined
    window.addEventListener('focus', refresh)
    return () => {
      live = false
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [loaded, background, p?.id, p?.serial])
  useEffect(() => {
    if (p) {
      const task = p.production.run
      const prefix = task
        ? task.label + (task.error ? '未完成' : '进行中')
        : p.source.job || p.plan?.job
          ? '修订中'
          : ''
      document.title =
        (prefix ? prefix + ' · ' : '') +
        p.name +
        ' · ' +
        (page === 'script' ? '剧本' : page === 'delivery' ? '交付' : stages[stage]) +
        ' · 编剧工作台'
    }
  }, [p, stage, page])
  const { offline, task, review, waiting } = useProjectPolling(p, stage, page, busy, set, reset, compare)
  const upload = (file: File, name: string) =>
    perform(async () => {
      const r = await fetch('/api/import?name=' + encodeURIComponent(name), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        },
        body: file,
      })
      const v = await r.json()
      if (!r.ok) throw Error(v.error)
      await open(v.id)
    })
  function create() {
    reset('source')
    set(undefined)
    fail('')
    savePreference('last-workbench-project', null)
    if (!p) document.querySelector<HTMLInputElement>('.import input[type=file]')?.click()
  }
  async function manage(item: ProjectRow, change: ProjectChange) {
    working(true)
    try {
      const next = await request<View>(api + '/' + item.id + '/manage', { serial: item.serial, change })
      remember(next)
      if (p?.id === item.id) {
        if (next.archived) create()
        else set(next)
      }
    } finally {
      working(false)
    }
  }
  const desk = useDesk(p, page === 'review' ? stage : page, (next, sameArea) => {
    set((old) => (old?.id === next.id && old.serial <= next.serial ? next : old))
    if (sameArea && next[stage]?.proposal) {
      readPlan(true)
      window.scrollTo(0, 0)
    }
  })
  const [selection, chooseChanges] = useState<number[]>([])
  useEffect(() => {
    chooseChanges([])
  }, [p?.serial, stage, popup?.kind])
  useEffect(() => {
    if (page !== 'review' || !p?.current[stage]) desk.locate('')
  }, [page, stage, p?.id])
  const run = async (op: Operation) => {
    if (!p) return false
    working(true)
    fail('')
    try {
      const next = await request<View>(api + '/' + p.id + '/operate', { ...op, serial: p.serial })
      set(next)
      return true
    } catch (e) {
      fail(e instanceof Error ? e.message : '操作失败')
      return false
    } finally {
      working(false)
    }
  }
  const goPage = (next: 'script' | 'delivery') => {
    leaveReader()
    reset('plan')
    screen(next)
    if (p) savePreference(p.id, next)
  }
  const go = (next: Stage) => {
    leaveReader()
    reset(next)
    if (!p) return
    const saved = positions.current[next]
    if (saved && saved.project === p.id && saved.version === p.current[next]?.id) {
      select(saved.at.group)
      focusOn(saved.at.focus)
      only(saved.at.solo)
      restore(saved.at)
    }
    savePreference(p.id, next)
  }
  return {
    go,
    goPage,
    readPosition,
    leaveReader,
    resume,
    scriptPosition,
    run,
    page,
    screen,
    archive,
    readArchive,
    loaded,
    projects,
    p,
    set,
    stage,
    popup,
    show,
    history,
    inspect,
    origin,
    loadOrigin,
    reviewing,
    readPlan,
    diff,
    compare,
    busy,
    offline,
    error,
    fail,
    directory,
    toggleDirectory,
    searchSlot,
    setSearchSlot,
    solo,
    only,
    group,
    select,
    focus,
    focusOn,
    reset,
    perform,
    open,
    review,
    waiting,
    task,
    upload,
    create,
    manage,
    desk,
    selection,
    chooseChanges,
  }
}
export type ProjectSession = ReturnType<typeof useProjects>
