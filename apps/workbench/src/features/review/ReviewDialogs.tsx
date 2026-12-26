import { NameReview } from './NameReview.tsx'
import { type ReactNode } from 'react'
import {
  question,
  preview,
  stages,
  type Action,
  type Version,
  type View,
} from '../../../shared/domain/model.ts'
import { engines } from '../../../shared/contracts/settings.ts'

import { Dialog } from '../../shared/Dialog.tsx'
import { Changes } from './Changes.tsx'
import { Editor } from './Editor.tsx'
import { Downloads } from '../delivery/Delivery.tsx'
import { request } from '../projects/api.ts'

import type { ProjectSession } from '../projects/useProjects.ts'
import type { ReviewModel } from './reviewModel.ts'

export function ReviewDialogs({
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
    screen,
    readArchive,
    stage,
    popup,
    show,
    inspect,
    loadOrigin,
    busy,
    reset,
    perform,
    waiting,
    desk,
    selection,
    chooseChanges,
  } = session
  const { version, d, n, plan, conflicts, url, close, act, human, submitTitle, changes, propose } = model
  return (
    <>
      {popup?.kind === 'help' && (
        <Dialog close={close}>
          <h2>审阅说明</h2>
          <p>
            {plan
              ? '在这里决定怎么改。直接编辑具体内容，或引用给助手讨论。批准方案后才统一修订。'
              : '先核对原剧的人物、场景和剧情。识别有误可编辑或写分类意见，想换场景、改剧情请留到下一步「改编设计」。'}
          </p>
        </Dialog>
      )}
      {popup && popup.kind !== 'help' && (
        <Dialog close={close} busy={busy}>
          {msg}
          {popup.kind === 'names' ? (
            <NameReview
              issues={conflicts}
              edit={(id) => {
                const row = preview(version, d).find((r) => r.id === id)
                if (row) show({ kind: 'edit', row })
              }}
              discuss={(issue) => {
                desk.add(stage, version.id, {
                  key: 'conflict:' + issue.entries[0].id,
                  title: '名称冲突 · ' + issue.name,
                  after:
                    issue.reason +
                    '。' +
                    issue.entries.map((r) => [r.kind, r.info, ...r.episodes].join(' ')).join('；'),
                })
                if (!desk.input.trim())
                  desk.type('请核对「' + issue.name + '」的名称冲突，建议如何处理并保留各集出场关系。')
                close()
              }}
            />
          ) : popup.kind === 'history' ? (
            <>
              <h2>版本历史</h2>
              <p>选择已保存的版本查看完整内容。</p>
              {!!p.production.executions?.length && (
                <details className="executionHistory" open>
                  <summary>生成来源</summary>
                  {p.production.executions
                    .slice()
                    .reverse()
                    .map((e, i) => (
                      <p key={i}>
                        {e.phase === 'write'
                          ? '正式写作'
                          : e.phase === 'understand'
                            ? '原剧理解'
                            : e.phase === 'design'
                              ? '改编设计'
                              : e.phase}
                        {' · '}
                        {e.runtime ??
                          `${engines[e.engine]} · ${e.model || '跟随内核配置'}${e.effort ? ' · ' + e.effort : ''}`}
                        {' · '}
                        {new Date(e.finished).toLocaleString('zh-CN')}
                      </p>
                    ))}
                </details>
              )}
              {p.production.archived?.map((a) => (
                <button
                  key={a.plan}
                  className="projectRow"
                  onClick={() =>
                    perform(async () => {
                      const v = await request<Version>(url + '/' + a.plan)
                      reset('plan')
                      readArchive(v)
                      screen('script')
                    })
                  }
                >
                  历史成稿 · 蓝本 V{p.history.find((h) => h.id === a.plan)?.number} · {a.saved.length} 集
                </button>
              ))}
              <Downloads view={p} />
              {p.history.map((h) => (
                <button
                  className="projectRow"
                  key={h.id}
                  onClick={() =>
                    perform(async () => {
                      const v = await request<Version>(url + '/' + h.id)
                      const src = v.source ? await request<Version>(url + '/' + v.source) : undefined
                      reset(h.stage)
                      inspect(v)
                      loadOrigin(src)
                    })
                  }
                >
                  {stages[h.stage]} V{h.number} {h.id === p[h.stage]?.head && ' · 当前'}
                  <small className="right">{new Date(h.date).toLocaleString('zh-CN')}</small>
                </button>
              ))}
            </>
          ) : popup.kind === 'changes' ? (
            <>
              <h2>修改清单 · {n}</h2>
              <p>
                {n
                  ? '勾选只用于讨论。生成方案会纳入本轮全部修改。'
                  : '当前没有修改。可以编辑条目，或写分类意见。'}
              </p>
              <Changes
                data={changes}
                select={{
                  selection,
                  toggle: (i) =>
                    chooseChanges((old) => (old.includes(i) ? old.filter((x) => x !== i) : [...old, i])),
                }}
                undo={(i) => {
                  const options: Action[] = [
                    ...Object.keys(d.edits).map((id) => ({ type: 'undo' as const, id })),
                    ...Object.keys(d.threadEdits ?? {}).map((k) => ({
                      type: 'thread' as const,
                      index: Number(k),
                      text: '',
                    })),
                    ...Object.keys(d.notes).map((id) => ({ type: 'undoNote' as const, id })),
                  ]
                  void act(options[i])
                }}
              />
              {!!n && (
                <div className="flex">
                  <button
                    disabled={!selection.length}
                    onClick={() => {
                      desk.add(stage, version.id, ...selection.map((i) => changes[i]))
                      close()
                    }}
                  >
                    添加所选到会话 · {selection.length}
                  </button>
                  <button
                    className="primary right"
                    disabled={desk.busy || busy || !!waiting}
                    onClick={propose}
                  >
                    用全部 {n} 项生成方案
                  </button>
                </div>
              )}
            </>
          ) : popup.kind === 'edit' ? (
            <Editor
              entries={preview(version, d)}
              row={popup.row}
              exists={preview(version, d).some((r) => r.id === popup.row.id)}
              save={act}
            />
          ) : popup.kind === 'note' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const value = String(new FormData(e.currentTarget).get('value'))
                const quote = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('name') === 'quote'
                void act({ type: 'note', id: popup.id, value }, () => {
                  if (quote && value.trim())
                    desk.add(stage, version.id, {
                      key: popup.id,
                      title: human(popup.id) + '意见',
                      after: value,
                    })
                })
              }}
            >
              <h2>{question(version, popup.id) ? '编剧决定' : human(popup.id) + '意见'}</h2>
              {question(version, popup.id) && <p>{question(version, popup.id)}</p>}
              <label>
                审阅意见
                <textarea
                  name="value"
                  maxLength={4000}
                  defaultValue={d.notes[popup.id]}
                  placeholder={
                    question(version, popup.id)
                      ? '说明采用的处理方式。决定随本轮草稿一起提交。'
                      : popup.id === 'all'
                        ? plan
                          ? '写下适用于全剧的改编要求，例如哪些情节需要规避。'
                          : '写下整部原剧中需要核实的关系或剧情。'
                        : plan
                          ? '例如，把这里改成精神病院，保留两人相遇的原因。'
                          : '写下需要核对的内容，清空后保存可移除批注。'
                  }
                />
              </label>
              <button className="primary">保存到草稿</button>{' '}
              {!question(version, popup.id) && <button name="quote">保存并添加到会话</button>}
            </form>
          ) : (
            <>
              <h2>{submitTitle}？</h2>
              <p>
                {popup.kind === 'confirm'
                  ? plan
                    ? '确认后将锁定蓝本。正式写作需要你单独启动。'
                    : '将以这份原剧理解进行改编。新版本会使之前的蓝本和成稿转为历史记录。'
                  : popup.kind === 'back'
                    ? '恢复上次提交前的版本、修改和批注。当前版本仍可在历史中查看。'
                    : '解除当前确认，暂停后续阶段。未更改内容时可重新确认恢复。'}
              </p>
              <button
                className="primary"
                onClick={() => act({ type: popup.kind as 'confirm' | 'back' | 'reopen' })}
              >
                {submitTitle}
              </button>
            </>
          )}
        </Dialog>
      )}
    </>
  )
}
