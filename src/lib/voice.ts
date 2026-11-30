// Conversa de voz com amigos (como a "party" da PS): até 6 pessoas, ligação direta entre as boxes (WebRTC).
// O Firebase só serve para as boxes se encontrarem; o som vai direto de box para box.
import { createStore } from "@/lib/mini-store"
import * as social from "@/lib/social"

export type VoiceMember = { id: string; name: string; avatar: number; speaking: boolean; muted: boolean; me: boolean; connected: boolean }
export const voice = createStore<{ code: string | null; members: VoiceMember[]; muted: boolean; error: string }>({ code: null, members: [], muted: false, error: "" })

const ICE: RTCConfiguration = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] }
type Peer = { pc: RTCPeerConnection; audio?: HTMLAudioElement; level?: () => number; state: string }
let peers = new Map<string, Peer>()
let mic: MediaStream | null = null
let micLevel: (() => number) | null = null
let unsubs: (() => void)[] = []
let beat = 0 as ReturnType<typeof setInterval> | 0
let meter = 0 as ReturnType<typeof setInterval> | 0
let membersRaw: Record<string, { name: string; avatar: number; at: number; muted?: boolean }> = {}
let ctx: AudioContext | null = null

const newCode = () => Array.from({ length: 5 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("")
function analyser(stream: MediaStream) {
  try {
    ctx ??= new AudioContext()
    const a = ctx.createAnalyser()
    a.fftSize = 512
    ctx.createMediaStreamSource(stream).connect(a)
    const buf = new Uint8Array(a.frequencyBinCount)
    return () => {
      a.getByteFrequencyData(buf)
      let s = 0
      for (const v of buf) s += v
      return s / buf.length
    }
  } catch {
    return () => 0
  }
}
function waitIce(pc: RTCPeerConnection) {
  return new Promise<void>((res) => {
    if (pc.iceGatheringState === "complete") return res()
    const t = setTimeout(res, 3000)
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") (clearTimeout(t), res())
    })
  })
}
function render() {
  const c = social.conn()
  const now = Date.now()
  const list: VoiceMember[] = Object.entries(membersRaw)
    .filter(([id, m]) => id === c?.me.id || now - m.at < 90_000)
    .map(([id, m]) => {
      const me = id === c?.me.id
      const p = peers.get(id)
      const lvl = me ? (micLevel?.() ?? 0) : (p?.level?.() ?? 0)
      return { id, name: m.name, avatar: m.avatar, muted: me ? voice.get().muted : !!m.muted, me, connected: me || p?.state === "connected", speaking: lvl > 18 && !(me && voice.get().muted) }
    })
  voice.set({ ...voice.get(), members: list })
}
function makePeer(other: string): Peer {
  const pc = new RTCPeerConnection(ICE)
  const peer: Peer = { pc, state: "new" }
  for (const t of mic?.getTracks() ?? []) pc.addTrack(t, mic!)
  pc.ontrack = (e) => {
    const st = e.streams[0] ?? new MediaStream([e.track])
    const a = new Audio()
    a.srcObject = st
    a.autoplay = true
    a.play().catch(() => {})
    peer.audio = a
    peer.level = analyser(st)
  }
  pc.onconnectionstatechange = () => {
    peer.state = pc.connectionState
    render()
  }
  peers.set(other, peer)
  return peer
}
function dropPeer(id: string) {
  const p = peers.get(id)
  if (!p) return
  p.pc.close()
  p.audio?.pause()
  peers.delete(id)
}

