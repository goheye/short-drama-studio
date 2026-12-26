import { lazy, Suspense, createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { ImagePlus, ArrowUp, PanelRightClose, Plus, Sparkles, Square, X } from 'lucide-react'
import { engines, type Engine } from '../../../shared/contracts/settings.ts'
import { stages } from '../../../shared/domain/model.ts'
import './assistant.css'

const Reply = lazy(() => import('./Reply.tsx'))

import type { Desk } from './useDesk.ts'
const Context = createContext<Desk | null>(null)
export const useAssistant = () => useContext(Context)!
export function Assistant({
  desk: a,
  editable,
  count,
  children,
}: {
  desk: Desk
  editable: boolean
  count: number
  children: ReactNode
}) {
  const picker = useRef<HTMLInputElement>(null)
  const bottom = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (a.open && bottom.current?.parentElement) {
      const el = bottom.current.parentElement
      el.scrollTop = el.scrollHeight
    }
  }, [a.log, a.busy, a.open, a.error])
  return (
    <Context.Provider value={a}>
      {children}
      {a.open && (
        <>
          <button className="aiShade" aria-label="返回阅读" onClick={() => a.panel(false)} />
          <section className="aiDesk" aria-label="编剧助手">
            <div className="flex aiHead">
              <Sparkles />
              <h2>编剧助手</h2>
              <button className="link right" title="新讨论" onClick={a.fresh}>
                <Plus />
              </button>
              <button className="link" title="收起助手" onClick={() => a.panel(false)}>
                <PanelRightClose />
              </button>
            </div>
            <div className="aiConfig">
              <div title={a.location}>正在看 · {a.location}</div>
              <div className="flex">
                <select
                  aria-label="讨论内核"
                  disabled={a.busy || !a.engine}
                  value={a.engine ?? ''}
                  onChange={(e) => a.select(e.target.value as Engine, '')}
                >
                  {Object.entries(engines).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="讨论模型"
                  disabled={a.busy || !a.engine}
                  value={a.model}
                  onChange={(e) => a.select(a.engine!, e.target.value)}
                >
                  <option value="">跟随内核配置</option>
                  {a.model && !a.catalog?.models.some((x) => x.id === a.model) && (
                    <option value={a.model}>{a.model}</option>
                  )}
                  {a.catalog?.models.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.group ? x.group + ' · ' : ''}
                      {x.name}
                    </option>
                  ))}
                </select>
              </div>
              <small>
                {a.detecting ? '正在读取可选模型…' : !a.catalog ? '模型列表暂不可用 · ' : ''}
                切换配置会新开讨论
              </small>
            </div>
            <div className="aiFeed">
              {!a.log.length && (
                <div className="aiStart">
                  <Sparkles />
                  <h2>
                    {a.area === 'source'
                      ? '一起核对原剧'
                      : a.area === 'plan'
                        ? '想怎么改这段故事？'
                        : a.area === 'script'
                          ? '想试试另一种说法？'
                          : '核对交付内容'}
                  </h2>
                  <p>可以引用正在看的内容，或直接说出想法。讨论不会改动正式内容。</p>
                  {(a.area === 'source'
                    ? ['这段剧情的前因后果讲得通吗？', '哪些人物关系值得再核对？']
                    : a.area === 'plan'
                      ? ['保留故事内核，给我两个本土化方向。', '这样改会影响后面哪些集？']
                      : a.area === 'script'
                        ? ['这段对白听起来自然吗？']
                        : ['请说明交付集号与原集号的对应关系。']
                  ).map((t) => (
                    <button key={t} onClick={() => a.type(t)}>
                      {t}
                      <ArrowUp />
                    </button>
                  ))}
                </div>
              )}
              {a.log.map((m, i) => (
                <div className={'aiMsg ' + m.role} key={i}>
                  <small>{m.location || '编剧助手'}</small>
                  {m.refs?.map((r, k) => (
                    <details key={k}>
                      <summary>{r.title}</summary>
                      {[r.before, r.after].filter(Boolean).join(' → ')}
                    </details>
                  ))}
                  {m.image && <small>已附图片</small>}
                  {m.role === 'ai' ? (
                    <Suspense fallback={m.text}>
                      <Reply text={m.text} />
                    </Suspense>
                  ) : (
                    m.text
                  )}
                </div>
              ))}
              {a.error && (
                <p className="alert" role="alert">
                  {a.error}
                </p>
              )}
              {a.busy ? (
                <p>正在处理…</p>
              ) : (
                editable &&
                a.log.some((m) => m.area === a.area) && (
                  <>
                    <small>汇总本阶段讨论和全部 {count} 项修改，不含未发送的输入。</small>
                    <button className="aiGo" onClick={() => a.send({ mode: 'proposal' })}>
                      生成修订方案
                    </button>
                  </>
                )
              )}
              <div ref={bottom} />
            </div>
            <div
              className="aiFoot"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                void a.upload(e.dataTransfer.files)
              }}
            >
              <div className="aiRefs">
                {a.refs.map((r, i) => (
                  <div key={i}>
                    <details>
                      <summary>{r.title}</summary>
                      <small>
                        {stages[r.stage]} · 版本 ID {r.version}
                      </small>
                      <p>{[r.before, r.after].filter(Boolean).join(' → ')}</p>
                    </details>
                    <button
                      className="link"
                      title="移除引用"
                      onClick={() => a.attach(a.refs.filter((x) => x !== r))}
                    >
                      <X />
                    </button>
                  </div>
                ))}
              </div>
              {a.image && (
                <div className="flex picture">
                  <img src={'data:image/jpeg;base64,' + a.image.data} alt="待发送图片" />
                  <small>发送给当前模型</small>
                  <button
                    className="link"
                    disabled={a.busy}
                    title="移除图片"
                    onClick={() => a.attachPicture(undefined)}
                  >
                    <X />
                  </button>
                </div>
              )}
              <textarea
                onPaste={(e) => {
                  if (e.clipboardData.files.length) {
                    e.preventDefault()
                    void a.upload(e.clipboardData.files)
                  }
                }}
                disabled={a.busy}
                value={a.input}
                rows={3}
                placeholder="说说你的想法，或引用内容…"
                onChange={(e) => a.type(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    if (!a.loadingImage && (a.input.trim() || a.image)) void a.send({ mode: 'chat' })
                  }
                }}
              />
              <div className="flex">
                <input
                  hidden
                  type="file"
                  ref={picker}
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    if (e.target.files?.length) void a.upload(e.target.files)
                    e.target.value = ''
                  }}
                />
                <button
                  className="link"
                  title="添加图片"
                  disabled={a.busy || a.loadingImage || !!a.image}
                  onClick={() => picker.current?.click()}
                >
                  <ImagePlus />
                </button>
                <small>{a.loadingImage ? '读取图片中…' : '对话不随项目保存'}</small>
                {a.busy ? (
                  <button className="right" onClick={a.stop}>
                    <Square />
                    停止
                  </button>
                ) : (
                  <button
                    className="right aiGo"
                    disabled={a.loadingImage || (!a.input.trim() && !a.image)}
                    onClick={() => a.send({ mode: 'chat' })}
                  >
                    <ArrowUp />
                    发送
                  </button>
                )}
              </div>
            </div>
          </section>
        </>
      )}
    </Context.Provider>
  )
}
