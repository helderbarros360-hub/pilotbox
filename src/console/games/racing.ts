// Corrida: carrinhos vistos de cima, 3 voltas, cada um por si (até 8).
// Analógico (ou cruz) vira, ✕/R2 ou analógico para cima acelera, ○/L2 ou para baixo trava/marcha atrás.
import type { Pad } from "../net"
import type { BoxGame, GameEvents, GamePlayer } from "./types"

const W = 1100
const H = 640
const LAPS = 3
const TRACK_W = 96
const CAR_R = 14
const MAX_ON = 340
const MAX_OFF = 130
const ACCEL = 380
const BRAKE = 520
const TURN = 3.3

// linha do meio da pista (fechada); é suavizada numa curva
const CTRL: [number, number][] = [
  [170, 330],
  [180, 170],
  [300, 90],
  [500, 100],
  [590, 220],
  [690, 120],
  [900, 90],
  [1010, 200],
  [990, 400],
  [860, 470],
  [700, 420],
  [560, 530],
  [360, 560],
  [210, 500],
]
function catmull(pts: [number, number][], per = 18) {
  const out: [number, number][] = []
  const n = pts.length
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n]
    const p1 = pts[i]
    const p2 = pts[(i + 1) % n]
    const p3 = pts[(i + 2) % n]
    for (let k = 0; k < per; k++) {
      const t = k / per
      const t2 = t * t
      const t3 = t2 * t
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])])
    }
  }
  return out
}
const PATH = catmull(CTRL)
const N = PATH.length

type Car = GamePlayer & { x: number; y: number; a: number; v: number; idx: number; lap: number; half: boolean; fin: number; best: number; lapStart: number }
type Phase = "start" | "play" | "end"
export type RaceSnap = { c: [string, number, number, number, number, number, number, number][]; t: number; rt: number; ph: Phase; pt: number; first: number }

const wrap = (i: number) => ((i % N) + N) % N
function nearest(x: number, y: number, from: number, back = 12, ahead = 30) {
  let best = from
  let bd = Infinity
  for (let k = -back; k <= ahead; k++) {
    const i = wrap(from + k)
    const d = (PATH[i][0] - x) ** 2 + (PATH[i][1] - y) ** 2
    if (d < bd) {
      bd = d
      best = i
    }
  }
  return { i: best, d: Math.sqrt(bd) }
}

class Race {
  cars: Car[] = []
  time: number
  raceT = 0
  phase: Phase = "start"
  phaseT = 3.5
  first = 0 // tempo do primeiro a acabar
  constructor(list: GamePlayer[], minutes: number) {
    this.time = minutes * 60
    // grelha de partida atrás da meta
    const [sx, sy] = PATH[0]
    const [nx, ny] = PATH[1]
    const a = Math.atan2(ny - sy, nx - sx)
    list.forEach((p, i) => {
      const row = Math.floor(i / 2)
      const side = i % 2 ? 1 : -1
      const back = 30 + row * 38
      const x = sx - Math.cos(a) * back - Math.sin(a) * side * 22
      const y = sy - Math.sin(a) * back + Math.cos(a) * side * 22
      this.cars.push({ ...p, x, y, a, v: 0, idx: N - 2, lap: 0, half: false, fin: 0, best: 0, lapStart: 0 })
    })
  }

  progress(c: Car) {
    // quanto já andou na corrida (para as posições)
    const idx = c.idx >= N - 4 && c.lap === 0 && !c.half ? c.idx - N : c.idx
    return c.lap * N + idx
  }
  ranking() {
    return [...this.cars].sort((a, b) => {
      if (a.fin && b.fin) return a.fin - b.fin
      if (a.fin || b.fin) return a.fin ? -1 : 1
      return this.progress(b) - this.progress(a)
    })
  }