/** começa uma conversa nova (devolve o código para convidar) ou entra numa com o código */
export async function joinParty(code?: string): Promise<string | null> {
  const c = social.conn()
  if (!c) {
    voice.set({ ...voice.get(), error: "Cria primeiro o teu ID online (Amigos)" })
    return null
  }
  await leaveParty()
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  } catch {
    voice.set({ ...voice.get(), error: "Não consegui usar o microfone. Liga um microfone/headset e dá permissão." })
    return null
  }
  micLevel = analyser(mic)
  const { db, f, me } = c
  const id = (code ?? newCode()).toUpperCase()
  const ref = f.doc(db, "parties", id)
  try {
    await f.setDoc(ref, { members: { [me.id]: { name: me.name, avatar: me.avatar, at: Date.now(), muted: false } }, at: f.serverTimestamp(), ...(code ? {} : { host: me.id }) }, { merge: true })
  } catch {
    voice.set({ ...voice.get(), error: "Não consegui entrar na conversa" })
    return null
  }
  voice.set({ code: id, members: [], muted: false, error: "" })
  // quem está na conversa
  unsubs.push(
    f.onSnapshot(ref, async (snap) => {
      membersRaw = (snap.data()?.members as typeof membersRaw) ?? {}
      const now = Date.now()
      const alive = Object.entries(membersRaw).filter(([mid, m]) => mid !== me.id && now - m.at < 90_000).map(([mid]) => mid)
      for (const pid of [...peers.keys()]) if (!alive.includes(pid)) dropPeer(pid)
      // quem tem o ID "menor" faz a chamada
      for (const other of alive) {
        if (peers.has(other) || me.id > other) continue
        const p = makePeer(other)
        await p.pc.setLocalDescription(await p.pc.createOffer())
        await waitIce(p.pc)
        await f.setDoc(f.doc(db, "parties", id, "sig", `${me.id}_${other}`), { offer: p.pc.localDescription?.sdp ?? "", answer: "", at: Date.now() }).catch(() => {})
      }
      render()
    }),
  )
  // ofertas e respostas
  unsubs.push(
    f.onSnapshot(f.collection(db, "parties", id, "sig"), async (qs) => {
      for (const d of qs.docs) {
        const [from, to] = d.id.split("_")
        const v = d.data() as { offer: string; answer: string }
        if (to === me.id && v.offer && !v.answer) {
          if (peers.has(from) && peers.get(from)!.pc.signalingState !== "stable") continue
          dropPeer(from)
          const p = makePeer(from)
          await p.pc.setRemoteDescription({ type: "offer", sdp: v.offer })
          await p.pc.setLocalDescription(await p.pc.createAnswer())
          await waitIce(p.pc)
          await f.updateDoc(d.ref, { answer: p.pc.localDescription?.sdp ?? "" }).catch(() => {})
        }
        if (from === me.id && v.answer) {
          const p = peers.get(to)
          if (p && p.pc.signalingState === "have-local-offer") await p.pc.setRemoteDescription({ type: "answer", sdp: v.answer }).catch(() => {})
        }
      }
    }),
  )
  beat = setInterval(() => f.updateDoc(ref, { [`members.${me.id}.at`]: Date.now() }).catch(() => {}), 30_000)
  meter = setInterval(render, 250)
  return id
}

export function setMuted(m: boolean) {
  for (const t of mic?.getAudioTracks() ?? []) t.enabled = !m
  voice.set({ ...voice.get(), muted: m })
  const c = social.conn()
  const code = voice.get().code
  if (c && code) c.f.updateDoc(c.f.doc(c.db, "parties", code), { [`members.${c.me.id}.muted`]: m }).catch(() => {})
}

export async function leaveParty() {
  const c = social.conn()
  const code = voice.get().code
  for (const u of unsubs) u()
  unsubs = []
  clearInterval(beat)
  clearInterval(meter)
  for (const id of [...peers.keys()]) dropPeer(id)
  peers = new Map()
  for (const t of mic?.getTracks() ?? []) t.stop()
  mic = null
  micLevel = null
  if (c && code) {
    await c.f.updateDoc(c.f.doc(c.db, "parties", code), { [`members.${c.me.id}`]: c.f.deleteField() }).catch(() => {})
    for (const other of Object.keys(membersRaw)) {
      c.f.deleteDoc(c.f.doc(c.db, "parties", code, "sig", `${c.me.id}_${other}`)).catch(() => {})
      c.f.deleteDoc(c.f.doc(c.db, "parties", code, "sig", `${other}_${c.me.id}`)).catch(() => {})
    }
  }
  membersRaw = {}
  voice.set({ code: null, members: [], muted: false, error: "" })
}
