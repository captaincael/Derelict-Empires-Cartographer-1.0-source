const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("native", {
  saveFile: (o) => ipcRenderer.invoke("saveFile", o),
  openFile: (o) => ipcRenderer.invoke("openFile", o),
  autosaveWrite: (text) => ipcRenderer.invoke("autosaveWrite", text),
  autosaveRead: () => ipcRenderer.sendSync("autosaveRead"),
  setDirty: (d) => ipcRenderer.send("setDirty", d),
  openExternal: (u) => ipcRenderer.send("openExternal", u),
  setTitle: (t) => ipcRenderer.send("setTitle", t),
  hbGuess: () => ipcRenderer.invoke("hbGuess"),
  hbPick: () => ipcRenderer.invoke("hbPick"),
  hbScan: (dir) => ipcRenderer.invoke("hbScan", dir),
  hbExport: (o) => ipcRenderer.invoke("hbExport", o),
  hbColonyData: (dir) => ipcRenderer.invoke("hbColonyData", dir),
  showItem: (p) => ipcRenderer.send("showItem", p),
});
