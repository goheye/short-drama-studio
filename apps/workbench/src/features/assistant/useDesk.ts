import { useEffect, useRef, useState } from 'react'
import { type Engine, type Catalog } from '../../../shared/contracts/settings.ts'
import { stages, type Stage, type View, type Change } from '../../../shared/domain/model.ts'
import { picture } from '../../shared/picture.ts'
type Area = Stage | 'script' | 'delivery'
type Ref = Change & { key: string; version: number; stage: Stage; project: string }
type Selection = { original: string; no: number; revision: number; plan: number }
type Message = {
  image?: boolean
  role: 'user' | 'ai'
  text: string
  refs?: Ref[]
  location?: string
  area: Area
}
type Request = {
  mode: 'chat' | 'proposal' | 'rewrite'
  selection?: Selection
  preview?: (text: string) => void
}
export function useDesk(view: View | undefined, area: Area, onPlan: (v: View, sameArea: boolean) => void) {
  const id = view?.id
  const currentArea = useRef(area)
  currentArea.current = area
  const [open, panel] = useState(false),
    [position, locate] = useState(''),
    [input, type] = useState(''),
    [refs, attach] = useState<Ref[]>([]),
    [log, setLog] = useState<Message[]>([]),
    [busy, setBusy] = useState(false),
    [error, fail] = useState(''),
    [engine, pick] = useState<Engine>(),
    [model, choose] = useState(''),
    [catalog, options] = useState<Catalog>(),
    [detecting, detect] = useState(false)
  const [image, attachPicture] = useState<Awaited<ReturnType<typeof picture>>>()
  const [loadingImage, loading] = useState(false)
  const session = useRef(crypto.randomUUID()),
    active = useRef<AbortController | null>(null),
    continuing = useRef(false)
  const url = '/api/projects/' + id
  const post = (path: string, data: unknown, signal?: AbortSignal) =>
    fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal,
    })
  function terminate() {
    active.current?.abort()
    if (id && (active.current || continuing.current))
      void post(url + '/assistant/stop', { session: session.current }).catch(() => {})
    active.current = null
    continuing.current = false
    session.current = crypto.randomUUID()
  }
  function fresh() {
    terminate()
    setBusy(false)
    setLog([])
    type('')
    attach([])
    attachPicture(undefined)
    loading(false)
    fail('')
  }
  function stop() {
    terminate()
    setBusy(false)
    fail('已停止。下次发送将开始新讨论。')
  }
  useEffect(() => {
    panel(false)
    pick(undefined)
    choose('')
    setLog([])
    type('')
    attach([])
    attachPicture(undefined)
    loading(false)
    fail('')
    setBusy(false)
    if (!id) return
    let live = true
    fetch('/api/settings')
      .then((r) => r.json())
      .then((s) => {
        if (live) {
          pick(s.engine)
          choose(s.model)
        }
      })
      .catch(() => {
        if (live) fail('无法读取内核设置')
      })
    return () => {
      live = false
      terminate()
    }
  }, [id])
  useEffect(() => {
    if (!open || !engine) return
    let live = true
    detect(true)
    options(undefined)
    post('/api/catalog', { engine, model })
      .then(async (r) => {
        if (!r.ok) throw Error()
        const s = await r.json()
        if (live) options(s)
      })
      .catch(() => {})
      .finally(() => {
        if (live) detect(false)
      })
    return () => {
      live = false
    }
  }, [engine, open, id])
  function add(stage: Stage, version: number, ...values: Change[]) {
    if (!id) return
    attach((prev) => {
      const list = [
        ...prev,
        ...values.map(({ key, title, before, after, reason }) => ({
          project: id,
          stage,
          version,
          key: key || title,
          title,
          before,
          after: [after, reason].filter(Boolean).join('\n'),
        })),
      ]
      return [...new Map(list.map((r) => [r.stage + '-' + r.version + '-' + r.key, r])).values()]
    })
    panel(true)
  }
  async function upload(files: FileList) {
    if (busy || loadingImage) return
    if (files.length !== 1 || image) {
      fail('每条消息可添加一张图片，请先移除已有图片。')
      return
    }
    const token = session.current
    fail('')
    loading(true)
    try {
      const screenshot = await picture(files[0])
      if (token === session.current) attachPicture(screenshot)
    } catch (e) {
      if (token === session.current) fail(e instanceof Error ? e.message : '图片读取失败')
    } finally {
      if (token === session.current) loading(false)
    }
  }
  function askAbout(question: string) {
    panel(true)
    type((old) => [old.trim(), question].filter(Boolean).join('\n'))
  }
  const location =
    (area === 'script' ? '剧本' : area === 'delivery' ? '交付' : stages[area]) +
    (position ? ' · ' + position : '')
  async function send({ mode, selection, preview }: Request) {
    if (!id || !view || active.current) return
    panel(true)
    if (!engine) {
      fail('等待内核设置就绪后重试')
      return
    }
    const ctl = new AbortController()
    active.current = ctl
    setBusy(true)
    fail('')
    const message =
      mode === 'chat'
        ? input.trim() || '请帮我看看这张图片。'
        : mode === 'rewrite'
          ? input.trim() || '让这段话更自然'
          : '汇总本阶段已发送的讨论与全部草稿，生成修订方案。'
    const entry: Message = {
      role: 'user',
      image: mode === 'chat' && !!image,
      text: message,
      location,
      refs,
      area,
    }
    const sent = [...log, entry]
    setLog(sent)
    if (mode !== 'proposal') type('')
    attach([])
    let answer = ''
    const update = (text: string) => setLog([...sent, { role: 'ai', text, area }])
    try {
      const response = await post(
        url + '/assistant',
        {
          session: session.current,
          serial: view.serial,
          stage: area,
          position,
          mode,
          engine,
          model,
          message,
          image: mode === 'chat' ? image : undefined,
          refs,
          continuing: continuing.current,
          selection,
        },
        ctl.signal,
      )
      if (!response.ok || !response.body) throw Error((await response.json()).error || '请求未完成')
      let buffer = ''
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) throw Error('回复中断，请重试。')
        buffer += chunk.value
        const lines = buffer.split('\n')
        buffer = lines.pop()!
        for (const line of lines) {
          if (ctl.signal.aborted) return
          const e = JSON.parse(line)
          if (e.error) throw Error(e.error)
          if (e.delta) {
            answer += e.delta
            update(answer)
          }
          if (e.done) {
            continuing.current = true
            if (mode === 'chat') attachPicture(undefined)
            if (e.proposal) {
              const res = await fetch(url, { signal: ctl.signal })
              if (!res.ok) throw Error('方案已保存，请刷新查看')
              const latest = await res.json()
              if (!ctl.signal.aborted) {
                update('已整理修订方案，批准前不会更改正式内容。')
                onPlan(latest, currentArea.current === area)
                if (currentArea.current !== area) update('已保存，请返回对应阶段查看待审方案。')
                if (innerWidth < 980) panel(false)
              }
            } else if (e.replacement) {
              preview?.(e.replacement)
              update('建议已放在原文旁，请核对后决定是否接受。')
              if (innerWidth < 980) panel(false)
            } else if (e.answer) update(e.answer)
            return
          }
        }
      }
    } catch (e) {
      if (!ctl.signal.aborted) {
        fail(e instanceof Error ? e.message : '连接失败')
        attach(refs)
        if (mode === 'chat') {
          type(input)
          setLog(log)
        }
      }
    } finally {
      if (active.current === ctl) {
        setBusy(false)
        active.current = null
      }
    }
  }
  return {
    open,
    panel,
    position,
    locate,
    input,
    image,
    upload,
    attachPicture,
    loadingImage,
    type,
    refs,
    attach,
    log,
    busy,
    error,
    engine,
    model,
    catalog,
    detecting,
    fresh,
    stop,
    send,
    add,
    askAbout,
    location,
    area,
    select: (e: Engine, m: string) => {
      fresh()
      pick(e)
      choose(m)
    },
  }
}
export type Desk = ReturnType<typeof useDesk>
