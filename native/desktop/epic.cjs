// Epic Games dentro da Pilotbox, sem o programa da Epic.
// Usa o Legendary (cliente de código aberto da Epic Games Store) para entrar na conta,
// ver os jogos da conta, descarregá-los, abri-los e desinstalá-los — tudo a partir da box.
// A pessoa entra na conta na própria página oficial da Epic (a box nunca vê a palavra-passe).
const { app, ipcMain, net } = require("electron")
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
const gamesDir = () => path.join(os.homedir(), "Pilotbox Games")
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
    return r.code === 0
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
