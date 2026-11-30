// Epic Games dentro da Pilotbox, sem o programa da Epic.
// Usa o Legendary (cliente de código aberto da Epic Games Store) para entrar na conta,
// ver os jogos da conta, descarregá-los, abri-los e desinstalá-los — tudo a partir da box.
// A pessoa entra na conta na própria página oficial da Epic (a box nunca vê a palavra-passe).
const { app, ipcMain, net, dialog } = require("electron")
const { spawn } = require("node:child_process")
const path = require("node:path")
const fs = require("node:fs")
const os = require("node:os")

const LEG_URL = "https://github.com/legendary-gl/legendary/releases/latest/download/legendary.exe"
// página de login da Epic; no fim mostra um JSON com o "authorizationCode"
const LOGIN_URL =
  "https://www.epicgames.com/id/login?redirectUrl=" +
  encodeURIComponent("https://www.epicgames.com/id/api/redirect?clientId=34a02cf8f4414e29b15921876da36f9a&responseType=code")

const dir = () => path.join(app.getPath("userData"), "epic")
const cfgDir = () => path.join(dir(), "config")
const exe = () => path.join(dir(), process.platform === "win32" ? "legendary.exe" : "legendary")
// ---- armazenamento da Pilotbox: uma pasta só dela, no disco do PC ou num disco externo (como na PS5)
const storeCfg = () => path.join(app.getPath("userData"), "storage.json")
const defaultDir = () => path.join(os.homedir(), "Pilotbox Games")
const gamesDir = () => readJSON(storeCfg())?.path || defaultDir()
const marker = (dir = gamesDir()) => path.join(dir, "pilotbox-storage.json")
/** guarda no próprio armazenamento a lista dos jogos que lá estão (para outro PC os reconhecer) */
function writeMarker() {
  try {
    const inst = readJSON(path.join(cfgDir(), "installed.json")) || {}
    const dir = gamesDir()
    const games = Object.values(inst)
      .filter((g) => g && !g.is_dlc && String(g.install_path || "").startsWith(dir))
      .map((g) => ({ app: g.app_name, title: g.title, folder: path.basename(g.install_path), size: g.install_size || 0 }))
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(marker(dir), JSON.stringify({ pilotbox: 1, games }, null, 1))
  } catch {}
}
async function statfs(p) {
  try {
    const st = await fs.promises.statfs(p)
    return { total: st.blocks * st.bsize, free: st.bavail * st.bsize }
  } catch {
    return null
  }
}
async function drives() {
  const out = []
  if (process.platform === "win32") {
    for (const l of "CDEFGHIJKLMNOPQRSTUVWXYZ") {
      const root = `${l}:\\`
      if (!fs.existsSync(root)) continue
      const st = await statfs(root)
      if (st && st.total > 4e9) out.push({ root, label: `Disco ${l}:`, ...st, hasPilotbox: fs.existsSync(marker(path.join(root, "Pilotbox Games"))) })
    }
  } else {
    const st = await statfs(os.homedir())
    if (st) out.push({ root: os.homedir(), label: "Este computador", ...st, hasPilotbox: fs.existsSync(marker(defaultDir())) })
  }
  return out
}
const env = () => ({ ...process.env, LEGENDARY_CONFIG_PATH: cfgDir(), PYTHONIOENCODING: "utf-8" })

function readJSON(f) {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8"))
  } catch {
    return null
  }
}
function run(args) {
  return new Promise((resolve) => {
    let out = ""
    let err = ""
    const p = spawn(exe(), args, { env: env(), windowsHide: true })
    p.stdout.on("data", (d) => (out += d))
    p.stderr.on("data", (d) => (err += d))
    p.on("error", (e) => resolve({ code: -1, out, err: String(e) }))
    p.on("close", (code) => resolve({ code, out, err }))
  })
}

