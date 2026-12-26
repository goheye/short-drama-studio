import { useEffect, useRef, useState } from 'react'
import { cleanSummary, type FeedbackContext, type FeedbackReply } from '../../../shared/contracts/feedback.ts'
import { engines, type Settings } from '../../../shared/contracts/settings.ts'
import { picture } from '../../shared/picture.ts'

type Screenshot = Awaited<ReturnType<typeof picture>>
type Turn = { message: string; screenshot: boolean; reply: FeedbackReply }

async function post<T>(action: 'chat' | 'stop' | 'submit', body: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/feedback/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}

export function useFeedback(context: FeedbackContext) {
  const [session] = useState(() => crypto.randomUUID())
  const previous = useRef<{ id: string; body: string }>(undefined)
  const [sendImage, selectImage] = useState(false)
  const [model, setModel] = useState('工作台设置中的模型')
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, write] = useState('')
  const [image, attach] = useState<Screenshot>()
  const [phase, setPhase] = useState<'chat' | 'preview' | 'done'>('chat')
  const [summary, edit] = useState('')
  const [diagnostics, include] = useState(false)
  const [busy, setBusy] = useState<'' | 'reading' | 'asking' | 'sending'>('')
  const [error, fail] = useState('')
  const request = useRef<AbortController | null>(null)
  const started = useRef(false)
  const direct = input.trim() || turns.findLast((turn) => turn.message)?.message || ''
  const lastDraft = useRef<string | undefined>(undefined)
  const reply = turns.at(-1)?.reply
  const finalText = cleanSummary(summary)
  useEffect(() => {
    const active = new AbortController()
    fetch('/api/settings', { signal: active.signal })
      .then(async (r) => {
        if (!r.ok) return
        const settings: Settings = await r.json()
        if (engines[settings.engine])
          setModel(engines[settings.engine] + ' · ' + (settings.model || '跟随内核配置'))
      })
      .catch(() => {})
    return () => {
      active.abort()
      request.current?.abort()
      if (started.current) void post('stop', { session }).catch(() => {})
    }
  }, [session])

  async function load(file: File) {
    if (busy) return
    fail('')
    setBusy('reading')
    try {
      attach(await picture(file))
      selectImage(phase === 'preview')
    } catch (e) {
      fail(e instanceof Error ? e.message : '图片读取失败，请重新选择。')
    } finally {
      setBusy('')
    }
  }

  async function ask() {
    const message = input.trim()
    if (busy || request.current || (!message && !image)) return
    const active = new AbortController()
    request.current = active
    started.current = true
    fail('')
    setBusy('asking')
    try {
      const reply = await post<FeedbackReply>('chat', { session, context, message, image }, active.signal)
      if (active.signal.aborted) return
      if (!reply.message) throw Error()
      setTurns((old) => [...old, { message, screenshot: !!image, reply }])
      write('')
    } catch {
      if (!active.signal.aborted)
        fail(
          image
            ? '暂时无法用这张截图获取帮助。可以移除截图后用文字询问，或带图直接反馈。'
            : '暂时无法获取帮助。可以重试，或直接反馈。',
        )
    } finally {
      if (request.current === active) {
        request.current = null
        setBusy('')
      }
    }
  }

  function preview(suggested = false) {
    if (busy === 'sending' || busy === 'reading') return
    if (request.current) {
      request.current.abort()
      request.current = null
      void post('stop', { session }).catch(() => {})
      setBusy('')
    }
    fail('')
    const draft =
      suggested && reply?.type === 'ready' ? [reply.summary, input.trim()].filter(Boolean).join('\n') : direct
    if (lastDraft.current === draft) {
      setPhase('preview')
      return
    }
    lastDraft.current = draft
    const cleaned = cleanSummary(draft)
    if (cleaned !== draft && draft) fail('已处理可能含有隐私或剧本原文的内容，请核对摘要。')
    if (!cleaned && image) selectImage(true)
    edit(cleaned || (image ? '请查看随附截图' : ''))
    setPhase('preview')
  }

  const canSubmit =
    !!finalText && finalText.length <= 4000 && (finalText !== '请查看随附截图' || !!(image && sendImage))
  async function submit() {
    if (busy || request.current || !canSubmit) return
    const active = new AbortController()
    request.current = active
    setBusy('sending')
    fail('')
    try {
      const payload = {
        context: diagnostics ? context : { ...context, task: undefined },
        summary: finalText,
        category: reply?.type === 'ready' ? reply.category : 'other',
        image: sendImage ? image : undefined,
      }
      const body = JSON.stringify(payload)
      if (previous.current?.body !== body) previous.current = { id: crypto.randomUUID(), body }
      const receipt = await post<{ id: string }>(
        'submit',
        { id: previous.current.id, ...payload },
        AbortSignal.any([active.signal, AbortSignal.timeout(45000)]),
      )
      if (receipt.id !== previous.current.id) throw Error()
      setPhase('done')
    } catch {
      fail('暂未收到提交确认。本次内容已保留，请稍后重试。')
    } finally {
      request.current = null
      setBusy('')
    }
  }
  return {
    input,
    write,
    attach,
    image,
    sendImage,
    selectImage,
    model,
    turns,
    reply,
    phase,
    summary,
    edit,
    diagnostics,
    include,
    busy,
    error,
    finalText,
    canSubmit,
    load,
    ask,
    preview,
    submit,
    canPreview: !!(direct || image),
    back() {
      fail('')
      setPhase('chat')
    },
  }
}
