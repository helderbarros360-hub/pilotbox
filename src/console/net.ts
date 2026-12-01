// Ligação entre a TV (consola) e os comandos (telemóveis).
//
// - Caminho normal: WebRTC (ligação direta, quase sem atraso). O Firestore só serve para
//   os dois "se encontrarem" (troca de oferta/resposta).
// - Se o WebRTC não abrir em 7 s, usa o Firestore como estafeta (mais lento, mas funciona).
// - Modo de teste (?local=1): tudo pelo BroadcastChannel do próprio browser (separadores diferentes).
import { fbReady } from "@/lib/fb"

/**
 * Estado de um comando, com a disposição de um comando PlayStation.
 * a = ✕ (confirmar) · b = ○ (voltar) · c = □ · d = △
 * start = OPTIONS · select = CREATE/SHARE · home = botão Pilotbox (PS)
 * x/y = analógico esquerdo (a cruz também conta) · rx/ry = analógico direito
 */
export type Pad = {
  x: number
  y: number
  rx: number
  ry: number
  a: boolean
  b: boolean
  c: boolean
  d: boolean
  l1: boolean
  r1: boolean
  l2: boolean
  r2: boolean
  start: boolean
  select: boolean
  home: boolean
}
export const EMPTY_PAD: Pad = { x: 0, y: 0, rx: 0, ry: 0, a: false, b: false, c: false, d: false, l1: false, r1: false, l2: false, r2: false, start: false, select: false, home: false }
export const BUTTONS = ["a", "b", "c", "d", "l1", "r1", "l2", "r2", "start", "select", "home"] as const
export type Btn = (typeof BUTTONS)[number]
/** aceita estados antigos/incompletos (ex.: comandos com a página antiga aberta) */
export const fixPad = (p: Partial<Pad>): Pad => ({ ...EMPTY_PAD, ...p })

export type ToTv =
  | { t: "pad"; p: Pad }
  | { t: "hello"; name: string }
  | { t: "ping"; at: number }
  | { t: "lat"; ms: number }
  // imagem de fundo enviada do telemóvel, em pedaços
  | { t: "img"; id: string; i: number; n: number; data: string }
  | { t: "text"; v: string; done?: boolean }
  // modo online: a box de um amigo envia os comandos de lá
  | { t: "rpads"; list: { lid: string; name: string; p: Pad }[] }
export type ToPhone =
  | { t: "welcome"; slot: number; color: string; team: number; name: string }
  | { t: "screen"; mode: "menu" | "game" | "end"; title?: string }
  // a TV está à espera de texto (pesquisa): o telemóvel mostra um campo para escrever
  | { t: "typing"; on: boolean; text?: string; label?: string }
  | { t: "buzz"; ms: number }
  | { t: "pong"; at: number }
  | { t: "full" }
  | { t: "kicked" }
  | { t: "cfg"; vibrate: boolean; deadzone: number }
  | { t: "imgok" }
  // modo online: o anfitrião envia o estado (lobby, jogo, fim) à box do amigo
  | { t: "sync"; mode: "lobby" | "game" | "end" | "menu"; host: string; minutes: number; gid: number; game: string; snd: number; sound?: "kick" | "goal" | "whistle" | "hit" | "boom" | "shoot" | "lap"; players: OnlinePlayer[]; s?: unknown }
  | { t: "imgfail"; why: string }

export const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
export const newCode = () => Array.from({ length: 5 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join("")
const ICE: RTCConfiguration = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] }
export const isLocal = () => new URLSearchParams(location.search).has("local")

function waitIce(pc: RTCPeerConnection, ms = 2500) {
  return new Promise<void>((res) => {
    if (pc.iceGatheringState === "complete") return res()
    const done = () => {
      pc.removeEventListener("icegatheringstatechange", check)
      res()
    }
    const check = () => pc.iceGatheringState === "complete" && done()
    pc.addEventListener("icegatheringstatechange", check)
    setTimeout(done, ms)
  })
}

// ---------------------------------------------------------------------------------
// TV
// ---------------------------------------------------------------------------------
export type OnlinePlayer = { id: string; name: string; team: 0 | 1; color: string; slot: number; label: string }
export type Remote = { id: string; name: string; send: (m: ToPhone) => void; via: "rtc" | "relay" | "local" }

