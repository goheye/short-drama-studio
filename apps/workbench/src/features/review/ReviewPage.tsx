import { ReportFailure } from '../feedback/Feedback.tsx'
import { ProposalText, Approval } from '../assistant/Proposal.tsx'
import { type ReactNode } from 'react'
import { CheckCheck, RotateCcw, ArrowRight } from 'lucide-react'
import { stages, type View } from '../../../shared/domain/model.ts'
import { RevisionStatus } from '../progress/ProgressPanel.tsx'

import { Changes } from './Changes.tsx'
import { Reader } from './Reader.tsx'

import type { ProjectSession } from '../projects/useProjects.ts'
import type { ReviewModel } from './reviewModel.ts'

export function ReviewPage({
  session,
  model,
  p,
  msg,
}: {
  session: ProjectSession
  model: ReviewModel
  p: View
  msg: ReactNode
}) {
  const {
    stage,
    popup,
    show,
    history,
    origin,
    readPlan,
    diff,
    compare,
    busy,
    directory,
    toggleDirectory,
    solo,
    group,
    select,
    focus,
    focusOn,
    waiting,
    task,
    desk,
    goPage,
    go,
  } = session
  const {
    current,
    version,
    showReview,
    d,
    n,
    plan,
    canEdit,
    conflicts,
    title,
    base,
    leaveHistory,
    act,
    blocked,
    personal,
    propose,
    activeProposal,
    inPlan,
  } = model
  return (
    <>
      {showReview && inPlan && activeProposal && (
        <main className="wrap planPage">
          <button className="link" onClick={() => readPlan(false)}>
            ← 返回{stages[stage]}
          </button>
          {msg}
          <Approval
            key={activeProposal.id}
            proposal={activeProposal}
            version={version}
            revision={current.revision ?? 0}
            act={act}
            busy={busy}
          />
        </main>
      )}
      {showReview && !inPlan && (
        <>
          <main className={diff ? 'wrap' : 'reviewPage'}>
            {!popup && msg}
            {task && (
              <div className="notice flex">
                <span>
                  {task.label}
                  {task.error ? '未完成' : '正在后台进行'}
                </span>
                <button
                  className="right"
                  onClick={() =>
                    task.phase === 'write' || task.phase === 'check'
                      ? goPage('script')
                      : go(task.phase === 'understand' ? 'source' : 'plan')
                  }
                >
                  {task.error ? '查看原因' : '查看进度'}
                </button>
              </div>
            )}
            {waiting && !history && <RevisionStatus started={current.submittedAt} count={n} />}
            {current.error && !history && (
              <div className="alert">
                {current.error} <ReportFailure />
              </div>
            )}
            {history && (
              <div className="alert">
                正在查看历史版本，内容只读。<button onClick={leaveHistory}>返回当前版本</button>
              </div>
            )}
            {version.proposal && (
              <details className="paper pad">
                <summary>本版修订方案 · V{version.number}</summary>
                <ProposalText proposal={version.proposal} version={version} />
              </details>
            )}
            {history?.pausedProposal && (
              <details className="paper pad">
                <summary>失效时的待审方案</summary>
                <ProposalText proposal={history.pausedProposal} version={version} />
              </details>
            )}
            {!!history?.paused?.length && (
              <div className="paper pad">
                <Changes title="失效时未提交的意见" data={history.paused} />
              </div>
            )}
            {!history && plan && current.confirmed && !task && !p.production.saved.length && (
              <div className="notice">蓝本已确认。进入剧本页面后，可单独启动正式写作。</div>
            )}
            {!history && !plan && !current.confirmed && p.plan && (
              <div className="alert">原剧重新审阅中，改编设计已暂停。再次确认后可继续。</div>
            )}
            {!history && plan && !current.confirmed && !version.parent && version.linked.length > 0 && (
              <div className="notice">
                <b>{version.linked[0].title}</b>　{version.linked[0].reason}
              </div>
            )}
            {blocked && <h4>待裁决 · {version.issues.length}</h4>}
            {version.issues.map((issue, i) => {
              const id = '!' + i
              return (
                <div className="alert" key={i}>
                  {issue}
                  {d.notes[id] && (
                    <p>
                      <b>你的决定</b>　{d.notes[id]}
                    </p>
                  )}
                  {canEdit && (
                    <div>
                      <button className="link" onClick={() => show({ kind: 'note', id })}>
                        {d.notes[id] ? '修改决定' : '填写决定'}
                      </button>
                      <button
                        className="link"
                        onClick={() => {
                          desk.add(stage, version.id, {
                            key: 'decision:' + id,
                            title: '待裁决问题',
                            before: issue,
                            after: d.notes[id],
                          })
                          if (!desk.input.trim()) desk.type('帮我分析这个待裁决问题，给出建议和影响。')
                        }}
                      >
                        引用给助手讨论
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
            {diff ? (
              <section className="paper pad">
                <h2>本轮变化 · V{version.number}</h2>
                <Changes title="你的修改" data={personal} />
                <Changes title="关联调整" data={version.linked} />
                <Changes title="批注与答复" data={version.answers} />
                <button onClick={() => compare(false)}>
                  查看全部内容 <ArrowRight />
                </button>
              </section>
            ) : (
              <Reader
                solo={solo}
                readPosition={session.readPosition}
                resume={history ? undefined : session.resume}
                directory={directory}
                searchSlot={session.searchSlot}
                openDirectory={() => toggleDirectory(true)}
                closeDirectory={() => toggleDirectory(false)}
                project={p.id}
                act={act}
                key={JSON.stringify([p.id, stage, version.id, !!history])}
                group={group}
                focus={focus}
                onSelect={(r) => {
                  select(r.group)
                  focusOn(r.id)
                }}
                onGroup={(g) => {
                  select(g)
                  focusOn('')
                }}
                version={version}
                draft={d}
                original={plan ? (history ? origin : base) : undefined}
                canEdit={canEdit}
                edit={(row) => show({ kind: 'edit', row })}
                note={(id) => show({ kind: 'note', id })}
              />
            )}
          </main>
          <footer>
            <div className="wrap flex">
              {history ? (
                <button onClick={leaveHistory}>返回当前版本</button>
              ) : (
                <>
                  {canEdit && version.parent && (
                    <button
                      disabled={!!n || !!activeProposal}
                      title={n ? '请先撤销当前草稿或提交修改' : ''}
                      onClick={() => show({ kind: 'back' })}
                    >
                      <RotateCcw />
                      退回上一版
                    </button>
                  )}
                  <small className="save">
                    <CheckCheck />
                    {busy ? '处理中' : waiting ? '修订中' : '已保存到本机'}
                  </small>
                  <div className="flex right">
                    {waiting ? (
                      <button onClick={() => act({ type: 'cancel' })}>取消修订</button>
                    ) : current.confirmed ? (
                      <>
                        <button onClick={() => show({ kind: 'reopen' })}>重新审阅</button>
                        {plan && (
                          <button className="primary" onClick={() => goPage('script')}>
                            进入剧本 <ArrowRight />
                          </button>
                        )}
                        {!plan && (
                          <button className="primary" onClick={() => go('plan')}>
                            查看改编设计 <ArrowRight />
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          className={n ? '' : 'primary'}
                          disabled={busy || !!n || blocked || !!activeProposal || desk.busy}
                          onClick={() => show({ kind: conflicts.length ? 'names' : 'confirm' })}
                        >
                          确认{title}
                        </button>
                        {activeProposal ? (
                          <button
                            className="primary"
                            onClick={() => {
                              readPlan(true)
                              window.scrollTo(0, 0)
                            }}
                          >
                            {activeProposal.revision !== (current.revision ?? 0)
                              ? '草稿已变化 · 查看方案'
                              : '查看待审方案'}
                          </button>
                        ) : (
                          !!n && (
                            <button className="primary" disabled={busy || desk.busy} onClick={propose}>
                              生成修订方案 · {n}
                            </button>
                          )
                        )}
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          </footer>
        </>
      )}
    </>
  )
}
