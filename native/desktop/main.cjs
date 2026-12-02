// Pilotbox para computador (Windows, Mac, Linux).
// A janela principal mostra a box (o site, por isso atualiza-se sozinha).
// O YouTube, o Spotify, a Twitch e os jogos na nuvem abrem DENTRO da janela da box (por cima do menu)
// e fecham-se com o botão do meio do comando (ou SELECT + START, ou a tecla Home).
const { app, BrowserWindow, WebContentsView, ipcMain, net, shell, session, globalShortcut, desktopCapturer, screen, nativeImage } = require("electron")
const path = require("node:path")
const { spawn } = require("node:child_process")
const fs = require("node:fs")
const os = require("node:os")
const epic = require("./epic.cjs")

const BOX_URL = process.env.PILOTBOX_URL || "https://pilotbox.pages.dev/tv?app=desktop"
const BOX_ORIGIN = new URL(BOX_URL).origin

// o YouTube só mostra a versão para TV se o aparelho parecer uma consola
const UA = {
  youtube: "Mozilla/5.0 (PS4; Leanback Shell) Cobalt/25.lts.40.1035033; compatible; Pilotbox/1.0",
}
// jogos na nuvem (Xbox Cloud, GeForce NOW) só aceitam browsers "normais": sem "Electron" no nome
const chromeUA = () => `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required")
// a box continua a ler o comando mesmo com um jogo por cima (para o botão do meio abrir a Pilotbox)
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion")
if (!app.requestSingleInstanceLock()) app.quit()

const remote = require("./remote.cjs")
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
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  })
  box.removeMenu()
  if (readCfg().consoleMode) box.setKiosk(true)
  box.loadURL(BOX_URL)
  // sem internet: página de "sem ligação" que tenta outra vez sozinha
  box.webContents.on("did-fail-load", (_e, code, _desc, url, isMain) => {
    if (isMain && code !== -3) box.loadFile(path.join(__dirname, "offline.html"))
  })
  // links para fora da box abrem no browser normal
  // páginas de fora abrem DENTRO da box (por cima do menu), nunca no browser do PC
  const inside = (url) => {
    if (/^https?:/i.test(url)) openApp(url, "cloud")
    else shell.openExternal(url)
  }
  box.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(BOX_ORIGIN)) inside(url)
    return { action: "deny" }
  })
  box.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(BOX_ORIGIN) && !url.startsWith("file:")) {
      e.preventDefault()
      inside(url)
    }
  })
  box.webContents.on("before-input-event", (e, input) => {
    if (input.type === "keyDown" && input.key === "F11") {
      box.setFullScreen(!box.isFullScreen())
      e.preventDefault()
    }
  })
  box.on("resize", fitApp)
  box.on("enter-full-screen", fitApp)
  box.on("leave-full-screen", fitApp)
  box.on("closed", () => (box = null))
}

// As apps (YouTube, Spotify, Twitch) e os jogos na nuvem abrem DENTRO da janela da Pilotbox,
// por cima do menu — não é outra janela nem outro separador. Fecham com o botão do meio / Home.
function closeApp() {
  if (!appWin) return
  const v = appWin
  appWin = null
  const cb = onAppClosed
  onAppClosed = null
  cb?.()
  try {
    box?.contentView.removeChildView(v)
  } catch {}
  try {
    v.webContents.close()
  } catch {}
  if (box) {
    box.webContents.send("pb:app-closed")
    box.webContents.focus()
  }
}
function fitApp() {
  if (!appWin || !box) return
  const [w, h] = box.getContentSize()
  appWin.setBounds({ x: 0, y: 0, width: w, height: h })
}
let onAppClosed = null
function openApp(url, kind, onClosed) {
  closeApp()
  onAppClosed = onClosed || null
  const v = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, "app-preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      partition: "persist:apps", // as contas (YouTube, Spotify, Twitch) ficam guardadas
    },
  })
  v.setBackgroundColor("#000000")
  appWin = v
  v.__kind = kind
  box.contentView.addChildView(v)
  fitApp()
  const wc = v.webContents
  wc.setUserAgent(UA[kind] || chromeUA())
  // links steam:// e com.epicgames.launcher:// (ex.: "Instalar" na loja): passam para o programa do PC
  // e a box avisa que o jogo vai aparecer no início quando acabar de descarregar
  const external = (u) => {
    if (!/^(steam|com\.epicgames\.launcher):/i.test(u)) return false
    shell.openExternal(u)
    box?.webContents.send("pb:external", u.toLowerCase().startsWith("steam") ? "steam" : "epic")
    return true
  }
  wc.setWindowOpenHandler(({ url: u }) => {
    if (!external(u)) wc.loadURL(u)
    return { action: "deny" }
  })
  wc.on("will-navigate", (e, u) => {
    if (external(u)) e.preventDefault()
  })
  wc.on("will-frame-navigate", (e) => {
    if (external(e.url)) e.preventDefault()
  })
  wc.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return
    if (input.key === "Home" || (input.key === "Escape" && kind !== "youtube" && kind !== "cloud") || (input.control && input.key.toLowerCase() === "w")) {
      e.preventDefault()
      closeApp()
    }
    if (input.key === "F11") {
      box.setFullScreen(!box.isFullScreen())
      e.preventDefault()
    }
  })
  wc.on("render-process-gone", () => closeApp())
  wc.loadURL(url)
  wc.focus()
  return wc
}

// o comando dentro das apps completas: setas, Enter, voltar, fechar
const KEYMAP = { up: "Up", down: "Down", left: "Left", right: "Right", a: "Return", b: "Escape" }
ipcMain.handle("pb:kind", (e) => (appWin && e.sender === appWin.webContents ? appWin.__kind : ""))
ipcMain.on("pb:pad", (e, action) => {
  if (!appWin || e.sender !== appWin.webContents) return
  if (action === "close") return closeApp()
  if (appWin.__kind === "cloud") return
  if (action === "b" && appWin.__kind !== "youtube") {
    if (appWin.webContents.navigationHistory.canGoBack()) appWin.webContents.navigationHistory.goBack()
    else closeApp()
    return
  }
  const keyCode = KEYMAP[action]
  if (!keyCode) return
  appWin.webContents.sendInputEvent({ type: "keyDown", keyCode })
  appWin.webContents.sendInputEvent({ type: "keyUp", keyCode })
})

// (não devolve nada: a página da app não pode ser enviada para a box)
ipcMain.handle("pb:open-app", (_e, url, kind) => {
  openApp(url, kind)
})
ipcMain.handle("pb:bluetooth", async () => {
  if (process.platform === "win32") return shell.openExternal("ms-settings:bluetooth")
  if (process.platform === "darwin") return shell.openExternal("x-apple.systempreferences:com.apple.BluetoothSettings")
  try {
    spawn("gnome-control-center", ["bluetooth"], { detached: true, stdio: "ignore" }).unref()
  } catch {}
})
ipcMain.on("pb:quit", () => app.quit())

// ---------------------------------------------------------------- Modo Consola
// A Pilotbox ocupa o ecrã todo (esconde o Windows); os jogos abrem por cima; o botão do meio
// (ou Ctrl+Home) traz a Pilotbox por cima do jogo; quando o jogo fecha, volta-se à Pilotbox.
const cfgFile = () => path.join(app.getPath("userData"), "pilotbox.json")
function readCfg() {
  try {
    return JSON.parse(fs.readFileSync(cfgFile(), "utf8"))
  } catch {
    return {}
  }
}
function writeCfg(patch) {
  try {
    fs.writeFileSync(cfgFile(), JSON.stringify({ ...readCfg(), ...patch }))
  } catch {}
}
let playing = null // { title, kind, appid }
let steamTimer = 0
function showBox() {
  if (!box) return
  if (box.isMinimized()) box.restore()
  box.setAlwaysOnTop(true)
  box.show()
  box.focus()
  setTimeout(() => box && box.setAlwaysOnTop(false), 400)
}
function gameStarted(info) {
  playing = info
  box?.webContents.send("pb:game", { playing: true, title: info.title })
}
function gameEnded() {
  if (!playing) return
  playing = null
  clearInterval(steamTimer)
  steamTimer = 0
  box?.webContents.send("pb:game", { playing: false })
  showBox()
}
/** no Windows, o Steam diz qual jogo está a correr (RunningAppID); quando volta a 0, o jogo fechou */
function watchSteam() {
  if (process.platform !== "win32") return
  clearInterval(steamTimer)
  let seen = false
  let tries = 0
  steamTimer = setInterval(() => {
    const p = spawn("reg", ["query", "HKCU\\Software\\Valve\\Steam", "/v", "RunningAppID"], { windowsHide: true })
    let out = ""
    p.stdout.on("data", (d) => (out += d))
    p.on("close", () => {
      const id = parseInt(/0x([0-9a-f]+)/i.exec(out)?.[1] || "0", 16)
      if (id > 0) seen = true
      else if (seen) gameEnded()
      else if (++tries > 120) (clearInterval(steamTimer), (steamTimer = 0)) // 4 min sem arrancar: desiste de vigiar
    })
  }, 2000)
}
ipcMain.handle("pb:show-box", () => showBox())
ipcMain.handle("pb:back-to-game", () => {
  if (!playing || !box) return
  // tenta pôr a janela do jogo à frente pelo nome; senão esconde a Pilotbox
  if (process.platform === "win32" && playing.title) {
    const t = String(playing.title).replace(/'/g, "")
    spawn("powershell", ["-NoProfile", "-Command", `(New-Object -ComObject WScript.Shell).AppActivate('${t}')`], { windowsHide: true })
  }
  setTimeout(() => box && box.isFocused() && box.minimize(), 600)
})
ipcMain.handle("pb:console-mode", (_e, on) => {
  writeCfg({ consoleMode: !!on })
  box?.setKiosk(!!on)
  if (!on) box?.setFullScreen(true)
})
ipcMain.handle("pb:autostart", (_e, on) => {
  try {
    app.setLoginItemSettings({ openAtLogin: !!on })
  } catch {}
})

// ---------------------------------------------------------------- capturas de ecrã (como o botão "Create" da PS)
const capDir = () => path.join(app.getPath("pictures"), "Pilotbox")
async function capture() {
  try {
    const d = screen.getPrimaryDisplay()
    const size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) }
    const [src] = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: size })
    if (!src) return null
    fs.mkdirSync(capDir(), { recursive: true })
    const t = new Date()
    const pad = (n) => String(n).padStart(2, "0")
    const name = `Pilotbox ${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}.${pad(t.getMinutes())}.${pad(t.getSeconds())}.png`
    const file = path.join(capDir(), name)
    fs.writeFileSync(file, src.thumbnail.toPNG())
    const info = { name, game: playing?.title || null, thumb: src.thumbnail.resize({ width: 480 }).toDataURL() }
    box?.webContents.send("pb:captured", info)
    return info
  } catch {
    return null
  }
}
ipcMain.handle("pb:capture", () => capture())
ipcMain.handle("pb:captures", () => {
  try {
    return fs
      .readdirSync(capDir())
      .filter((f) => f.toLowerCase().endsWith(".png"))
      .map((name) => ({ name, at: fs.statSync(path.join(capDir(), name)).mtimeMs }))
      .sort((a, b) => b.at - a.at)
      .slice(0, 60)
      .map((c) => ({ ...c, thumb: nativeImage.createFromPath(path.join(capDir(), c.name)).resize({ width: 420 }).toDataURL() }))
  } catch {
    return []
  }
})
const capFile = (name) => (typeof name === "string" && /^[\w .-]+\.png$/i.test(name) ? path.join(capDir(), name) : null)
ipcMain.handle("pb:capture-big", (_e, name) => {
  const f = capFile(name)
  return f && fs.existsSync(f) ? nativeImage.createFromPath(f).resize({ width: 1600 }).toDataURL("image/jpeg") : null
})
ipcMain.handle("pb:capture-delete", (_e, name) => {
  const f = capFile(name)
  if (!f) return false
  try {
    fs.unlinkSync(f)
    return true
  } catch {
    return false
  }
})
ipcMain.handle("pb:capture-folder", () => shell.openPath(capDir()))

// ---------------------------------------------------------------- jogos instalados no PC (Steam e Epic)
function readJSON(f) {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8"))
  } catch {
    return null
  }
}
function epicGames() {
  const dirs = [
    path.join(process.env.ProgramData || "C:\\ProgramData", "Epic", "EpicGamesLauncher", "Data", "Manifests"),
    path.join(os.homedir(), "Library", "Application Support", "Epic", "EpicGamesLauncher", "Data", "Manifests"),
  ]
  const out = []
  for (const d of dirs) {
    let files = []
    try {
      files = fs.readdirSync(d).filter((f) => f.endsWith(".item"))
    } catch {
      continue
    }
    for (const f of files) {
      const m = readJSON(path.join(d, f))
      if (!m || !m.AppName || !m.DisplayName || m.bIsIncompleteInstall) continue
      if (/^UE_|Unreal Engine/i.test(m.AppName + m.DisplayName)) continue
      const id = [m.CatalogNamespace, m.CatalogItemId, m.AppName].filter(Boolean).map(encodeURIComponent).join("%3A")
      out.push({ id: `epic:${m.AppName}`, title: m.DisplayName, source: "epic", app: m.AppName, size: Number(m.InstallSize) || 0, launch: `com.epicgames.launcher://apps/${id}?action=launch&silent=true` })
    }
  }
  return out
}
function steamGames() {
  const roots = [
    path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Steam"),
    path.join(process.env.ProgramFiles || "C:\\Program Files", "Steam"),
    path.join(os.homedir(), "Library", "Application Support", "Steam"),
    path.join(os.homedir(), ".steam", "steam"),
    path.join(os.homedir(), ".local", "share", "Steam"),
  ]
  const libs = new Set()
  for (const r of roots) {
    const vdf = path.join(r, "steamapps", "libraryfolders.vdf")
    if (!fs.existsSync(vdf)) continue
    libs.add(path.join(r, "steamapps"))
    const txt = fs.readFileSync(vdf, "utf8")
    for (const m of txt.matchAll(/"path"\s+"([^"]+)"/g)) libs.add(path.join(m[1].replace(/\\\\/g, "\\"), "steamapps"))
  }
  const out = []
  const seen = new Set()
  for (const lib of libs) {
    let files = []
    try {
      files = fs.readdirSync(lib).filter((f) => /^appmanifest_\d+\.acf$/.test(f))
    } catch {
      continue
    }
    for (const f of files) {
      const txt = fs.readFileSync(path.join(lib, f), "utf8")
      const appid = /"appid"\s+"(\d+)"/.exec(txt)?.[1]
      const name = /"name"\s+"([^"]+)"/.exec(txt)?.[1]
      const num = (k) => Number(new RegExp(`"${k}"\\s+"(\\d+)"`).exec(txt)?.[1] || 0)
      const flags = num("StateFlags")
      const toDl = num("BytesToDownload")
      const done = num("BytesDownloaded")
      // StateFlags 4 = instalado e pronto; outros valores = a instalar/atualizar
      const installing = !(flags & 4) || (toDl > 0 && done < toDl)
      if (!appid || !name || seen.has(appid)) continue
      if (/Redistributable|Steamworks|Proton|Steam Linux Runtime|SteamVR|Soundtrack|Dedicated Server/i.test(name)) continue
      seen.add(appid)
      out.push({
        id: `steam:${appid}`,
        title: name,
        source: "steam",
        appid: Number(appid),
        size: num("SizeOnDisk"),
        progress: installing ? (toDl ? Math.min(0.99, done / toDl) : 0) : undefined,
        launch: `steam://rungameid/${appid}`,
        image: `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
      })
    }
  }
  return out
}
ipcMain.handle("pb:local-games", () => {
  try {
    const mine = epic.installedGames()
    const others = epicGames().filter((g) => !mine.some((m) => m.app === g.app))
    return [...mine, ...others, ...steamGames()].sort((a, b) => a.title.localeCompare(b.title))
  } catch {
    return []
  }
})
ipcMain.handle("pb:launch", (_e, url, title) => {
  // jogos da Epic instalados pela própria box
  if (typeof url === "string" && url.startsWith("pilotbox-epic:")) {
    const ok = epic.launch(url.slice(14), () => gameEnded())
    if (ok) gameStarted({ title, kind: "epic" })
    return ok
  }
  // o Steam só arranca quando é preciso (escondido); deixá-lo sempre aberto podia "prender" os comandos PS por Bluetooth
  if (typeof url === "string" && url.startsWith("steam://") && process.platform === "win32") {
    const steamExe = LAUNCHERS.steam.exe.find((f) => f.endsWith(".exe") && fs.existsSync(f))
    if (steamExe) {
      try {
        spawn(steamExe, ["-silent"], { detached: true, stdio: "ignore" }).unref()
      } catch {}
    }
  }
  if (typeof url === "string" && /^steam:\/\/rungameid\//.test(url)) {
    gameStarted({ title, kind: "steam" })
    watchSteam()
  } else if (typeof url === "string" && url.includes("action=launch")) gameStarted({ title, kind: "epic-launcher" })
  // só abre jogos (Steam e Epic), nada mais
  const ok = [
    /^steam:\/\/(rungameid|install|uninstall)\/\d+$/,
    /^com\.epicgames\.launcher:\/\/apps\/[\w%.-]+\?action=launch&silent=true$/,
    /^com\.epicgames\.launcher:\/\/store\/product\/[\w-]+$/,
    /^com\.epicgames\.launcher:\/\/(store|library)$/,
    /^steam:\/\/open\/(bigpicture|main)$/,
  ]
  if (typeof url === "string" && ok.some((r) => r.test(url))) {
    shell.openExternal(url)
    return true
  }
  return false
})
// ---------------------------------------------------------------- lojas de PC (Steam e Epic Games) a partir da box
const PF86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)"
const PF = process.env.ProgramFiles || "C:\\Program Files"
const LAUNCHERS = {
  steam: {
    exe: [path.join(PF86, "Steam", "steam.exe"), path.join(PF, "Steam", "steam.exe"), "/Applications/Steam.app", path.join(os.homedir(), ".steam", "steam")],
    win: "https://cdn.cloudflare.steamstatic.com/client/installer/SteamSetup.exe",
    page: "https://store.steampowered.com/about/",
  },
  epic: {
    exe: [
      path.join(PF86, "Epic Games", "Launcher", "Portal", "Binaries", "Win64", "EpicGamesLauncher.exe"),
      path.join(PF86, "Epic Games", "Launcher", "Portal", "Binaries", "Win32", "EpicGamesLauncher.exe"),
      path.join(PF, "Epic Games", "Launcher", "Portal", "Binaries", "Win64", "EpicGamesLauncher.exe"),
      "/Applications/Epic Games Launcher.app",
    ],
    win: "https://launcher-public-service-prod06.ol.epicgames.com/launcher/api/installer/download/EpicGamesLauncherInstaller.msi",
    page: "https://store.epicgames.com/download",
  },
}
ipcMain.handle("pb:launchers", () => {
  const out = {}
  for (const [k, l] of Object.entries(LAUNCHERS)) out[k] = l.exe.some((f) => fs.existsSync(f))
  return out
})
let installing = ""
ipcMain.handle("pb:install-launcher", async (_e, name) => {
  const l = LAUNCHERS[name]
  if (!l || installing) return "busy"
  if (process.platform !== "win32") {
    shell.openExternal(l.page)
    return "page"
  }
  // PC sem permissões de administrador (ex.: PC da escola): não abre o pedido de palavra-passe do Windows
  if (!(await remote.isAdminCapable())) return "noadmin"
  installing = name
  const send = (p) => box?.webContents.send("pb:dl", { name, p })
  try {
    const res = await net.fetch(l.win)
    if (!res.ok || !res.body) throw new Error(String(res.status))
    const total = Number(res.headers.get("content-length")) || 0
    const file = path.join(app.getPath("temp"), path.basename(new URL(l.win).pathname))
    const out = fs.createWriteStream(file)
    const reader = res.body.getReader()
    let got = 0
    let last = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      out.write(Buffer.from(value))
      got += value.length
      if (total && Date.now() - last > 300) {
        last = Date.now()
        send(got / total)
      }
    }
    await new Promise((r) => out.end(r))
    send(1)
    // abre o instalador oficial: a pessoa segue os passos dele (e aceita os termos) no ecrã
    const err = await shell.openPath(file)
    return err ? "error" : "ok"
  } catch {
    shell.openExternal(l.page)
    return "page"
  } finally {
    installing = ""
  }
})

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

// ---------------------------------------------------------------- atualizações automáticas
// a app procura versões novas no GitHub, descarrega-as em segundo plano e instala-as ao fechar
function startUpdates() {
  if (!app.isPackaged || process.platform === "darwin") return
  let au
  try {
    au = require("electron-updater").autoUpdater
  } catch {
    return
  }
  au.autoDownload = true
  au.autoInstallOnAppQuit = true
  au.on("update-downloaded", (info) => box?.webContents.send("pb:update", info.version))
  au.on("error", () => {})
  const check = () => au.checkForUpdates().catch(() => {})
  setTimeout(check, 15_000)
  setInterval(check, 3 * 3600_000)
  ipcMain.on("pb:install-update", () => au.quitAndInstall(true, true))
}

app.whenReady().then(() => {
  startUpdates()
  // Ctrl+Home traz a Pilotbox por cima de qualquer jogo
  try {
    globalShortcut.register("Control+Home", () => showBox())
    globalShortcut.register("Control+F12", () => capture())
  } catch {}
  epic.setup({ getBox: () => box, openView: (u, k, onClosed) => openApp(u, k, onClosed), closeView: () => closeApp() })
  // só as permissões de que a box precisa (ecrã inteiro, manter o ecrã ligado)
  const allow = ["fullscreen", "screen-wake-lock", "clipboard-sanitized-write"]
  session.fromPartition("persist:apps").setPermissionRequestHandler((_wc, perm, cb) => cb(allow.includes(perm)))
  // a box pode usar o microfone (conversa de voz com amigos)
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => {
    if (perm === "media") return cb(wc === box?.webContents && (details.mediaTypes ?? []).every((t) => t === "audio" || remote.isHosting()))
    cb(allow.includes(perm))
  })
  session.defaultSession.setPermissionCheckHandler((wc, perm) => perm === "media" ? wc === box?.webContents : allow.includes(perm))
  remote.setup(() => box)
  createBox()
})
app.on("window-all-closed", () => app.quit())
app.on("will-quit", () => globalShortcut.unregisterAll())