export class TvHost {
  code = newCode()
  onJoin: (r: Remote) => void = () => {}
  onLeave: (id: string) => void = () => {}
  onMsg: (id: string, m: ToTv) => void = () => {}
  private stops: (() => void)[] = []
  private remotes = new Map<string, Remote>()

  async start() {
    if (isLocal()) return this.startLocal()
    const x = await fbReady()
    if (!x) throw new Error("sem firebase")
    const { doc, setDoc, collection, onSnapshot, updateDoc } = x.f
    await setDoc(doc(x.db, "consoles", this.code), { at: Date.now() })
    const known = new Set<string>()
    const unsub = onSnapshot(collection(x.db, "consoles", this.code, "peers"), (snap) => {
      snap.docChanges().forEach(async (ch) => {
        const id = ch.doc.id
        const d = ch.doc.data()
        if (ch.type === "removed") return this.drop(id)
        // estafeta: inputs a chegar pelo Firestore
        if (d.relay && d.pad && this.remotes.get(id)?.via === "relay") this.onMsg(id, { t: "pad", p: fixPad(d.pad) })
        if (known.has(id) || !d.offer) return
        known.add(id)
        const pc = new RTCPeerConnection(ICE)
        const ref = doc(x.db, "consoles", this.code, "peers", id)
        pc.ondatachannel = (ev) => {
          const ch = ev.channel
          if (ch.label === "rel") {
            // canal fiável (imagens, etc.)
            ch.onmessage = (e) => this.onMsg(id, JSON.parse(e.data))
            return
          }
          ch.onopen = () => {
            const r: Remote = { id, name: d.name || "Jogador", via: "rtc", send: (m) => ch.readyState === "open" && ch.send(JSON.stringify(m)) }
            this.remotes.set(id, r)
            this.onJoin(r)
          }
          ch.onmessage = (e) => {
            const m = JSON.parse(e.data) as ToTv
            this.onMsg(id, m.t === "pad" ? { t: "pad", p: fixPad(m.p) } : m)
          }
          ch.onclose = () => this.drop(id)
        }
        pc.onconnectionstatechange = () => ["failed", "closed"].includes(pc.connectionState) && this.drop(id)
        try {
          await pc.setRemoteDescription({ type: "offer", sdp: d.offer })
          await pc.setLocalDescription(await pc.createAnswer())
          await waitIce(pc)
          await updateDoc(ref, { answer: pc.localDescription?.sdp })
        } catch (e) {
          console.error("[tv] rtc", e)
        }
        this.stops.push(() => pc.close())
      })
      // pedidos de estafeta (WebRTC falhou do lado do telemóvel)
      snap.docs.forEach((dd) => {
        const d = dd.data()
        if (d.relay && !this.remotes.has(dd.id)) {
          const id = dd.id
          const r: Remote = {
            id,
            name: d.name || "Jogador",
            via: "relay",
            send: (m) => updateDoc(doc(x.db, "consoles", this.code, "peers", id), { down: m, downAt: Date.now() }).catch(() => {}),
          }
          this.remotes.set(id, r)
          this.onJoin(r)
        }
      })
    })
    this.stops.push(unsub)
  }

  private startLocal() {
    const bc = new BroadcastChannel(`playbox-${this.code}`)
    bc.onmessage = (e) => {
      const { from, m } = e.data as { from: string; m: ToTv | { t: "join"; name: string } | { t: "bye" } }
      if (m.t === "join") {
        const r: Remote = { id: from, name: m.name, via: "local", send: (msg) => bc.postMessage({ to: from, m: msg }) }
        this.remotes.set(from, r)
        this.onJoin(r)
      } else if (m.t === "bye") this.drop(from)
      else this.onMsg(from, m.t === "pad" ? { t: "pad", p: fixPad(m.p) } : m)
    }
    this.stops.push(() => bc.close())
  }

  private drop(id: string) {
    if (!this.remotes.has(id)) return
    this.remotes.delete(id)
    this.onLeave(id)
  }

  stop() {
    this.stops.forEach((s) => s())
    this.stops = []
  }
}

// ---------------------------------------------------------------------------------
// Telemóvel
// ---------------------------------------------------------------------------------
export class PhoneLink {
  id = Math.random().toString(36).slice(2, 10)
  via: "rtc" | "relay" | "local" | null = null
  onMsg: (m: ToPhone) => void = () => {}
  onState: (s: "connecting" | "open" | "closed" | "error") => void = () => {}
  private sendFn: (m: ToTv) => void = () => {}
  private stops: (() => void)[] = []
  private lastRelay = 0
  private pendingPad: Pad | null = null

