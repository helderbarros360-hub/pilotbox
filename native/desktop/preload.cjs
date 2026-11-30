// Ponte segura entre a box (site) e o computador
const { contextBridge, ipcRenderer } = require("electron")
contextBridge.exposeInMainWorld("pilotboxNative", {
  platform: "desktop",
  version: "1.0.0",
  openApp: (url, kind) => ipcRenderer.invoke("pb:open-app", url, kind),
  openBluetooth: () => ipcRenderer.invoke("pb:bluetooth"),
  disk: () => ipcRenderer.invoke("pb:disk"),
  localGames: () => ipcRenderer.invoke("pb:local-games"),
  launch: (url) => ipcRenderer.invoke("pb:launch", url),
  quit: () => ipcRenderer.send("pb:quit"),
  onAppClosed: (cb) => ipcRenderer.on("pb:app-closed", () => cb()),
})
