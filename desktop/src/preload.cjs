const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('blindUp', {
  readState: () => ipcRenderer.invoke('prototype:read-state'),
  chooseFolder: () => ipcRenderer.invoke('prototype:choose-folder'),
});