  code: string
  name: string
  constructor(code: string, name: string) {
    this.code = code
    this.name = name
  }

  send(m: ToTv) {
    this.sendFn(m)
  }
  /** envio fiável (imagens). Devolve false se não for possível nesta ligação. */
  sendRel: (m: ToTv) => boolean = () => false
  get canSendBig() {
    return this.via === "rtc" || this.via === "local"
  }

  async connect() {
    this.onState("connecting")
    if (isLocal()) return this.connectLocal()
    const x = await fbReady()
    if (!x) return this.onState("error")
    const { doc, getDoc, setDoc, onSnapshot, updateDoc, deleteDoc } = x.f
    const consoleSnap = await getDoc(doc(x.db, "consoles", this.code)).catch(() => null)
    if (!consoleSnap || !consoleSnap.exists()) return this.onState("error")
    const ref = doc(x.db, "consoles", this.code, "peers", this.id)
    const pc = new RTCPeerConnection(ICE)
    const ch = pc.createDataChannel("pad", { ordered: false, maxRetransmits: 0 })
    const rel = pc.createDataChannel("rel")
    this.sendRel = (m) => {
      if (rel.readyState !== "open") return false
      rel.send(JSON.stringify(m))
      return true
    }
    let opened = false
    ch.onopen = () => {
      opened = true
      this.via = "rtc"
      this.sendFn = (m) => ch.readyState === "open" && ch.send(JSON.stringify(m))
      this.send({ t: "hello", name: this.name })
      this.onState("open")
    }
    ch.onmessage = (e) => this.onMsg(JSON.parse(e.data))
    ch.onclose = () => this.onState("closed")
    await pc.setLocalDescription(await pc.createOffer())
    await waitIce(pc)
    await setDoc(ref, { name: this.name, offer: pc.localDescription?.sdp, at: Date.now() })
    const unsub = onSnapshot(ref, async (s) => {
      const d = s.data()
      if (!d) return
      if (d.answer && !pc.currentRemoteDescription) await pc.setRemoteDescription({ type: "answer", sdp: d.answer }).catch(() => {})
      if (this.via === "relay" && d.down && d.downAt) this.onMsg(d.down as ToPhone)
    })
    this.stops.push(unsub, () => pc.close(), () => void deleteDoc(ref).catch(() => {}))
    // sem ligação direta em 7 s: usa o Firestore como estafeta
    setTimeout(async () => {
      if (opened) return
      pc.close()
      this.via = "relay"
      await updateDoc(ref, { relay: true }).catch(() => {})
      this.sendFn = (m) => {
        if (m.t !== "pad") return
        this.pendingPad = m.p
        const wait = 90 - (Date.now() - this.lastRelay)
        if (wait > 0) return
        this.lastRelay = Date.now()
        updateDoc(ref, { pad: this.pendingPad, padAt: Date.now() }).catch(() => {})
      }
      this.onState("open")
    }, 7000)
  }

  private connectLocal() {
    const bc = new BroadcastChannel(`playbox-${this.code}`)
    bc.onmessage = (e) => {
      const { to, m } = e.data as { to?: string; m: ToPhone }
      if (to === this.id) this.onMsg(m)
    }
    this.via = "local"
    this.sendFn = (m) => bc.postMessage({ from: this.id, m })
    this.sendRel = (m) => (bc.postMessage({ from: this.id, m }), true)
    bc.postMessage({ from: this.id, m: { t: "join", name: this.name } })
    this.onState("open")
    const bye = () => bc.postMessage({ from: this.id, m: { t: "bye" } })
    window.addEventListener("pagehide", bye)
    this.stops.push(() => {
      bye()
      bc.close()
    })
  }

  close() {
    this.stops.forEach((s) => s())
    this.stops = []
  }
}

// ---------------------------------------------------------------------------------
// Comandos ligados ao aparelho da TV (PS4/Xbox) e teclado
// ---------------------------------------------------------------------------------
export type LocalPad = { id: string; pad: Pad; label: string; type: "ps" | "xbox" | "other" }
export function padType(name: string): LocalPad["type"] {
  const n = name.toLowerCase()
  if (/054c|sony|playstation|dualshock|dualsense|wireless controller/.test(n)) return "ps"
  if (/045e|xbox|xinput|microsoft/.test(n)) return "xbox"
  return "other"
}
export function padLabel(name: string) {
  const n = name.toLowerCase()
  if (/dualsense|0ce6/.test(n)) return "DualSense (PS5)"
  if (/054c|sony|playstation|dualshock|wireless controller/.test(n)) return "DualShock 4 (PS4)"
  if (/045e|xbox|xinput|microsoft/.test(n)) return "Comando Xbox"
  if (/switch|057e|nintendo/.test(n)) return "Comando Nintendo"
  return "Comando"
}

