import { Sparkles, PanelLeft, Columns2, CircleHelp } from 'lucide-react'
import { BookOpen, Check, ClipboardList, History, LockKeyhole, MessageSquarePlus } from 'lucide-react'
import { type Stage, type View } from '../../shared/domain/model.ts'

import type { ProjectSession } from '../features/projects/useProjects.ts'
import type { ReviewModel } from '../features/review/reviewModel.ts'
function measureBar(bar: HTMLDivElement | null) {
  if (!bar) return
  const root = document.documentElement
  const update = () => root.style.setProperty('--bar-height', bar.offsetHeight + 'px')
  const observer = new ResizeObserver(update)
  update()
  observer.observe(bar)
  return () => {
    observer.disconnect()
    root.style.removeProperty('--bar-height')
  }
}

export function WorkBar({ session, model, p }: { session: ProjectSession; model: ReviewModel; p: View }) {
  const {
    goPage,
    go,
    page,
    stage,
    show,
    history,
    origin,
    diff,
    compare,
    busy,
    toggleDirectory,
    solo,
    only,
    desk,
  } = session
  const { current, version, showReview, d, n, plan, canEdit, conflicts, base, status, inPlan } = model
  return (
    <>
      <div className="workBar" ref={measureBar}>
        <header>
          <div className="barRow">
            <div className="projectIdentity">
              <strong className="projectTitle" title={p.name}>
                {p.name}
              </strong>
              <span className="context">{'原剧 ' + p.production.numbers.length + ' 集'}</span>
            </div>
            <nav aria-label="工作阶段">
              {(['source', 'plan', 'script', 'delivery'] as const).map((key, i) => {
                const disabled =
                  i >= 2 ? !p.source.confirmed || !p.plan?.confirmed : key === 'plan' && !p.source.confirmed
                return (
                  <button
                    key={key}
                    disabled={disabled || busy}
                    aria-current={key === (page === 'review' ? stage : page) ? 'page' : undefined}
                    title={disabled ? (i >= 2 ? '请先确认改编蓝本' : '请先确认原剧理解') : ''}
                    onClick={() => (key === 'script' || key === 'delivery' ? goPage(key) : go(key))}
                  >
                    <span className="num">
                      {disabled ? <LockKeyhole /> : p[key as Stage]?.confirmed ? <Check /> : '0' + (i + 1)}
                    </span>
                    {['原剧理解', '改编设计', '剧本', '交付'][i]}
                  </button>
                )
              })}
            </nav>
            <div className="barActions">
              <button onClick={() => show({ kind: 'history' })}>
                <History />
                版本历史
              </button>
              {!desk.open && (
                <button className="aiLaunch" onClick={() => desk.panel(true)}>
                  <Sparkles />
                  编剧助手
                </button>
              )}
            </div>
          </div>
        </header>
        {showReview && !inPlan && (
          <div className="stageTools reviewTools">
            {!diff && (
              <button className="catalog" onClick={() => toggleDirectory(true)}>
                <PanelLeft />
                目录
              </button>
            )}
            {!diff && <div className="searchSlot" ref={session.setSearchSlot} />}
            <h1>
              {plan ? '改编蓝本' : '原剧资料'} V{version.number}
            </h1>
            <span className="tag">{status}</span>
            {!!conflicts.length && (
              <button className="nameWarning" onClick={() => show({ kind: 'names' })}>
                名称冲突 · {conflicts.length}
              </button>
            )}
            {canEdit && (
              <button className="link guidance" aria-label="审阅说明" onClick={() => show({ kind: 'help' })}>
                <CircleHelp />
              </button>
            )}
            <div className="right flex">
              {!!version.parent && (
                <button
                  onClick={() => {
                    if (!diff) session.leaveReader()
                    compare(!diff)
                  }}
                >
                  {diff ? <BookOpen /> : <History />}
                  {diff ? '全部内容' : '本轮变化'}
                </button>
              )}
              {!diff && plan && (history ? origin : base) && (
                <button className="compare" aria-pressed={!solo} onClick={() => only(!solo)}>
                  <Columns2 />
                  对照原剧
                </button>
              )}
              {canEdit && (
                <button className="link" onClick={() => show({ kind: 'note', id: 'all' })}>
                  <MessageSquarePlus />
                  {d.notes.all ? '查看全剧意见' : '全剧意见'}
                </button>
              )}
              {!history && !current.confirmed && (
                <button onClick={() => show({ kind: 'changes' })}>
                  <ClipboardList />
                  修改清单 {n}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  )
}
