import { useEffect, useState } from 'react'
import { FolderClosed } from 'lucide-react'
type Locations = {
  library: string
  downloads: string
  error?: string
  message?: string
  count?: number
  bytes?: number
  temp?: number
}
export function Storage({ lock, dirty }: { dirty: boolean; lock: (v: boolean) => void }) {
  const [data, set] = useState<Locations>(),
    [message, note] = useState('')
  async function request(action?: string) {
    if (action) lock(true)
    note(action ? '正在处理，请勿关闭工作台…' : '')
    try {
      const response = await fetch(
        '/api/storage',
        action
          ? {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ action }),
            }
          : undefined,
      )
      const value: Locations = await response.json()
      if (value.error || !response.ok) throw Error(value.error || '无法读取位置')
      set(value)
      note(value.message || '')
      if (action === 'restore' && value.message) window.dispatchEvent(new Event('sync-pulled'))
    } catch (e) {
      note((e as Error).message)
    } finally {
      if (action) lock(false)
    }
  }
  useEffect(() => {
    if (location.protocol === 'workbench:') void request()
  }, [])
  if (location.protocol !== 'workbench:') return <p>请在独立桌面版中管理存储位置和项目备份。</p>
  return (
    <>
      {data && (
        <>
          <div className="setline">
            <div>
              项目库位置<p className="hintText">{data.library}</p>
            </div>
            <button
              disabled={dirty}
              title={dirty ? '请先保存模型设置' : undefined}
              onClick={() => request('move')}
            >
              <FolderClosed />
              迁移项目库
            </button>
          </div>
          <div className="setline">
            <div>
              默认导出位置<p className="hintText">{data.downloads}</p>
            </div>
            <button onClick={() => request('exports')}>
              <FolderClosed />
              更改位置
            </button>
          </div>
          <div className="setline">
            <div>
              备份与恢复
              <p className="hintText">
                每个项目一份，包含原稿、历史及交付，不包含登录凭据和工作目录。请妥善保管备份。
              </p>
            </div>
            <div className="flex">
              <button onClick={() => request('backup')}>备份全部</button>
              <button onClick={() => request('restore')}>恢复副本</button>
            </div>
          </div>
          <div className="setline">
            <div>
              空间管理
              <p className="hintText">
                {data.bytes === undefined
                  ? '包含归档项目与运行目录。'
                  : data.count +
                    ' 个项目，共 ' +
                    (data.bytes / 1048576).toFixed(1) +
                    ' MB，其中任务工作文件 ' +
                    ((data.temp ?? 0) / 1048576).toFixed(1) +
                    ' MB'}
              </p>
            </div>
            <button onClick={() => request('space')}>统计占用</button>
          </div>
          <small>迁移后保留旧库。本机设置和登录凭据仍由工作台管理，请勿手动删除用户数据目录。</small>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </>
  )
}
