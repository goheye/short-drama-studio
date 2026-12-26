import { app, dialog, type BrowserWindow } from 'electron'
import { dirname, join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { outside, preference } from './locations.ts'
import type { startService } from './service.ts'
export function management(
  root: string,
  library: string,
  service: ReturnType<typeof startService>,
  window: () => BrowserWindow,
  restart: () => void,
) {
  let running = false
  const file = join(root, 'exports.path')
  let downloads = existsSync(file) ? readFileSync(file, 'utf8') : app.getPath('downloads')
  const status = () => ({ library, downloads })
  async function action(key: unknown) {
    if (typeof key !== 'string' || !['backup', 'restore', 'move', 'exports', 'space'].includes(key))
      return { error: '无效操作' }
    if (running) return { error: '正在管理项目库。' }
    running = true
    try {
      let path = ''
      if (key !== 'space') {
        const pick = await dialog.showOpenDialog(
          window(),
          key === 'restore'
            ? {
                title: '选择要恢复的单项目备份',
                properties: ['openFile'],
                filters: [{ name: '工作台备份', extensions: ['zip'] }],
              }
            : {
                title:
                  key === 'move'
                    ? '选择父目录，将创建独立项目库'
                    : key === 'backup'
                      ? '选择备份位置'
                      : '选择默认导出位置',
                properties: ['openDirectory', 'createDirectory'],
              },
        )
        if (pick.canceled || !pick.filePaths.length) return status()
        path = pick.filePaths[0]
        if (key !== 'restore') {
          if (app.isPackaged) outside(dirname(app.getPath('exe')), path)
          outside(library, path)
        }
        if (key === 'exports') {
          preference(root, 'exports', path)
          downloads = path
          return status()
        }
        if (key === 'move' || key === 'restore') {
          const move = key === 'move'
          const result = await dialog.showMessageBox(window(), {
            type: 'question',
            message: move ? '复制并校验全部项目后重启工作台？' : '将备份恢复为独立的本机项目？',
            detail: move
              ? '目标父目录为 ' +
                path +
                '。原库将保留在 ' +
                library +
                '。请先结束讨论，重启后临时对话会丢失。'
              : '只打开来自可信来源的备份。保留原项目，如已启用同步，恢复的项目也会上传。\n' + path,
            buttons: ['取消', move ? '迁移并重启' : '恢复副本'],
            defaultId: 0,
            cancelId: 0,
          })
          if (result.response !== 1) return status()
        }
      }
      const res = await service.request(
        {
          url: 'storage',
          method: 'POST',
          mime: 'application/json',
          data: Buffer.from(JSON.stringify({ action: key, path })),
        },
        new AbortController().signal,
      )
      const result = await res.json()
      if (result.restart) restart()
      return { ...status(), ...result }
    } catch {
      return { error: '请选择安装目录和项目库以外的可写位置。' }
    } finally {
      running = false
    }
  }
  return {
    status,
    action,
    get busy() {
      return running
    },
  }
}