/** jogos da Epic instalados pela box (para aparecerem no início) */
function installedGames() {
  const inst = readJSON(path.join(cfgDir(), "installed.json")) || {}
  const meta = (app) => readJSON(path.join(cfgDir(), "metadata", `${app}.json`))
  return Object.values(inst)
    .filter((g) => g && !g.is_dlc)
    .map((g) => ({
      id: `epicbox:${g.app_name}`,
      title: g.title,
      source: "epic",
      app: g.app_name,
      size: g.install_size || 0,
      image: art(meta(g.app_name)?.metadata),
      launch: `pilotbox-epic:${g.app_name}`,
    }))
}
function art(m) {
  const imgs = m?.keyImages || []
  const pick = (t) => imgs.find((k) => k.type === t)?.url
  return pick("DieselGameBox") || pick("OfferImageWide") || pick("DieselGameBoxTall") || pick("Thumbnail") || undefined
}

function setup({ getBox, openView, closeView }) {
  const send = (ch, data) => getBox()?.webContents.send(ch, data)
  let busy = "" // jogo a descarregar
  let proc = null

  ipcMain.handle("pb:epic-status", () => {
    const user = readJSON(path.join(cfgDir(), "user.json"))
    return { ready: fs.existsSync(exe()), user: user?.displayName || null, busy, platform: process.platform }
  })

  // 1) descarregar o Legendary (uma vez)
  ipcMain.handle("pb:epic-setup", async () => {
    if (process.platform !== "win32") return "only-windows"
    if (fs.existsSync(exe())) return "ok"
    fs.mkdirSync(dir(), { recursive: true })
    try {
      const res = await net.fetch(LEG_URL)
      if (!res.ok) throw new Error(String(res.status))
      const buf = Buffer.from(await res.arrayBuffer())
      fs.writeFileSync(exe() + ".part", buf)
      fs.renameSync(exe() + ".part", exe())
      return "ok"
    } catch {
      return "error"
    }
  })

  // 2) entrar na conta Epic: abre a página oficial dentro da box e apanha o código no fim
  ipcMain.handle("pb:epic-login", () => {
    return new Promise((resolve) => {
      let done = false
      const finish = async (code) => {
        if (done) return
        done = true
        closeView()
        if (!code) return resolve({ ok: false })
        const r = await run(["auth", "--code", code])
        const user = readJSON(path.join(cfgDir(), "user.json"))
        resolve({ ok: r.code === 0 && !!user, user: user?.displayName || null })
      }
      const wc = openView(LOGIN_URL, "epic-login", () => finish(null))
      const check = async () => {
        const u = wc.getURL()
        if (!u.startsWith("https://www.epicgames.com/id/api/redirect")) return
        try {
          const txt = await wc.executeJavaScript("document.body.innerText")
          const code = JSON.parse(txt).authorizationCode
          if (code) finish(code)
        } catch {}
      }
      wc.on("did-finish-load", check)
      wc.on("did-navigate", check)
    })
  })

  ipcMain.handle("pb:epic-logout", async () => {
    await run(["auth", "--delete"])
    return true
  })

  // 3) os jogos da conta (com capa e se já estão instalados)
  ipcMain.handle("pb:epic-library", async () => {
    const r = await run(["list", "--json"])
    let list = []
    try {
      list = JSON.parse(r.out)
    } catch {
      return { error: r.err.split("\n").filter(Boolean).pop() || "Não consegui ler os teus jogos" }
    }
    const inst = readJSON(path.join(cfgDir(), "installed.json")) || {}
    return {
      games: list.map((g) => ({
        app: g.app_name,
        title: g.app_title,
        image: art(g.metadata),
        installed: !!inst[g.app_name],
        size: inst[g.app_name]?.install_size || 0,
      })),
    }
  })

  // 4) descarregar e instalar um jogo, com a percentagem
  ipcMain.handle("pb:epic-install", (_e, appName) => {
    if (busy) return "busy"
    if (typeof appName !== "string" || !/^[\w.-]+$/.test(appName)) return "error"
    busy = appName
    fs.mkdirSync(gamesDir(), { recursive: true })
    proc = spawn(exe(), ["-y", "install", appName, "--base-path", gamesDir(), "--skip-sdl"], { env: env(), windowsHide: true })
    let last = ""
    const onData = (d) => {
      const s = String(d)
      last = s.trim().split("\n").pop() || last
      const m = /Progress:\s*([\d.]+)%/.exec(s)
      if (m) send("pb:epic-progress", { app: appName, p: Number(m[1]) / 100 })
    }
    proc.stdout.on("data", onData)
    proc.stderr.on("data", onData)
    proc.on("close", (code) => {
      busy = ""
      proc = null
      writeMarker()
      send("pb:epic-progress", { app: appName, p: code === 0 ? 1 : -1, msg: code === 0 ? "" : last })
    })
    return "started"
  })
  ipcMain.handle("pb:epic-cancel", () => {
    if (proc) proc.kill()
    return true
  })

  ipcMain.handle("pb:epic-uninstall", async (_e, appName) => {
    if (typeof appName !== "string" || !/^[\w.-]+$/.test(appName)) return false
    const r = await run(["-y", "uninstall", appName])
    writeMarker()
    return r.code === 0
  })

  // trazer para a box os jogos que já estão instalados pelo programa da Epic (sem descarregar outra vez)
  ipcMain.handle("pb:epic-import", async () => {
    if (!fs.existsSync(exe())) return { ok: false, error: "A Epic ainda não está preparada na box" }
    const before = Object.keys(readJSON(path.join(cfgDir(), "installed.json")) || {}).length
    const r = await run(["-y", "egl-sync", "--import-only", "--one-shot"])
    const after = Object.keys(readJSON(path.join(cfgDir(), "installed.json")) || {}).length
    return { ok: r.code === 0, found: Math.max(0, after - before), error: r.code === 0 ? "" : (r.err.split("\n").filter(Boolean).pop() || "").slice(0, 160) }
  })

  // ---- armazenamento
  ipcMain.handle("pb:storage-info", async () => {
    const dir = gamesDir()
    fs.mkdirSync(dir, { recursive: true })
    return { path: dir, isDefault: dir === defaultDir(), disk: await statfs(dir), drives: await drives() }
  })
  ipcMain.handle("pb:storage-pick", async () => {
    const r = await dialog.showOpenDialog(getBox(), { title: "Onde guardar os jogos da Pilotbox", properties: ["openDirectory", "createDirectory"] })
    return r.canceled ? null : r.filePaths[0]
  })
  // muda o armazenamento; se já houver jogos da Pilotbox lá (ex.: disco externo de outro PC), reconhece-os
  ipcMain.handle("pb:storage-set", async (_e, where) => {
    if (typeof where !== "string" || !where) return { ok: false }
    const dir = path.basename(where) === "Pilotbox Games" ? where : path.join(where, "Pilotbox Games")
    try {
      fs.mkdirSync(dir, { recursive: true })
    } catch {
      return { ok: false, error: "Não consegui usar esse disco" }
    }
    fs.writeFileSync(storeCfg(), JSON.stringify({ path: dir }))
    let found = 0
    const m = readJSON(marker(dir))
    if (m?.games?.length && fs.existsSync(exe())) {
      const inst = readJSON(path.join(cfgDir(), "installed.json")) || {}
      for (const g of m.games) {
        if (inst[g.app]) continue
        const folder = path.join(dir, g.folder)
        if (!fs.existsSync(folder)) continue
        const r = await run(["-y", "import", g.app, folder])
        if (r.code === 0) found++
      }
    }
    writeMarker()
    return { ok: true, path: dir, found }
  })
  // passa os jogos já instalados para o armazenamento novo
  ipcMain.handle("pb:storage-move", async () => {
    const dir = gamesDir()
    const inst = readJSON(path.join(cfgDir(), "installed.json")) || {}
    let moved = 0
    for (const g of Object.values(inst)) {
      if (!g || g.is_dlc || String(g.install_path || "").startsWith(dir)) continue
      send("pb:storage-moving", { title: g.title })
      const r = await run(["-y", "move", g.app_name, dir])
      if (r.code === 0) moved++
    }
    writeMarker()
    return moved
  })
}

/** abre um jogo da Epic instalado pela box; quando fecha, a box volta à frente */
function launch(appName, onExit) {
  if (!/^[\w.-]+$/.test(appName) || !fs.existsSync(exe())) return false
  const p = spawn(exe(), ["launch", appName], { env: env(), windowsHide: true })
  p.on("close", () => onExit?.())
  p.on("error", () => onExit?.())
  return true
}

module.exports = { setup, launch, installedGames }
