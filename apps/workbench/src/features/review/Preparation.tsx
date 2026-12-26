import { useEffect, useState } from 'react'
import { ArrowRight, FileText } from 'lucide-react'
import type { View } from '../../../shared/domain/model.ts'
import { ProgressPanel } from '../progress/ProgressPanel.tsx'

import type { Run } from '../../shared/Run.ts'
export function Preparation({
  view,
  run,
  busy,
  plan,
}: {
  view: View
  run: Run
  busy: boolean
  plan: boolean
}) {
  const p = view.production!,
    n = p.numbers.length,
    cut = p.cut
  const [start, setStart] = useState(cut?.start ?? Math.min(45, 61))
  useEffect(() => {
    if (cut) setStart(cut.start)
  }, [cut?.start])
  const blocked = busy || !!(p.run && !p.run.error)
  const reduce = plan && !p.map,
    source = view.current.source
  return (
    <section className="paper pad prep">
      <div className="flex">
        <span className="tag">
          <FileText />
          原剧 {n} 集
        </span>
        {!plan && <small>按原集号保存 · {p.parts} 个原文段落可回查</small>}
      </div>
      {p.run && <ProgressPanel key={p.run.key} data={p} run={run} busy={busy} />}
      {(!p.run || p.run.error) && (
        <>
          <h2>{!plan ? '原稿已导入' : reduce ? '选择连续删除的 ' + (n - 60) + ' 集' : '准备生成改编蓝本'}</h2>
          {!plan ? (
            <p>
              已在本机检查集号和正文。集号连续，每集都有内容。
              <br />
              开始后，Agent
              会将剧本资料发送给已配置的模型服务。工作台会参考原稿标注整理人物和场景，再结合全剧判断谁说了什么、做了什么。
            </p>
          ) : reduce ? (
            <p>保留 60 集，按原顺序重新编号。先分析删减影响，确认后才能开始改编。</p>
          ) : (
            <p>
              以已确认的原剧理解 V{source!.number}{' '}
              为依据，保留人物身份和关键转折，只对需要本土化的细节做调整。你可以逐集对照后再确认。
              {cut && '已确认删去原第 ' + cut.start + '–' + (cut.start + n - 61) + ' 集。'}
            </p>
          )}

          {!reduce ? (
            <button
              className="primary"
              disabled={blocked}
              onClick={() => run({ type: plan ? 'design' : 'understand' })}
            >
              {p.run?.error
                ? plan
                  ? '继续生成改编蓝本'
                  : '继续原剧理解'
                : plan
                  ? '生成改编蓝本'
                  : '开始原剧理解'}
              <ArrowRight />
            </button>
          ) : (
            <>
              {cut && (
                <>
                  <h3>
                    建议删除原第 {cut.start}–{cut.start + n - 61} 集
                  </h3>
                  <p>{cut.reason}</p>
                  <b>删后承接</b>
                  <p>{cut.bridge}</p>
                  {cut.risks.map((r, i) => (
                    <div key={i} className="alert">
                      {r}
                    </div>
                  ))}
                  <details>
                    <summary>回看删除区间和前后集</summary>
                    {source!.items
                      .filter(
                        (e) =>
                          e.group === 'episodes' &&
                          Number(e.id.slice(1)) >= start - 1 &&
                          Number(e.id.slice(1)) <= start + n - 60,
                      )
                      .map((e) => (
                        <p key={e.id}>
                          <b>{e.info}</b>　{e.text}
                        </p>
                      ))}
                  </details>
                </>
              )}
              <div className="flex">
                <button disabled={blocked} onClick={() => run({ type: 'reduce' })}>
                  推荐删集范围
                </button>
                <label>
                  从原第{' '}
                  <input
                    type="number"
                    min={1}
                    max={61}
                    value={start || ''}
                    onChange={(e) => setStart(Number(e.target.value))}
                  />{' '}
                  集起
                </label>
                <button
                  disabled={blocked || !Number.isInteger(start) || start < 1 || start > 61}
                  onClick={() => run({ type: 'reduce', start })}
                >
                  分析指定范围
                </button>
                {cut && (
                  <button
                    className="primary right"
                    disabled={blocked || start !== cut.start || !!p.run}
                    onClick={() => run({ type: 'approve', start })}
                  >
                    确认删集方案
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  )
}
