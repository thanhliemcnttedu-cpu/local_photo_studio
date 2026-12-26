const { contextBridge, ipcRenderer } = require('electron');

// Cầu nối an toàn giữa giao diện web và hệ điều hành Windows
contextBridge.exposeInMainWorld('desktopAPI', {
  isDesktop: true,
  platform: process.platform,
  pickDirectory: () => ipcRenderer.invoke('desktop:pick-directory'),
  writeFile: (payload) => ipcRenderer.invoke('desktop:write-file', payload),
  openPath: (targetPath) => ipcRenderer.invoke('desktop:open-path', targetPath),
});
