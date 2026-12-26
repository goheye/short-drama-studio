import type { NameConflict } from '../../../shared/domain/nameConflicts.ts'
export function NameReview({
  issues,
  edit,
  discuss,
}: {
  issues: NameConflict[]
  edit: (id: string) => void
  discuss: (issue: NameConflict) => void
}) {
  return (
    <>
      <h2>名称冲突 · {issues.length} 处</h2>
      <p>
        写作时需要靠名称识别人物和场景。不同对象请按身份或地点区分。同一对象分成多条时，可交给助手整理合并方案，保留各集出场。
      </p>
      {issues.map((issue) => (
        <section key={issue.name} className="nameIssue">
          <h3>
            {issue.name} · {issue.reason}
          </h3>
          {issue.entries.map((r, i) => (
            <div className="flex" key={r.id}>
              <div>
                <b>
                  {r.kind} {i + 1}
                </b>
                　{r.info}
                <small>{r.episodes.join('、') || '暂无关联剧集'}</small>
              </div>
              <button onClick={() => edit(r.id)}>编辑名称</button>
            </div>
          ))}
          <button className="link" onClick={() => discuss(issue)}>
            引用给助手讨论
          </button>
        </section>
      ))}
    </>
  )
}