// comandos lidos pela app Android (o lado nativo envia o estado para aqui)
type NativePadMsg = { id: number; name: string; b: number[]; a: number[] }
const nativePads = new Map<number, NativePadMsg>()
if (typeof window !== "undefined") {
  ;(window as unknown as { __pbPad: (m: NativePadMsg) => void }).__pbPad = (m) => {
    nativePads.set(m.id, m)
    // guarda os botões carregados até à próxima leitura (toques muito rápidos)
    const t = nativeTapped.get(m.id) ?? new Set<number>()
    m.b.forEach((v, i) => v && t.add(i))
    nativeTapped.set(m.id, t)
  }
}
const nativeTapped = new Map<number, Set<number>>()

/**
 * Põe qualquer comando no esquema "standard" (✕=0, ○=1, □=2, △=3, L1, R1, L2, R2, SHARE, OPTIONS, L3, R3, cruz 12-15, PS=16).
 * Alguns comandos por Bluetooth (PS4/PS5 no Windows, sobretudo com o Steam aberto) chegam "em bruto", com outra ordem
 * e com a cruz num eixo — sem isto ligavam mas não mexiam.
 */
function toStandard(gp: Gamepad): { axes: number[]; btn: (i: number) => boolean } {
  const pressed = (i: number) => !!gp.buttons[i]?.pressed || (gp.buttons[i]?.value ?? 0) > 0.5
  if (gp.mapping === "standard") return { axes: [gp.axes[0] ?? 0, gp.axes[1] ?? 0, gp.axes[2] ?? 0, gp.axes[3] ?? 0], btn: pressed }
  const sony = /054c|sony|wireless controller|dualsense|dualshock/i.test(gp.id)
  // cruz num eixo "hat" (normalmente o 9): -1 = cima, depois em passos de 2/7 no sentido dos ponteiros; fora de [-1,1] = solta
  let hatAxis = -1
  for (const i of [9, 6, 7, 8, 10]) {
    const v = gp.axes[i]
    if (v !== undefined && (v > 1.05 || v < -1.05 || Math.abs((((v + 1) * 7) / 2) % 1) < 0.08)) {
      hatAxis = i
      break
    }
  }
  const hat = hatAxis >= 0 ? gp.axes[hatAxis] : 2
  const dir = hat >= -1.05 && hat <= 1.05 ? Math.round(((hat + 1) * 7) / 2) % 8 : -1 // 0 cima … 7 cima-esquerda
  const up = dir === 7 || dir === 0 || dir === 1
  const right = dir >= 1 && dir <= 3
  const down = dir >= 3 && dir <= 5
  const left = dir >= 5 && dir <= 7
  if (sony) {
    // ordem em bruto da Sony: □ ✕ ○ △ L1 R1 L2 R2 SHARE OPTIONS L3 R3 PS TOUCHPAD; analógico direito nos eixos 2 e 5
    const raw = [1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11]
    const trig = (a: number) => (gp.axes[a] ?? -1) > 0
    return {
      axes: [gp.axes[0] ?? 0, gp.axes[1] ?? 0, gp.axes[2] ?? 0, gp.axes[5] ?? 0],
      btn: (i) =>
        i < 12
          ? pressed(raw[i]) || (i === 6 && trig(3)) || (i === 7 && trig(4))
          : i === 12
            ? up
            : i === 13
              ? down
              : i === 14
                ? left
                : i === 15
                  ? right
                  : i === 16
                    ? pressed(12)
                    : false,
    }
  }
  return {
    axes: [gp.axes[0] ?? 0, gp.axes[1] ?? 0, gp.axes[2] ?? 0, gp.axes[3] ?? 0],
    btn: (i) => (i >= 12 && i <= 15 && hatAxis >= 0 ? [up, down, left, right][i - 12] : pressed(i)),
  }
}

