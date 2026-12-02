// "O meu PC": um PC em casa (anfitrião) transmite o ecrã e o som para outra Pilotbox (por ex. no browser da escola),
// e recebe de volta o comando, o teclado e o rato. Ligação direta WebRTC; o Firestore só serve para se encontrarem
// (o mesmo sítio que os comandos do telemóvel usam). Só quem souber o código E o PIN vê e controla o PC.
import { fbReady } from "@/lib/fb"
import { hostBridge } from "@/lib/native"
import { ALPHA, newCode, readGamepads, type Pad } from "@/console/net"

const ICE: RTCConfiguration = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }] }
const HOST_KEY = "pilotbox:pchost"
const CLIENT_KEY = "pilotbox:mypc"

function waitIce(pc: RTCPeerConnection, ms = 3000) {
  return new Promise<void>((res) => {
    if (pc.iceGatheringState === "complete") return res()
    const t = setTimeout(res, ms)
    pc.addEventListener("icegatheringstatechange", () => pc.iceGatheringState === "complete" && (clearTimeout(t), res()))
  })
}

// ------------------------------------------------------------------ anfitrião (o PC de casa, app de Windows)
export type HostCfg = { on: boolean; code: string; pin: string }
export function hostCfg(): HostCfg {
  try {
    const v = JSON.parse(localStorage.getItem(HOST_KEY) || "null")
    if (v?.code && v?.pin) return v
  } catch {}
  const pin = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => String(b % 10)).join("")
  const v = { on: false, code: newCode(), pin }
  localStorage.setItem(HOST_KEY, JSON.stringify(v))
  return v
}
export function saveHostCfg(v: HostCfg) {
  localStorage.setItem(HOST_KEY, JSON.stringify(v))
}

type Client = { id: string; pc: RTCPeerConnection; authed: boolean; keys: Set<number>; btns: Set<number> }
export class PcHost {
  cfg = hostCfg()
  onChange: (n: number, who: string) => void = () => {}
  private stops: (() => void)[] = []
  private clients = new Map<string, Client>()
  private stream: MediaStream | null = null
  private fails = 0
  private lockUntil = 0

  async start() {
    const b = hostBridge()
    if (!b) throw new Error("só na app de Windows")
    await b.setHosting(true)
    const x = await fbReady()
    if (!x) throw new Error("sem ligação")
    const { doc, setDoc, getDoc, collection, onSnapshot, updateDoc, deleteDoc } = x.f
    const cref = doc(x.db, "consoles", this.cfg.code)
    if (!(await getDoc(cref).catch(() => null))?.exists()) await setDoc(cref, { at: Date.now() })
    const known = new Set<string>()
    const unsub = onSnapshot(collection(x.db, "consoles", this.cfg.code, "peers"), (snap) => {
      snap.docChanges().forEach(async (ch) => {
        const id = ch.doc.id
        const d = ch.doc.data()
        if (ch.type === "removed" || known.has(id) || !d.offer || Date.now() - (d.at ?? 0) > 120_000) return
        known.add(id)
        const ref = doc(x.db, "consoles", this.cfg.code, "peers", id)
        try {
          const ans = await this.accept(id, d.offer)
          await updateDoc(ref, { answer: ans })
          setTimeout(() => void deleteDoc(ref).catch(() => {}), 30_000)
        } catch (e) {
          console.error("[pc-host]", e)
        }
      })
    })
    this.stops.push(unsub)
  }

