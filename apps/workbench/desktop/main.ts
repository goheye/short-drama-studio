import {
  app,
  ipcMain,
  BrowserWindow,
  Menu,
  Notification,
  Tray,
  dialog,
  protocol,
  screen,
  session,
  nativeImage,
} from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { activeLibrary, InitialLocationError } from './locations.ts'
import { management } from './management.ts'
import { extname, join, dirname } from 'node:path'
import { startService } from './service.ts'
import { createUpdates } from './updates.ts'
const scheme = 'workbench'
protocol.registerSchemesAsPrivileged([
  { scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
])
const root = app.getPath('userData')
const state = join(root, 'window.json')
let win: BrowserWindow,
  tray: Tray,
  exiting = false,
  requested = false
function show() {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}
function bounds() {
  try {
    const b = JSON.parse(readFileSync(state, 'utf8'))
    const { x, y, width, height } = b
    if (
      [x, y, width, height].every(Number.isSafeInteger) &&
      screen
        .getAllDisplays()
        .some(
          ({ workArea: r }) =>
            x >= r.x && y >= r.y && x + width <= r.x + r.width && y + height <= r.y + r.height,
        )
    )
      return { x, y, width, height }
  } catch {}
  return { width: 1360, height: 880 }
}
async function boot() {
  const renderer = join(import.meta.dirname, '../renderer')
  const icon = nativeImage.createFromPath(join(renderer, 'icon.png'))
  const device = join(root, 'library')
  mkdirSync(device, { recursive: true })
  const install =
    app.isPackaged && process.platform === 'win32' && !app.commandLine.hasSwitch('user-data-dir')
      ? dirname(app.getPath('exe'))
      : undefined
  let data: string, retry: string | undefined
  while (true) {
    try {
      data = activeLibrary(root, install, retry)
      break
    } catch (error) {
      if (!(error instanceof InitialLocationError)) throw error
      const result = await dialog.showMessageBox({
        type: 'warning',
        message: error.message,
        buttons: ['重新选择', '退出'],
        cancelId: 1,
      })
      if (result.response === 1) {
        app.quit()
        return
      }
      const pick = await dialog.showOpenDialog({
        title: '选择父目录，将新建工作台项目库',
        properties: ['openDirectory', 'createDirectory'],
      })
      if (pick.canceled) {
        app.quit()
        return
      }
      retry = pick.filePaths[0]
    }
  }
  const service = startService(
    app.isPackaged ? join(process.resourcesPath, 'service') : join(import.meta.dirname, '../service'),
    data,
    (id) => {
      if (!win || win.isFocused() || !Notification.isSupported()) return
      const n = new Notification({ title: '编剧工作台', body: '后台任务已结束，点击查看项目。', icon })
      n.on('click', () => {
        show()
        win.webContents.send('open-project', id)
      })
      n.show()
    },
    () => {
      dialog.showErrorBox('工作台已停止', '业务进程异常退出，请重新打开工作台。')
      app.exit(1)
    },
    device,
  )
  await service.ready
  const storage = management(
    root,
    data,
    service,
    () => win,
    () => {
      exiting = true
      updates.stop()
      app.relaunch()
      app.quit()
    },
  )
  const updates = createUpdates(
    root,
    () => (storage.busy ? '正在管理项目库' : service.busy),
    () => quit(true),
  )
  async function quit(install = false) {
    if (requested) return
    requested = true
    const error = storage.busy
      ? '正在管理项目库。'
      : updates.downloading
        ? '正在下载更新。'
        : await service.exit()
    if (error) {
      requested = false
      show()
      await dialog.showMessageBox(win, { message: error })
      return
    }
    exiting = true
    updates.stop()
    if (install) {
      updates.install(() => {
        dialog.showErrorBox('更新未完成', '工作台将退出。请重新打开工作台检查版本，必要时重新运行安装包。')
        app.exit(1)
      })
    } else app.quit()
  }
  app.on('before-quit', (e) => {
    if (!exiting) {
      e.preventDefault()
      void quit()
    }
  })
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((_, permission, cb) => cb(permission === 'clipboard-sanitized-write'))
  ses.setPermissionCheckHandler((_, permission) => permission === 'clipboard-sanitized-write')
  ses.on('will-download', (_, item) =>
    item.setSaveDialogOptions({ defaultPath: join(storage.status().downloads, item.getFilename()) }),
  )
  protocol.handle(scheme, async (req) => {
    try {
      const url = new URL(req.url)
      const path = url.pathname
      if (url.host !== 'local') return new Response(null, { status: 403 })
      if (path.startsWith('/api/')) {
        if (!['POST', 'GET'].includes(req.method) || Number(req.headers.get('content-length')) > 16000000)
          return new Response(null, { status: 400 })
        if (path === '/api/storage') {
          if (req.method === 'GET') return Response.json(storage.status())
          if (requested || updates.downloading || req.headers.get('content-type') !== 'application/json')
            return Response.json({ error: '请等待更新结束。' }, { status: 409 })
          return Response.json(await storage.action((await req.json()).action))
        }
        if (path === '/api/updates')
          return Response.json(
            req.method === 'GET' ? updates.status() : await updates.action(await req.json()),
          )
        const data = new Uint8Array(await req.arrayBuffer())
        if (data.length > 16000000) return Response.json({ error: '文件超过 16 MB' }, { status: 413 })
        return service.request(
          {
            url: path + url.search,
            method: req.method === 'POST' ? 'POST' : 'GET',
            mime: req.headers.get('content-type') || '',
            data,
          },
          req.signal,
        )
      }
      if (!/^\/(?:index\.html|theme\.js|favicon\.ico|assets\/[\w.-]+)?$/.test(path))
        return new Response(null, { status: 404 })
      const mime: Record<string, string> = {
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.ico': 'image/x-icon',
        '.svg': 'image/svg+xml',
      }
      return new Response(await readFile(join(renderer, path === '/' ? 'index.html' : path)), {
        headers: {
          'Content-Type': mime[extname(path)] || 'text/html; charset=utf-8',
          'Content-Security-Policy':
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; frame-src 'none'; base-uri 'none'",
        },
      })
    } catch {
      return Response.json({ error: '操作失败，请检查当前状态后重试。' }, { status: 400 })
    }
  })
  win = new BrowserWindow({
    ...bounds(),
    minWidth: 900,
    minHeight: 600,
    show: false,
    icon,
    autoHideMenuBar: true,
    ...(process.platform === 'win32'
      ? {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: { height: 38, color: '#00000000', symbolColor: '#545953' },
        }
      : {}),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  })
  if (process.platform === 'win32')
    ipcMain.on('caption-theme', (e, dark) => {
      if (e.sender === win.webContents) win.setTitleBarOverlay({ symbolColor: dark ? '#e5e7e6' : '#343735' })
    })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('render-process-gone', () => {
    if (!exiting) win.reload()
  })
  win.on('close', (e) => {
    if (!exiting) {
      e.preventDefault()
      win.hide()
    }
  })
  const save = () => {
    try {
      writeFileSync(state, JSON.stringify(win.getNormalBounds()))
    } catch {}
  }
  win.on('moved', save).on('resized', save).on('close', save)
  const menu = [
    { label: '打开工作台', click: show },
    {
      label: '关于与更新',
      click: () => {
        show()
        win.webContents.send('about-workbench')
      },
    },
    { type: 'separator' as const },
    { label: '退出工作台', accelerator: 'CmdOrCtrl+Q', click: () => void quit() },
  ]
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: '编剧工作台', submenu: menu },
      { role: 'editMenu' },
      {
        label: '视图',
        submenu: [
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { role: 'togglefullscreen' },
        ],
      },
    ]),
  )
  tray = new Tray(icon.resize({ width: 18, height: 18 }))
  tray.setToolTip('出海改编工作台')
  tray.setContextMenu(Menu.buildFromTemplate(menu))
  tray.on('click', show)
  await win.loadURL('workbench://local/')
  show()
  updates.start()
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.setAppUserModelId('cn.scriptadapt.desktop')
  app.on('second-instance', show).on('activate', show)
  app
    .whenReady()
    .then(boot)
    .catch((err) => {
      dialog.showErrorBox('无法启动工作台', String(err))
      app.exit(1)
    })
}
