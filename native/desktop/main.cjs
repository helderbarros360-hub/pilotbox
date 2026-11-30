// Pilotbox para computador (Windows, Mac, Linux).
// A janela principal mostra a box (o site, por isso atualiza-se sozinha).
// O YouTube, o Spotify e a Twitch abrem completos numa janela própria, por cima da box,
// e fecham-se com o botão do meio do comando (ou SELECT + START, ou a tecla Esc/Home).
const { app, BrowserWindow, ipcMain, shell, session } = require("electron")
const path = require("node:path")
const { spawn } = require("node:child_process")

const BOX_URL = process.env.PILOTBOX_URL || "https://pilotbox.pages.dev/tv?app=desktop"
const BOX_ORIGIN = new URL(BOX_URL).origin

// o YouTube só mostra a versão para TV se o aparelho parecer uma consola
const UA = {
  youtube: "Mozilla/5.0 (PS4; Leanback Shell) Cobalt/25.lts.40.1035033; compatible; Pilotbox/1.0",
}

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required")
if (!app.requestSingleInstanceLock()) app.quit()

let box = null
let appWin = null

function createBox() {
  box = new BrowserWindow({
    width: 1280,
    height: 720,
    fullscreen: true,
    backgroundColor: "#0a0b10",
    autoHideMenuBar: true,
    title: "Pilotbox",
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true },
  })
  box.removeMenu()
  box.loadURL(BOX_URL)
  // sem internet: página de "sem ligação" que tenta outra vez sozinha
  box.webContents.on("did-fail-load", (_e, code, _desc, url, isMain) => {
    if (isMain && code !== -3) box.loadFile(path.join(__dirname, "offline.html"))
  })
  // links para fora da box abrem no browser normal
  box.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(BOX_ORIGIN)) shell.openExternal(url)
    return { action: "deny" }
  })
  box.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(BOX_ORIGIN) && !url.startsWith("file:")) {
      e.preventDefault()
      shell.openExternal(url)
    }
  })
  box.webContents.on("before-input-event", (e, input) => {
    if (input.type === "keyDown" && input.key === "F11") {
      box.setFullScreen(!box.isFullScreen())
      e.preventDefault()
    }
  })
  box.on("closed", () => (box = null))
}

function openApp(url, kind) {
  if (appWin) appWin.close()
  appWin = new BrowserWindow({
    parent: box,
    fullscreen: true,
    backgroundColor: "#000000",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "app-preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      partition: "persist:apps", // as contas (YouTube, Spotify, Twitch) ficam guardadas
    },
  })
  appWin.removeMenu()
  if (UA[kind]) appWin.webContents.setUserAgent(UA[kind])
  appWin.webContents.setWindowOpenHandler(({ url: u }) => {
    appWin.loadURL(u)
    return { action: "deny" }
  })
  appWin.webContents.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return
    if (input.key === "Home" || (input.key === "Escape" && kind !== "youtube") || (input.control && input.key.toLowerCase() === "w")) {
      e.preventDefault()
      appWin.close()
    }
  })
  appWin.once("ready-to-show", () => appWin.show())
  appWin.on("closed", () => {
    appWin = null
    if (box) {
      box.webContents.send("pb:app-closed")
      box.focus()
    }
  })
  appWin.loadURL(url)
  appWin.__kind = kind
}

// o comando dentro das apps completas: setas, Enter, voltar, fechar
const KEYMAP = { up: "Up", down: "Down", left: "Left", right: "Right", a: "Return", b: "Escape" }
ipcMain.on("pb:pad", (e, action) => {
  if (!appWin || e.sender !== appWin.webContents) return
  if (action === "close") return appWin.close()
  if (action === "b" && appWin.__kind !== "youtube") {
    if (appWin.webContents.navigationHistory.canGoBack()) appWin.webContents.navigationHistory.goBack()
    else appWin.close()
    return
  }
  const keyCode = KEYMAP[action]
  if (!keyCode) return
  appWin.webContents.sendInputEvent({ type: "keyDown", keyCode })
  appWin.webContents.sendInputEvent({ type: "keyUp", keyCode })
})

ipcMain.handle("pb:open-app", (_e, url, kind) => openApp(url, kind))
ipcMain.handle("pb:bluetooth", async () => {
  if (process.platform === "win32") return shell.openExternal("ms-settings:bluetooth")
  if (process.platform === "darwin") return shell.openExternal("x-apple.systempreferences:com.apple.BluetoothSettings")
  try {
    spawn("gnome-control-center", ["bluetooth"], { detached: true, stdio: "ignore" }).unref()
  } catch {}
})
ipcMain.on("pb:quit", () => app.quit())
// espaço livre no disco onde a Pilotbox está instalada
ipcMain.handle("pb:disk", async () => {
  const st = await require("node:fs").promises.statfs(app.getPath("userData"))
  return { total: st.blocks * st.bsize, free: st.bavail * st.bsize }
})
ipcMain.handle("pb:version", () => app.getVersion())

app.on("second-instance", () => {
  if (box) {
    if (box.isMinimized()) box.restore()
    box.focus()
  }
})

app.whenReady().then(() => {
  // só as permissões de que a box precisa (ecrã inteiro, manter o ecrã ligado)
  const allow = ["fullscreen", "screen-wake-lock", "clipboard-sanitized-write"]
  for (const s of [session.defaultSession, session.fromPartition("persist:apps")]) s.setPermissionRequestHandler((_wc, perm, cb) => cb(allow.includes(perm)))
  createBox()
})
app.on("window-all-closed", () => app.quit())