  private async media() {
    if (this.stream?.active) return this.stream
    const id = await hostBridge()!.source()
    const video = { mandatory: { chromeMediaSource: "desktop", chromeMediaSourceId: id, maxWidth: 1920, maxHeight: 1080, maxFrameRate: 60 } }
    let s: MediaStream
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: "desktop" } }, video } as unknown as MediaStreamConstraints)
    } catch {
      s = await navigator.mediaDevices.getUserMedia({ audio: false, video } as unknown as MediaStreamConstraints)
    }
    for (const t of s.getVideoTracks()) t.contentHint = "motion"
    this.stream = s
    return s
  }

  private async accept(id: string, offer: string) {
    const pc = new RTCPeerConnection(ICE)
    const c: Client = { id, pc, authed: false, keys: new Set(), btns: new Set() }
    const b = hostBridge()!
    await pc.setRemoteDescription({ type: "offer", sdp: offer })
    for (const t of pc.getTransceivers()) t.direction = "sendonly"
    pc.ondatachannel = (ev) => {
      const ch = ev.channel
      if (ch.label === "ctl") {
        ch.onclose = () => this.drop(id)
        ch.onmessage = async (e) => {
          const m = JSON.parse(e.data)
          if (m.t === "auth") {
            if (Date.now() < this.lockUntil) {
              ch.send(JSON.stringify({ t: "err", why: "Demasiadas tentativas com o PIN errado. Espera 10 minutos." }))
              setTimeout(() => pc.close(), 400)
              return
            }
            if (String(m.pin) !== this.cfg.pin) {
              if (++this.fails >= 5) {
                this.fails = 0
                this.lockUntil = Date.now() + 10 * 60_000
              }
              ch.send(JSON.stringify({ t: "bad" }))
              setTimeout(() => pc.close(), 400)
              return
            }
            try {
              const s = await this.media()
              for (const t of pc.getTransceivers()) {
                const tr = t.receiver.track.kind === "video" ? s.getVideoTracks()[0] : s.getAudioTracks()[0]
                if (!tr) continue
                await t.sender.replaceTrack(tr)
                if (tr.kind === "video") {
                  const p = t.sender.getParameters()
                  p.encodings = p.encodings?.length ? p.encodings : [{}]
                  p.encodings[0].maxBitrate = 12_000_000
                  p.encodings[0].maxFramerate = 60
                  ;(p as RTCRtpSendParameters & { degradationPreference?: string }).degradationPreference = "maintain-framerate"
                  await t.sender.setParameters(p).catch(() => {})
                }
              }
              c.authed = true
              this.clients.set(id, c)
              this.onChange(this.clients.size, m.name || "")
              const st = await b.status()
              ch.send(JSON.stringify({ t: "ok", pad: st.pad }))
            } catch (err) {
              ch.send(JSON.stringify({ t: "err", why: String(err).slice(0, 120) }))
            }
            return
          }
          if (!c.authed) return
          if (m.t === "k" && Number.isInteger(m.c)) {
            m.d ? c.keys.add(m.c) : c.keys.delete(m.c)
            b.inject(`K ${m.c} ${m.d ? 1 : 0}`)
          }
          if (m.t === "m") b.inject(`M ${Math.round(m.x) | 0} ${Math.round(m.y) | 0}`)
          if (m.t === "b") {
            m.d ? c.btns.add(m.b) : c.btns.delete(m.b)
            b.inject(`B ${m.b | 0} ${m.d ? 1 : 0}`)
          }
          if (m.t === "w") b.inject(`W ${Math.round(m.d) | 0}`)
        }
      }
      if (ch.label === "pad")
        ch.onmessage = (e) => {
          if (!c.authed) return
          const a = JSON.parse(e.data) as number[]
          if (Array.isArray(a) && a.length === 7) b.inject(`P ${a.map((v) => Math.round(v) | 0).join(" ")}`)
        }
    }
    pc.onconnectionstatechange = () => {
      if (["failed", "closed", "disconnected"].includes(pc.connectionState)) this.drop(id)
    }
    await pc.setLocalDescription(await pc.createAnswer())
    await waitIce(pc)
    this.stops.push(() => pc.close())
    return pc.localDescription!.sdp
  }

  private drop(id: string) {
    const c = this.clients.get(id)
    if (!c) return
    const b = hostBridge()!
    // solta tudo o que ficou carregado
    for (const k of c.keys) b.inject(`K ${k} 0`)
    for (const k of c.btns) b.inject(`B ${k} 0`)
    b.inject("P 0 0 0 0 0 0 0")
    c.pc.close()
    this.clients.delete(id)
    this.onChange(this.clients.size, "")
    if (!this.clients.size) {
      this.stream?.getTracks().forEach((t) => t.stop())
      this.stream = null
    }
  }

  stop() {
    for (const id of [...this.clients.keys()]) this.drop(id)
    this.stops.forEach((s) => s())
    this.stops = []
    void hostBridge()?.setHosting(false)
  }
}

// ------------------------------------------------------------------ cliente (qualquer browser / box)
export function savedPc(): { code: string; pin: string } | null {
  try {
    return JSON.parse(localStorage.getItem(CLIENT_KEY) || "null")
  } catch {
    return null
  }
}
export function savePc(v: { code: string; pin: string } | null) {
  if (v) localStorage.setItem(CLIENT_KEY, JSON.stringify(v))
  else localStorage.removeItem(CLIENT_KEY)
}
export const validCode = (c: string) => c.length === 5 && [...c].every((ch) => ALPHA.includes(ch))

export class PcClient {
  pc: RTCPeerConnection | null = null
  onStream: (s: MediaStream) => void = () => {}
  onState: (s: "connecting" | "auth" | "ok" | "bad" | "notfound" | "failed" | "closed", info?: { pad?: boolean; why?: string }) => void = () => {}
  private ctl: RTCDataChannel | null = null
  private padCh: RTCDataChannel | null = null
  private stops: (() => void)[] = []

