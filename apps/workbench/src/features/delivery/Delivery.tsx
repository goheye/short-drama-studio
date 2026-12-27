import { Download } from 'lucide-react'
import type { View } from '../../../shared/domain/model.ts'
import { ProgressPanel } from '../progress/ProgressPanel.tsx'

import type { Run } from '../../shared/Run.ts'
export function Delivery({ view, run, busy }: { view: View; run: Run; busy: boolean }) {
  const p = view.production!,
    map = p.map!
  const ready = p.checked && !p.problems?.length && (!p.run || p.run.error)
  return (
    <>
      <div className="stageTools">
        <h1>交付</h1>
        <span className="tag">蓝本 V{view.current.plan!.number}</span>
        <button disabled={busy || !ready} className="primary right" onClick={() => run({ type: 'export' })}>
          <Download />
          生成交付文件
        </button>
      </div>
      {p.run ? (
        <ProgressPanel key={p.run.key} data={p} run={run} busy={busy} />
      ) : (
        !ready && <div className="alert">请完成全部集数写作和集中核对，处理阻断问题后再交付。</div>
      )}
      <div className="deliveryGrid">
        <section className="paper pad prep">
          <h2>交付记录</h2>
          <p>
            {p.editedAfterCheck
              ? '正文有手改，交付采用当前手改稿。'
              : '每次生成会保留一份独立快照。手改正文后请重新生成。'}
          </p>
          <Downloads view={view} />
        </section>
        <section className="paper pad">
          <h2>剧集映射</h2>
          <small>
            原 {map.length} 集 · 保留 {map.filter((m) => m.no).length} 集
          </small>
          <details>
            <summary>查看逐集映射</summary>
            <table>
              <thead>
                <tr>
                  <th>新集号</th>
                  <th>原集号</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {map.map((m) => (
                  <tr key={m.original}>
                    <td>{m.no ?? '—'}</td>
                    <td>{m.original}</td>
                    <td>{m.no ? <span className="tag">保留</span> : '删除'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </section>
      </div>
    </>
  )
}
export function Downloads({ view }: { view: View }) {
  return (
    <>
      {view.production.exports.map((e) => (
        <article className="download" key={e.id}>
          <b>{new Date(e.date).toLocaleString('zh-CN')}</b>　
          <small>
            蓝本 V{view.history.find((h) => h.id === e.plan)?.number}
            {e.plan !== view.plan?.head && ' · 历史交付'}
          </small>
          {['海外版剧本.md', '剧集映射表.xlsx'].map((name, i) => (
            <a key={i} href={'/api/projects/' + view.id + '/exports/' + e.id + '/' + i} download={name}>
              <Download />
              {name}
            </a>
          ))}
        </article>
      ))}
    </>
  )
}
