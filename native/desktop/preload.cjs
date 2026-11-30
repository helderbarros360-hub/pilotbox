// Ponte segura entre a box (site) e o computador
const { contextBridge, ipcRenderer } = require("electron")
contextBridge.exposeInMainWorld("pilotboxNative", {
  platform: "desktop",
  version: "1.1.0",
  openApp: (url, kind) => ipcRenderer.invoke("pb:open-app", url, kind),
  openBluetooth: () => ipcRenderer.invoke("pb:bluetooth"),
  disk: () => ipcRenderer.invoke("pb:disk"),
  localGames: () => ipcRenderer.invoke("pb:local-games"),
  launch: (url) => ipcRenderer.invoke("pb:launch", url),
  launchers: () => ipcRenderer.invoke("pb:launchers"),
  installLauncher: (name) => ipcRenderer.invoke("pb:install-launcher", name),
  onDownload: (cb) => ipcRenderer.on("pb:dl", (_e, d) => cb(d)),
  onUpdate: (cb) => ipcRenderer.on("pb:update", (_e, v) => cb(v)),
  installUpdate: () => ipcRenderer.send("pb:install-update"),
  onExternal: (cb) => ipcRenderer.on("pb:external", (_e, k) => cb(k)),
  quit: () => ipcRenderer.send("pb:quit"),
  onAppClosed: (cb) => ipcRenderer.on("pb:app-closed", () => cb()),
})