  async connect(code: string, pin: string) {
    this.onState("connecting")
    const x = await fbReady()
    if (!x) return this.onState("failed", { why: "Sem ligação à internet" })
    const { doc, getDoc, setDoc, onSnapshot, deleteDoc } = x.f
    const cs = await getDoc(doc(x.db, "consoles", code)).catch(() => null)
    if (!cs?.exists()) return this.onState("notfound")
    const pc = new RTCPeerConnection(ICE)
    this.pc = pc
    const vt = pc.addTransceiver("video", { direction: "recvonly" })
    pc.addTransceiver("audio", { direction: "recvonly" })
    // H.264 primeiro: a maioria dos PCs descodifica-o na placa gráfica (menos atraso)
    try {
      const caps = RTCRtpReceiver.getCapabilities("video")?.codecs ?? []
      const h264 = caps.filter((c) => /h264/i.test(c.mimeType))
      if (h264.length) vt.setCodecPreferences([...h264, ...caps.filter((c) => !/h264/i.test(c.mimeType))])
    } catch {}
    const stream = new MediaStream()
    pc.ontrack = (e) => {
      stream.addTrack(e.track)
      try {
        ;(e.receiver as RTCRtpReceiver & { jitterBufferTarget?: number; playoutDelayHint?: number }).jitterBufferTarget = 0
        ;(e.receiver as RTCRtpReceiver & { playoutDelayHint?: number }).playoutDelayHint = 0
      } catch {}
      this.onStream(stream)
    }
    const ctl = pc.createDataChannel("ctl")
    const pad = pc.createDataChannel("pad", { ordered: false, maxRetransmits: 0 })
    this.ctl = ctl
    this.padCh = pad
    let opened = false
    ctl.onopen = () => {
      opened = true
      this.onState("auth")
      ctl.send(JSON.stringify({ t: "auth", pin, name: navigator.platform }))
    }
    ctl.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.t === "ok") this.onState("ok", { pad: m.pad })
      if (m.t === "bad") this.onState("bad")
      if (m.t === "err") this.onState("failed", { why: m.why })
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") this.onState("failed", { why: "A rede bloqueou a ligação direta ao teu PC" })
      if (pc.connectionState === "disconnected" || pc.connectionState === "closed") this.onState("closed")
    }
    await pc.setLocalDescription(await pc.createOffer())
    await waitIce(pc)
    const pid = Math.random().toString(36).slice(2, 10)
    const ref = doc(x.db, "consoles", code, "peers", pid)
    await setDoc(ref, { name: "pc", offer: pc.localDescription?.sdp, at: Date.now() })
    const unsub = onSnapshot(ref, async (s) => {
      const d = s.data()
      if (d?.answer && !pc.currentRemoteDescription) await pc.setRemoteDescription({ type: "answer", sdp: d.answer }).catch(() => {})
    })
    this.stops.push(unsub, () => void deleteDoc(ref).catch(() => {}))
    setTimeout(() => {
      if (!opened) this.onState("failed", { why: "O teu PC não respondeu. Está ligado, com a Pilotbox aberta e \"O meu PC\" ativo?" })
    }, 20_000)
  }

  send(m: object) {
    if (this.ctl?.readyState === "open") this.ctl.send(JSON.stringify(m))
  }
  private lastPad = ""
  private lastPadAt = 0
  /** lê os comandos ligados a este aparelho e envia-os como um comando Xbox */
  pumpPad(skipHome = true): Pad | null {
    const p = readGamepads()[0]?.pad ?? null
    if (!p || this.padCh?.readyState !== "open") return p
    const ax = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v * 32767)))
    let m = 0
    if (p.a) m |= 1
    if (p.b) m |= 2
    if (p.c) m |= 4
    if (p.d) m |= 8
    if (p.l1) m |= 16
    if (p.r1) m |= 32
    if (p.start) m |= 64
    if (p.select) m |= 128
    if (p.home && !skipHome) m |= 256
    const arr = [ax(p.x), ax(-p.y), ax(p.rx), ax(-p.ry), p.l2 ? 255 : 0, p.r2 ? 255 : 0, m]
    const s = arr.join(",")
    const now = performance.now()
    if (s !== this.lastPad || now - this.lastPadAt > 100) {
      this.lastPad = s
      this.lastPadAt = now
      this.padCh.send(JSON.stringify(arr))
    }
    return p
  }

  close() {
    this.stops.forEach((s) => s())
    this.stops = []
    this.pc?.close()
    this.pc = null
  }
}

/** teclas do browser → códigos de tecla do Windows */
export function vkOf(code: string): number | null {
  if (/^Key[A-Z]$/.test(code)) return code.charCodeAt(3)
  if (/^Digit\d$/.test(code)) return 48 + +code[5]
  if (/^F([1-9]|1[0-2])$/.test(code)) return 111 + +code.slice(1)
  if (/^Numpad\d$/.test(code)) return 96 + +code[6]
  const map: Record<string, number> = {
    Enter: 13, NumpadEnter: 13, Escape: 27, Space: 32, Backspace: 8, Tab: 9, ShiftLeft: 160, ShiftRight: 161, ControlLeft: 162, ControlRight: 163,
    AltLeft: 164, AltRight: 165, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, CapsLock: 20, Delete: 46, Insert: 45, Home: 36, End: 35,
    PageUp: 33, PageDown: 34, Minus: 189, Equal: 187, BracketLeft: 219, BracketRight: 221, Backslash: 220, Semicolon: 186, Quote: 222, Comma: 188,
    Period: 190, Slash: 191, Backquote: 192, IntlBackslash: 226, NumpadAdd: 107, NumpadSubtract: 109, NumpadMultiply: 106, NumpadDivide: 111, NumpadDecimal: 110,
  }
  return map[code] ?? null
}
