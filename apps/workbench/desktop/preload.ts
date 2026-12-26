import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('workbench', {
  onProject(listener: (id: string) => void) {
    const handle = (_: unknown, id: string) => listener(id)
    ipcRenderer.on('open-project', handle)
    return () => ipcRenderer.removeListener('open-project', handle)
  },
})
ipcRenderer.on('about-workbench', () => window.dispatchEvent(new Event('about-workbench')))
