import { FeedbackProvider } from '../features/feedback/Feedback.tsx'
import { Assistant } from '../features/assistant/Assistant.tsx'
import { Workspace } from './Workspace.tsx'
import { createRoot } from 'react-dom/client'
import { type ReactNode } from 'react'

import { Lobby } from '../features/projects/Lobby.tsx'
import { Preparation } from '../features/review/Preparation.tsx'
import { Script } from '../features/production/Script.tsx'
import { Delivery } from '../features/delivery/Delivery.tsx'
import '../shared/appearance/tokens.css'
import './style.css'
import '../features/review/review.css'
import './stages.css'
import '../features/production/manuscript.css'

import { useProjects } from '../features/projects/useProjects.ts'
import { reviewModel } from '../features/review/reviewModel.ts'
import { WorkBar } from './WorkBar.tsx'
import { ReviewPage } from '../features/review/ReviewPage.tsx'
import { ReviewDialogs } from '../features/review/ReviewDialogs.tsx'
function App() {
  const session = useProjects()
  const {
    goPage,
    go,
    run,
    page,
    archive,
    loaded,
    projects,
    p,
    stage,
    popup,
    busy,
    offline,
    error,
    perform,
    open,
    waiting,
    task,
    upload,
    create,
    manage,
    desk,
  } = session
  const layout = (content: ReactNode) => (
    <FeedbackProvider
      context={{
        page: !p ? 'home' : page === 'review' ? stage : page,
        confirmed: page === 'review' ? p?.[stage]?.confirmed : undefined,
        task: task?.key ?? waiting,
        failed: task ? !!task.error : p?.[stage]?.error ? true : undefined,
      }}
    >
      <Workspace
        assistantOpen={!!p && desk.open}
        items={projects}
        current={p?.id}
        busy={busy}
        open={(id) => perform(() => open(id))}
        create={create}
        manage={manage}
      >
        {content}
      </Workspace>
    </FeedbackProvider>
  )
  if (!p && loaded) return layout(<Lobby error={error} busy={busy} upload={upload} />)
  if (!p)
    return (
      <div className="boot">
        {error || '正在打开工作台…'}
        {error && <button onClick={() => location.reload()}>重试</button>}
      </div>
    )

  const model = reviewModel(session, p)
  const { showReview, n, plan, canEdit } = model
  const msg = error && (
    <div role="alert" className="alert">
      {error} <button onClick={() => location.reload()}>刷新</button>
    </div>
  )
  return layout(
    <Assistant desk={desk} count={n} editable={canEdit && showReview}>
      <WorkBar session={session} model={model} p={p} />
      {offline && (offline === task?.key || offline === waiting) && (
        <div className="wrap">
          <div className="alert" role="alert">
            暂时无法读取最新进度，当前显示上次结果。工作台会自动重试，无需重新提交。
          </div>
        </div>
      )}
      {!showReview && (
        <main className={page === 'review' ? 'wrap' : 'stagePage'}>
          {!popup && msg}
          {archive && (
            <div className="alert">
              历史稿只读，不会用于当前交付。{' '}
              <button onClick={() => go(p.source.confirmed ? 'plan' : 'source')}>返回当前项目</button>
            </div>
          )}
          {page === 'script' ? (
            <Script
              key={p.id + (archive?.id ?? p.plan!.head)}
              position={session.scriptPosition}
              archived={!!archive}
              view={p}
              plan={archive ?? p.current.plan!}
              run={run}
              error={error}
              busy={busy}
              deliver={() => goPage('delivery')}
            />
          ) : page === 'delivery' ? (
            <Delivery view={p} run={run} busy={busy} />
          ) : (
            <Preparation key={p.id + stage} view={p} run={run} busy={busy} plan={plan} />
          )}
        </main>
      )}

      <ReviewPage session={session} model={model} p={p} msg={msg} />
      <ReviewDialogs session={session} model={model} p={p} msg={msg} />
    </Assistant>,
  )
}
createRoot(document.getElementById('root')!).render(<App />)
