import { useEffect, useState } from 'react'
import type { Stage, Production, View } from '../../../shared/domain/model.ts'
import { api, request } from './api.ts'

export function useProjectPolling(
  p: View | undefined,
  stage: Stage,
  page: 'review' | 'script' | 'delivery',
  busy: boolean,
  set: (next: View) => void,
  reset: (stage: Stage) => void,
  compare: (show: boolean) => void,
) {
  const [offline, setOffline] = useState('')
  const review = p?.[stage]
  const waiting = review?.job
  useEffect(() => {
    if (!p || !waiting || busy) return
    let active = true
    async function poll() {
      try {
        const v = await request<View>(api + '/' + p!.id)
        if (!active) return
        setOffline('')
        if (v[stage]?.job === waiting) {
          timer = window.setTimeout(poll, 400)
          return
        }
        set(v)
        if (v[stage]?.head !== review?.head) {
          compare(true)
          window.scrollTo(0, 0)
        }
        if (!v.source.confirmed && stage === 'plan') reset('source')
      } catch {
        if (active) {
          setOffline(waiting!)
          timer = window.setTimeout(poll, 3000)
        }
      }
    }
    let timer = window.setTimeout(poll, 220)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [p, stage, waiting, busy])
  const task = p?.production?.run
  useEffect(() => {
    if (!p || !task || task.error || busy) return
    let live = true
    const url = api + '/' + p.id
    const poll = async () => {
      try {
        const status = await request<{ serial: number; production: Production }>(url + '/status')
        if (!live) return
        setOffline('')
        if (status.serial !== p.serial || status.production.run?.key !== task.key) {
          const next = await request<View>(url)
          if (live) {
            set(next)
            if (!next.source.confirmed && stage === 'plan') reset('source')
            else if (!next.plan?.confirmed && page !== 'review') reset('plan')
          }
        } else if (live) set({ ...p, production: status.production })
      } catch {
        if (live) {
          setOffline(task.key)
          timer = window.setTimeout(poll, 3000)
        }
      }
    }
    let timer = window.setTimeout(poll, 1000)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [p, stage, task, busy])
  return { offline, task, review, waiting }
}
