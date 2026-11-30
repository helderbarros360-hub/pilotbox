// Sons simples gerados no momento (sem ficheiros de áudio).
let ctx: AudioContext | null = null
const ac = () => {
  if (!ctx) {
    try {
      ctx = new AudioContext()
    } catch {
      return null
    }
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {})
  return ctx
}

import { settings } from "./settings"
const level = () => (settings.get().sfx ? settings.get().volume / 70 : 0)

function tone(freq: number, ms: number, type: OscillatorType = "sine", vol = 0.15, slide = 0) {
  const a = ac()
  if (!a || !level()) return
  vol *= level()
  const o = a.createOscillator()
  const g = a.createGain()
  o.type = type
  o.frequency.value = freq
  if (slide) o.frequency.linearRampToValueAtTime(freq + slide, a.currentTime + ms / 1000)
  g.gain.value = vol
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + ms / 1000)
  o.connect(g).connect(a.destination)
  o.start()
  o.stop(a.currentTime + ms / 1000)
}

function noise(ms: number, vol = 0.2) {
  const a = ac()
  if (!a || !level()) return
  vol *= level()
  const len = Math.floor((a.sampleRate * ms) / 1000)
  const buf = a.createBuffer(1, len, a.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len)
  const src = a.createBufferSource()
  const g = a.createGain()
  g.gain.value = vol
  src.buffer = buf
  src.connect(g).connect(a.destination)
  src.start()
}

export const sfx = {
  boot: () => [262, 392, 523, 784].forEach((f, i) => setTimeout(() => tone(f, 420, "triangle", 0.1), i * 140)),
  back: () => tone(420, 70, "triangle", 0.07),
  tick: () => tone(660, 60, "square", 0.05),
  select: () => (tone(520, 90, "triangle", 0.12), setTimeout(() => tone(780, 120, "triangle", 0.12), 80)),
  no: () => tone(180, 160, "sawtooth", 0.06),
  join: () => (tone(440, 80, "triangle", 0.1), setTimeout(() => tone(880, 120, "triangle", 0.1), 70)),
  kick: () => (noise(60, 0.25), tone(140, 80, "sine", 0.25, -60)),
  shoot: () => (noise(90, 0.18), tone(320, 90, "square", 0.06, -200)),
  hit: () => (noise(70, 0.22), tone(200, 60, "sawtooth", 0.08, -80)),
  boom: () => (noise(500, 0.32), tone(90, 420, "sine", 0.3, -50)),
  lap: () => [660, 880].forEach((f, i) => setTimeout(() => tone(f, 120, "triangle", 0.1), i * 110)),
  whistle: () => (tone(2200, 260, "sine", 0.08), setTimeout(() => tone(2300, 380, "sine", 0.08), 300)),
  goal: () => {
    noise(900, 0.18)
    ;[523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 260, "triangle", 0.14), i * 120))
  },
}
