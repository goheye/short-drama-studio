import { useEffect, useRef } from 'react'
import { ArrowLeft, CheckCircle2, ImagePlus, MessageSquareText, Sparkles, X } from 'lucide-react'
import type { FeedbackContext } from '../../../shared/contracts/feedback.ts'
import { useFeedback } from './useFeedback.ts'
import './feedback.css'

const pages = {
  home: '新建项目',
  source: '原剧理解',
  plan: '改编设计',
  script: '剧本',
  delivery: '交付',
  settings: '设置',
}

export default function FeedbackDrawer({ context, close }: { context: FeedbackContext; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const f = useFeedback(context)
  const sending = f.busy === 'sending'
  const asking = f.busy === 'asking'
  const chat = f.phase === 'chat'
  const canAsk = !!(f.input.trim() || f.image) && !f.busy
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [f.turns, asking])
  useEffect(() => {
    dialog.current?.querySelector('textarea')?.focus()
  }, [f.phase])
  const location = [
    pages[context.page],
    context.episode && '第 ' + context.episode + ' 集',
    context.failed ? '任务未完成' : context.task ? '任务进行中' : undefined,
    context.confirmed === undefined ? undefined : context.confirmed ? '已确认' : '未确认',
  ]
    .filter(Boolean)
    .join(' · ')
  const attachment = (
    <>
      <input
        ref={picker}
        className="feedbackFile"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="选择反馈截图"
        disabled={!!f.busy}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (file) void f.load(file)
        }}
      />
      {f.image && (
        <div className="feedbackImage">
          <img src={'data:image/jpeg;base64,' + f.image.data} alt="反馈截图" />
          <button className="link" disabled={!!f.busy} onClick={() => f.attach(undefined)}>
            移除截图
          </button>
        </div>
      )}
      <button className="link" disabled={!!f.busy} onClick={() => picker.current?.click()}>
        <ImagePlus />
        {f.busy === 'reading' ? '正在读取…' : f.image ? '更换截图' : '添加截图'}
      </button>
    </>
  )
  return (
    <dialog
      className="feedbackDrawer"
      aria-labelledby="feedbackTitle"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        if (!sending) close()
      }}
      onPaste={(e) => {
        const file = e.clipboardData.files[0]
        if (file && !f.busy && f.phase !== 'done') {
          e.preventDefault()
          void f.load(file)
        }
      }}
    >
      <div className="feedbackHeading">
        <button className="close" aria-label="关闭反馈" disabled={sending} onClick={close}>
          <X />
        </button>
        <h2 id="feedbackTitle">
          <MessageSquareText />
          {chat ? '反馈与帮助' : f.phase === 'preview' ? '确认反馈' : '反馈已提交'}
        </h2>
        {f.phase !== 'done' && <small>打开时的位置 · {location}</small>}
      </div>
      {chat ? (
        <>
          <div ref={log} className="feedbackLog" aria-live="polite">
            {!f.turns.length && (
              <div className="feedbackIntro">
                <h3>{context.failed ? '遇到什么情况了？' : '遇到什么问题了？'}</h3>
                <p>
                  {context.failed
                    ? '已记下任务未完成时的位置。可以说说你看到的情况，也可以只贴一张截图。'
                    : '说说哪里不好用，或粘贴一张截图。可以先问怎么操作，也可以直接反馈给研发。'}
                </p>
              </div>
            )}
            {f.turns.map(({ message, screenshot, reply }, i) => (
              <div key={i}>
                <p className="feedbackMine">
                  {screenshot ? '[截图] ' : ''}
                  {message}
                </p>
                <p className="feedbackReply">{reply.message}</p>
              </div>
            ))}
            {asking && <span role="status">正在查看你的问题…</span>}
          </div>
          <div className="feedbackComposer">
            {f.error && (
              <div className="alert" role="alert">
                {f.error}
              </div>
            )}
            <textarea
              aria-label="反馈内容"
              placeholder={f.turns.length ? '补充一点情况，也可以跳过…' : '描述一下，或直接粘贴截图…'}
              maxLength={4000}
              value={f.input}
              disabled={!!f.busy}
              onChange={(e) => f.write(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void f.ask()
                }
              }}
            />
            {attachment}
            <small>
              「询问助手」会将本次输入、所附截图和页面状态发给 {f.model}
              。直接反馈只取最近一次描述，提交前可修改。请先遮挡截图中的敏感信息。
            </small>
            <div className="feedbackActions">
              <button onClick={() => f.preview()} disabled={!f.canPreview || f.busy === 'reading'}>
                直接反馈
              </button>
              {f.reply?.type === 'ready' && !f.input.trim() && !asking ? (
                <button className="primary" disabled={!!f.busy} onClick={() => f.preview(true)}>
                  查看助手摘要
                </button>
              ) : (
                <button className="primary" disabled={!canAsk} onClick={() => void f.ask()}>
                  <Sparkles />
                  询问助手
                </button>
              )}
            </div>
          </div>
        </>
      ) : f.phase === 'preview' ? (
        <>
          <div className="feedbackPreview">
            <label>
              反馈摘要
              <textarea value={f.summary} disabled={sending} onChange={(e) => f.edit(e.target.value)} />
            </label>
            {f.finalText !== f.summary && (
              <>
                <strong>实际发送的文字</strong>
                <p>{f.finalText}</p>
              </>
            )}
            {f.finalText.length > 4000 && <p className="danger">请将摘要缩短至 4000 字以内。</p>}
            {attachment}
            {f.image && (
              <label className="feedbackCheck">
                <input
                  type="checkbox"
                  checked={f.sendImage}
                  disabled={sending}
                  onChange={(e) => f.selectImage(e.target.checked)}
                />
                随反馈把这张截图发给研发
              </label>
            )}
            {context.task && (
              <label className="feedbackCheck">
                <input
                  type="checkbox"
                  checked={f.diagnostics}
                  disabled={sending}
                  onChange={(e) => f.include(e.target.checked)}
                />
                附上这次任务的诊断信息
              </label>
            )}
            <small>
              研发会收到摘要、打开时的位置、应用版本及你选择的附件，不附带整段对话或完整项目。请检查文字和截图中是否含有密码、密钥或不想分享的内容。
            </small>
            {f.error && (
              <div role="alert" className="alert">
                {f.error}
              </div>
            )}
          </div>
          <div className="feedbackComposer feedbackActions">
            <button disabled={!!f.busy} onClick={f.back}>
              <ArrowLeft />
              返回
            </button>
            <button className="primary" disabled={!!f.busy || !f.canSubmit} onClick={() => void f.submit()}>
              {sending ? '正在提交…' : '提交反馈'}
            </button>
          </div>
        </>
      ) : (
        <div className="feedbackReceipt" role="status">
          <CheckCircle2 />
          <h3>已收到你的反馈</h3>
          <p>谢谢你帮助我们改进编剧工作台。</p>
          <button className="primary" onClick={close}>
            返回工作台
          </button>
        </div>
      )}
    </dialog>
  )
}