  update(dt: number, pads: Map<string, Pad>): GameEvents {
    const ev: GameEvents = {}
    if (this.phase === "end") return ev
    if (this.phase === "start") {
      const before = Math.ceil(this.phaseT)
      this.phaseT -= dt
      if (Math.ceil(this.phaseT) !== before && this.phaseT > 0) ev.sound = "shoot"
      if (this.phaseT <= 0) {
        this.phase = "play"
        ev.sound = "whistle"
      }
      return ev
    }
    this.raceT += dt
    this.time -= dt
    for (const c of this.cars) {
      const p = pads.get(c.id)
      const near = nearest(c.x, c.y, c.idx)
      const off = near.d > TRACK_W / 2
      if (!c.fin) {
        const gas = p?.a || p?.r2 || (p?.y ?? 0) < -0.5 ? 1 : 0
        const brake = p?.b || p?.l2 || (p?.y ?? 0) > 0.5 ? 1 : 0
        const steer = p?.x ?? 0
        if (gas) c.v += ACCEL * dt
        else if (brake) c.v -= (c.v > 0 ? BRAKE : ACCEL * 0.5) * dt
        else c.v -= Math.sign(c.v) * Math.min(Math.abs(c.v), 120 * dt)
        const max = off ? MAX_OFF : MAX_ON
        if (c.v > max) c.v = Math.max(max, c.v - 600 * dt)
        if (c.v < -120) c.v = -120
        const grip = Math.min(1, Math.abs(c.v) / 120)
        c.a += steer * TURN * dt * grip * Math.sign(c.v || 1)
      } else c.v *= 1 - Math.min(1, dt * 2)
      c.x += Math.cos(c.a) * c.v * dt
      c.y += Math.sin(c.a) * c.v * dt
      c.x = Math.max(CAR_R, Math.min(W - CAR_R, c.x))
      c.y = Math.max(CAR_R, Math.min(H - CAR_R, c.y))
      // voltas: passar pela metade e depois pela meta
      const n2 = nearest(c.x, c.y, c.idx)
      const prev = c.idx
      c.idx = n2.i
      if (c.idx > N * 0.45 && c.idx < N * 0.6) c.half = true
      if (c.half && prev > N * 0.85 && c.idx < N * 0.15 && !c.fin) {
        c.half = false
        c.lap++
        const lapT = this.raceT - c.lapStart
        c.lapStart = this.raceT
        if (!c.best || lapT < c.best) c.best = lapT
        if (c.lap >= LAPS) {
          c.fin = this.raceT
          if (!this.first) this.first = this.raceT
          ev.sound = "goal"
          ev.buzz = [{ id: c.id, ms: 400 }]
        } else {
          ev.sound = "lap"
          ev.buzz = [{ id: c.id, ms: 60 }]
        }
      }
    }
    // carros chocam
    for (let i = 0; i < this.cars.length; i++)
      for (let j = i + 1; j < this.cars.length; j++) {
        const a = this.cars[i]
        const b = this.cars[j]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const d = Math.hypot(dx, dy)
        if (d > 0 && d < CAR_R * 2) {
          const k = (CAR_R * 2 - d) / 2
          a.x -= (dx / d) * k
          a.y -= (dy / d) * k
          b.x += (dx / d) * k
          b.y += (dy / d) * k
          a.v *= 0.96
          b.v *= 0.96
        }
      }
    const allDone = this.cars.every((c) => c.fin)
    if (allDone || this.time <= 0 || (this.first && this.raceT - this.first > 25)) {
      this.phase = "end"
      ev.end = true
      ev.sound = "whistle"
    }
    return ev
  }

  draw(ctx: CanvasRenderingContext2D, cw: number, ch: number) {
    const pad = 30
    const s = Math.min((cw - pad * 2) / W, (ch - pad * 2) / H)
    const ox = (cw - W * s) / 2
    const oy = (ch - H * s) / 2
    ctx.fillStyle = "#1f6b35"
    ctx.fillRect(0, 0, cw, ch)
    ctx.save()
    ctx.translate(ox, oy)
    ctx.scale(s, s)
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = i % 2 ? "#2a8a46" : "#278041"
      ctx.fillRect(0, (H / 14) * i, W, H / 14 + 1)
    }
    const path = () => {
      ctx.beginPath()
      PATH.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.closePath()
    }
    ctx.lineJoin = "round"
    // zebras
    path()
    ctx.lineWidth = TRACK_W + 16
    ctx.strokeStyle = "#e8e8e8"
    ctx.stroke()
    path()
    ctx.setLineDash([18, 18])
    ctx.strokeStyle = "#e04848"
    ctx.stroke()
    ctx.setLineDash([])
    // alcatrão
    path()
    ctx.lineWidth = TRACK_W
    ctx.strokeStyle = "#3b3e46"
    ctx.stroke()
    path()
    ctx.lineWidth = 3
    ctx.setLineDash([22, 22])
    ctx.strokeStyle = "rgba(255,255,255,.35)"
    ctx.stroke()
    ctx.setLineDash([])
    // meta aos quadrados
    const [sx, sy] = PATH[0]
    const [nx, ny] = PATH[1]
    const a = Math.atan2(ny - sy, nx - sx)
    ctx.save()
    ctx.translate(sx, sy)
    ctx.rotate(a)
    const sq = 8
    for (let r = 0; r < 2; r++)
      for (let k = -TRACK_W / 2; k < TRACK_W / 2; k += sq) {
        ctx.fillStyle = (Math.round(k / sq) + r) % 2 ? "#fff" : "#111"
        ctx.fillRect(-sq + r * sq, k, sq, sq)
      }
    ctx.restore()
    // carros
    for (const c of this.cars) {
      ctx.save()
      ctx.translate(c.x, c.y)
      ctx.rotate(c.a)
      ctx.fillStyle = "rgba(0,0,0,.35)"
      ctx.beginPath()
      ctx.roundRect(-15, -8, 32, 18, 6)
      ctx.fill()
      ctx.fillStyle = c.color
      ctx.beginPath()
      ctx.roundRect(-16, -9, 32, 18, 6)
      ctx.fill()
      ctx.fillStyle = "rgba(10,20,40,.75)"
      ctx.beginPath()
      ctx.roundRect(2, -6, 8, 12, 3)
      ctx.fill()
      ctx.fillStyle = "#111"
      for (const [x, y] of [
        [-11, -11],
        [7, -11],
        [-11, 8],
        [7, 8],
      ])
        ctx.fillRect(x, y, 7, 3)
      ctx.restore()
      ctx.textAlign = "center"
      ctx.font = "700 13px Inter, system-ui, sans-serif"
      ctx.fillStyle = "#fff"
      ctx.fillText(c.name, c.x, c.y - 20)
    }
    ctx.restore()