export function readGamepads(): LocalPad[] {
  const out: LocalPad[] = []
  for (const m of nativePads.values()) {
    const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : v)
    const tap = nativeTapped.get(m.id)
    nativeTapped.delete(m.id)
    const btn = (i: number) => !!m.b[i] || !!tap?.has(i)
    let x = dz(m.a[0] ?? 0)
    let y = dz(m.a[1] ?? 0)
    if (btn(14)) x = -1
    if (btn(15)) x = 1
    if (btn(12)) y = -1
    if (btn(13)) y = 1
    out.push({
      id: `na${m.id}`,
      label: padLabel(m.name),
      type: padType(m.name),
      pad: { x, y, rx: dz(m.a[2] ?? 0), ry: dz(m.a[3] ?? 0), a: btn(0), b: btn(1), c: btn(2), d: btn(3), l1: btn(4), r1: btn(5), l2: btn(6), r2: btn(7), select: btn(8), start: btn(9), home: btn(16) },
    })
  }
  if (nativePads.size) return out
  const gps = navigator.getGamepads ? navigator.getGamepads() : []
  for (const gp of gps) {
    if (!gp || !gp.connected) continue
    const m = toStandard(gp)
    const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : v)
    const btn = (i: number) => m.btn(i)
    let x = dz(m.axes[0])
    let y = dz(m.axes[1])
    // cruz digital
    if (btn(14)) x = -1
    if (btn(15)) x = 1
    if (btn(12)) y = -1
    if (btn(13)) y = 1
    out.push({
      id: `gp${gp.index}`,
      label: padLabel(gp.id),
      type: padType(gp.id),
      pad: {
        x,
        y,
        rx: dz(m.axes[2]),
        ry: dz(m.axes[3]),
        a: btn(0),
        b: btn(1),
        c: btn(2),
        d: btn(3),
        l1: btn(4),
        r1: btn(5),
        l2: btn(6),
        r2: btn(7),
        select: btn(8),
        start: btn(9),
        home: btn(16),
      },
    })
  }
  return out
}

const KEY_TO_CODE: Record<string, string> = { " ": "Space", Shift: "ShiftLeft", Control: "ControlRight", Escape: "Escape", Enter: "Enter", Backspace: "Backspace", ArrowUp: "ArrowUp", ArrowDown: "ArrowDown", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight" }
const keys = new Set<string>()
const tapped = new Set<string>() // teclas carregadas desde a última leitura (toques muito rápidos)
if (typeof window !== "undefined") {
  const codeOf = (e: KeyboardEvent) => e.code || KEY_TO_CODE[e.key] || (e.key.length === 1 ? `Key${e.key.toUpperCase()}` : e.key)
  window.addEventListener("keydown", (e) => {
    keys.add(codeOf(e))
    tapped.add(codeOf(e))
  })
  window.addEventListener("keyup", (e) => keys.delete(codeOf(e)))
  window.addEventListener("blur", () => keys.clear())
}
/** teclado: jogador 1 = WASD, Espaço ✕, Shift ○, Q □, E △, Esc OPTIONS, H início
 *  jogador 2 = setas, Enter ✕, Backspace ○ */
export function readKeyboard(): LocalPad[] {
  const t = new Set(tapped)
  tapped.clear()
  const k = (c: string) => keys.has(c) || t.has(c)
  const p1: Pad = {
    ...EMPTY_PAD,
    x: (k("KeyD") ? 1 : 0) - (k("KeyA") ? 1 : 0),
    y: (k("KeyS") ? 1 : 0) - (k("KeyW") ? 1 : 0),
    a: k("Space"),
    b: k("ShiftLeft"),
    c: k("KeyQ"),
    d: k("KeyE"),
    r2: k("KeyR"),
    start: k("Escape"),
    home: k("KeyH"),
  }
  const p2: Pad = {
    ...EMPTY_PAD,
    x: (k("ArrowRight") ? 1 : 0) - (k("ArrowLeft") ? 1 : 0),
    y: (k("ArrowDown") ? 1 : 0) - (k("ArrowUp") ? 1 : 0),
    a: k("Enter"),
    b: k("Backspace") || k("ControlRight"),
  }
  return [
    { id: "kb1", pad: p1, label: "Teclado (WASD)", type: "other" },
    { id: "kb2", pad: p2, label: "Teclado (setas)", type: "other" },
  ]
}
export const clearKeys = () => (keys.clear(), tapped.clear())
export const padActive = (p: Pad) => p.x !== 0 || p.y !== 0 || BUTTONS.some((b) => p[b])
