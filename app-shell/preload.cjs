const { contextBridge, ipcRenderer } = require('electron')

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('flexDesktop', {
    version: process.argv.find(arg => arg.startsWith('--flex-version='))?.slice('--flex-version='.length),
    checkUpdates: () => ipcRenderer.invoke('updates:check'),
    openReleases: () => ipcRenderer.invoke('updates:open'),
    pick: () => ipcRenderer.invoke('protocol:pick'),
    csv: (id, name) => ipcRenderer.invoke('protocol:csv', id, name),
    definitions: (id, remove) => ipcRenderer.invoke('protocol:definitions', id, remove),
    analyze: (id, values, csv) => ipcRenderer.invoke('protocol:analyze', id, values, csv),
    release: id => ipcRenderer.invoke('protocol:release', id),
  })
}
