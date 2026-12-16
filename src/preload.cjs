const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("jidu", {
  getState: () => ipcRenderer.invoke("jidu:get-state"),
  importFile(file) {
    const sourcePath = webUtils.getPathForFile(file);
    return ipcRenderer.invoke("jidu:import-file", sourcePath);
  },
  eject: () => ipcRenderer.invoke("jidu:eject"),
  setLocale: (locale) => ipcRenderer.invoke("jidu:set-locale", locale),
  quit: () => ipcRenderer.invoke("jidu:quit"),
  onState(callback) {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("jidu:state", listener);
    return () => ipcRenderer.removeListener("jidu:state", listener);
  },
});