    // classificação
    const rank = this.ranking()
    ctx.textAlign = "left"
    ctx.fillStyle = "rgba(15,16,22,.8)"
    ctx.beginPath()
    ctx.roundRect(14, 14, 230, 30 + rank.length * 26, 14)
    ctx.fill()
    ctx.font = "700 13px Inter, system-ui, sans-serif"
    ctx.fillStyle = "rgba(255,255,255,.6)"
    ctx.fillText(`${fmt(this.raceT)}`, 28, 34)
    rank.forEach((c, i) => {
      const y = 60 + i * 26
      ctx.fillStyle = c.color
      ctx.beginPath()
      ctx.arc(34, y - 5, 8, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = "#0b0c11"
      ctx.font = "800 11px Inter, system-ui, sans-serif"
      ctx.textAlign = "center"
      ctx.fillText(String(i + 1), 34, y - 1)
      ctx.textAlign = "left"
      ctx.fillStyle = "#fff"
      ctx.font = "700 14px Inter, system-ui, sans-serif"
      ctx.fillText(c.name.slice(0, 12), 50, y)
      ctx.fillStyle = "rgba(255,255,255,.6)"
      ctx.textAlign = "right"
      ctx.fillText(c.fin ? fmt(c.fin) : `${Math.min(LAPS, c.lap + 1)}/${LAPS}`, 232, y)
      ctx.textAlign = "left"
    })
    if (this.phase === "start") {
      ctx.textAlign = "center"
      ctx.fillStyle = "rgba(0,0,0,.35)"
      ctx.fillRect(0, 0, cw, ch)
      ctx.fillStyle = this.phaseT > 0.5 ? "#ff5d5d" : "#5ee08a"
      ctx.font = `900 ${Math.round(cw / 8)}px Unbounded, Inter, sans-serif`
      ctx.fillText(this.phaseT > 3 ? "PRONTOS" : this.phaseT > 0.5 ? String(Math.ceil(this.phaseT - 0.5)) : "JÁ!", cw / 2, ch / 2 + cw / 30)
    }
  }

  snapshot(): RaceSnap {
    const r = (v: number) => Math.round(v * 10) / 10
    return {
      c: this.cars.map((c) => [c.id, r(c.x), r(c.y), Math.round(c.a * 100) / 100, c.idx, c.lap + (c.half ? 0.5 : 0), r(c.fin), r(c.v)]),
      t: r(this.time),
      rt: Math.round(this.raceT * 100) / 100,
      ph: this.phase,
      pt: Math.round(this.phaseT * 100) / 100,
      first: this.first,
    }
  }
  apply(s: RaceSnap) {
    for (const [id, x, y, a, idx, lap, fin, v] of s.c) {
      const c = this.cars.find((q) => q.id === id)
      if (c) Object.assign(c, { x, y, a, idx, lap: Math.floor(lap), half: lap % 1 !== 0, fin, v })
    }
    this.time = s.t
    this.raceT = s.rt
    this.phase = s.ph
    this.phaseT = s.pt
    this.first = s.first
  }
}

const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`

export function create(list: GamePlayer[], minutes: number): BoxGame {
  const g = new Race(list, Math.max(3, minutes))
  const w: BoxGame = {
    soundSeq: 0,
    update(dt, pads) {
      const ev = g.update(dt, pads)
      if (ev.sound) {
        w.soundSeq++
        w.lastSound = ev.sound
      }
      return ev
    },
    draw: (ctx, cw, ch) => g.draw(ctx, cw, ch),
    snapshot: () => g.snapshot(),
    apply: (s) => g.apply(s as RaceSnap),
    result: () => {
      const r = g.ranking()
      return {
        title: r[0]?.fin ? `${r[0].name} ganhou! 🏆` : "Corrida terminada",
        lines: r.map((c, i) => ({ name: `${i + 1}.º ${c.name}`, color: c.color, value: c.fin ? fmt(c.fin) : `volta ${Math.min(LAPS, c.lap + 1)}/${LAPS}` })),
      }
    },
  }
  return w
}
