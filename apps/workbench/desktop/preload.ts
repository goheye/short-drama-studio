import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('workbench', {
  onProject(listener: (id: string) => void) {
    const handle = (_: unknown, id: string) => listener(id)
    ipcRenderer.on('open-project', handle)
    return () => ipcRenderer.removeListener('open-project', handle)
  },
})
ipcRenderer.on('about-workbench', () => window.dispatchEvent(new Event('about-workbench')))

if (process.platform === 'win32')
  window.addEventListener('DOMContentLoaded', () => {
    const root = document.documentElement
    root.classList.add('windows')
    const update = () => ipcRenderer.send('caption-theme', root.dataset.scheme === 'dark')
    new MutationObserver(update).observe(root, { attributeFilter: ['data-scheme'] })
    update()
  })
