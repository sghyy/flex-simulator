const { contextBridge, ipcRenderer } = require('electron')

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld('flexDesktop', {
    pick: () => ipcRenderer.invoke('protocol:pick'),
    csv: (id, name) => ipcRenderer.invoke('protocol:csv', id, name),
    analyze: (id, values, csv) => ipcRenderer.invoke('protocol:analyze', id, values, csv),
    release: id => ipcRenderer.invoke('protocol:release', id),
  })
}
