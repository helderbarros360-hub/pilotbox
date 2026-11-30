// Tanques: equipa contra equipa numa arena com obstáculos. A primeira equipa a 10 pontos ganha.
// Analógico esquerdo mexe, analógico direito aponta (sem ele, aponta para onde andas), ✕/R2 dispara.
import type { Pad } from "../net"
import { TEAM_COLORS, TEAM_NAMES } from "../teams"
import type { BoxGame, GameEvents, GamePlayer } from "./types"

const W = 1100
const H = 640
const R = 22 // raio do tanque
const TARGET = 10
const SPEED = 190
const BULLET = 540
const COOLDOWN = 0.45
const RESPAWN = 2.5

type Rect = { x: number; y: number; w: number; h: number }
const WALLS: Rect[] = [
  { x: 520, y: 110, w: 60, h: 150 },
  { x: 520, y: 380, w: 60, h: 150 },
  { x: 250, y: 270, w: 120, h: 100 },
  { x: 730, y: 270, w: 120, h: 100 },
  { x: 170, y: 70, w: 40, h: 120 },
  { x: 890, y: 450, w: 40, h: 120 },
  { x: 170, y: 450, w: 40, h: 120 },
  { x: 890, y: 70, w: 40, h: 120 },
  { x: 380, y: 40, w: 90, h: 30 },
  { x: 630, y: 570, w: 90, h: 30 },
]

type Tank = GamePlayer & { x: number; y: number; a: number; ta: number; hp: number; cd: number; dead: number; inv: number; kills: number }
type Bullet = { x: number; y: number; vx: number; vy: number; owner: string; team: 0 | 1; bounces: number; life: number }
type Boom = { x: number; y: number; age: number; big: boolean }
type Phase = "start" | "play" | "end"

export type TanksSnap = {
  k: [string, number, number, number, number, number, number, number, number][] // id x y a ta hp dead inv kills
  b: [number, number][]
  bo: [number, number, number, number][]
  sc: [number, number]
  t: number
  ph: Phase
  pt: number
}

const angTo = (from: number, to: number, k: number) => {
  let d = to - from
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return from + d * Math.min(1, k)
}
function circleRect(x: number, y: number, r: number, w: Rect) {
  const cx = Math.max(w.x, Math.min(x, w.x + w.w))
  const cy = Math.max(w.y, Math.min(y, w.y + w.h))
  const dx = x - cx
  const dy = y - cy
  const d = Math.hypot(dx, dy)
  return d < r ? { nx: d ? dx / d : 1, ny: d ? dy / d : 0, push: r - d } : null
}

class Tanks {
  tanks: Tank[] = []
  bullets: Bullet[] = []
  booms: Boom[] = []
  score: [number, number] = [0, 0]
  time: number
  phase: Phase = "start"
  phaseT = 2
  constructor(list: GamePlayer[], minutes: number) {
    this.time = minutes * 60
    for (const p of list) this.tanks.push({ ...p, x: 0, y: 0, a: 0, ta: 0, hp: 3, cd: 0, dead: 0, inv: 1.5, kills: 0 })
    for (const t of this.tanks) this.spawn(t)
  }

  spawn(t: Tank) {
    const mates = this.tanks.filter((x) => x.team === t.team)
    const i = mates.indexOf(t)
    const n = mates.length
    t.x = t.team === 0 ? 70 : W - 70
    t.y = H / 2 + (n === 1 ? 0 : (i - (n - 1) / 2) * 110)
    t.a = t.ta = t.team === 0 ? 0 : Math.PI
    t.hp = 3
    t.dead = 0
    t.inv = 1.5
    t.cd = 0.3
  }

  update(dt: number, pads: Map<string, Pad>): GameEvents {
    const ev: GameEvents = {}
    for (const b of this.booms) b.age += dt
    this.booms = this.booms.filter((b) => b.age < 0.6)
    if (this.phase === "end") return ev
    if (this.phase === "start") {
      this.phaseT -= dt
      if (this.phaseT <= 0) {
        this.phase = "play"
        ev.sound = "whistle"
      }
      return ev
    }
    this.time -= dt
    if (this.time <= 0) {
      this.time = 0
      this.phase = "end"
      return { ...ev, end: true, sound: "whistle" }
    }

    for (const t of this.tanks) {
      if (t.dead > 0) {
        t.dead -= dt
        if (t.dead <= 0) this.spawn(t)
        continue
      }
      t.inv = Math.max(0, t.inv - dt)
      t.cd = Math.max(0, t.cd - dt)
      const p = pads.get(t.id)
      const mx = p?.x ?? 0
      const my = p?.y ?? 0
      const mag = Math.min(1, Math.hypot(mx, my))
      if (mag > 0.15) {
        t.a = angTo(t.a, Math.atan2(my, mx), dt * 9)
        t.x += Math.cos(t.a) * SPEED * mag * dt
        t.y += Math.sin(t.a) * SPEED * mag * dt
      }
      const rmag = Math.hypot(p?.rx ?? 0, p?.ry ?? 0)
      if (rmag > 0.3) t.ta = angTo(t.ta, Math.atan2(p!.ry, p!.rx), dt * 16)
      else if (mag > 0.15) t.ta = angTo(t.ta, t.a, dt * 8)
      // paredes e limites
      for (const w of WALLS) {
        const c = circleRect(t.x, t.y, R, w)
        if (c) {
          t.x += c.nx * c.push
          t.y += c.ny * c.push
        }
      }
      t.x = Math.max(R, Math.min(W - R, t.x))
      t.y = Math.max(R, Math.min(H - R, t.y))
      // disparar
      if ((p?.a || p?.r2 || p?.r1) && t.cd <= 0) {
        t.cd = COOLDOWN
        this.bullets.push({ x: t.x + Math.cos(t.ta) * (R + 12), y: t.y + Math.sin(t.ta) * (R + 12), vx: Math.cos(t.ta) * BULLET, vy: Math.sin(t.ta) * BULLET, owner: t.id, team: t.team, bounces: 1, life: 1.8 })
        ev.sound = ev.sound ?? "shoot"
        ev.buzz = [...(ev.buzz ?? []), { id: t.id, ms: 15 }]
      }
    }
    // tanques não se atravessam
    const alive = this.tanks.filter((t) => t.dead <= 0)
    for (let i = 0; i < alive.length; i++)
      for (let j = i + 1; j < alive.length; j++) {
        const a = alive[i]
        const b = alive[j]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const d = Math.hypot(dx, dy)
        if (d > 0 && d < R * 2) {
          const k = (R * 2 - d) / 2
          a.x -= (dx / d) * k
          a.y -= (dy / d) * k
          b.x += (dx / d) * k
          b.y += (dy / d) * k
        }
      }

    // balas
    for (const b of this.bullets) {
      b.life -= dt
      const nx = b.x + b.vx * dt
      const ny = b.y + b.vy * dt
      let hitWall = nx < 0 || nx > W || ny < 0 || ny > H
      let flipX = nx < 0 || nx > W
      let flipY = ny < 0 || ny > H
      for (const w of WALLS) {
        if (nx > w.x && nx < w.x + w.w && ny > w.y && ny < w.y + w.h) {
          hitWall = true
          // de que lado bateu
          const fromX = b.x <= w.x || b.x >= w.x + w.w
          flipX ||= fromX
          flipY ||= !fromX
        }
      }
      if (hitWall) {
        if (b.bounces-- <= 0) b.life = 0
        if (flipX) b.vx = -b.vx
        if (flipY) b.vy = -b.vy
      } else {
        b.x = nx
        b.y = ny
      }
      for (const t of this.tanks) {
        if (b.life <= 0 || t.dead > 0 || t.team === b.team || t.inv > 0) continue
        if (Math.hypot(t.x - b.x, t.y - b.y) < R + 4) {
          b.life = 0
          t.hp--
          ev.buzz = [...(ev.buzz ?? []), { id: t.id, ms: 60 }]
          if (t.hp <= 0) {
            t.dead = RESPAWN
            const shooter = this.tanks.find((x) => x.id === b.owner)
            if (shooter) shooter.kills++
            this.score[b.team]++
            this.booms.push({ x: t.x, y: t.y, age: 0, big: true })
            ev.sound = "boom"
            ev.buzz.push({ id: t.id, ms: 300 })
            if (this.score[b.team] >= TARGET) {
              this.phase = "end"
              ev.end = true
            }
          } else {
            this.booms.push({ x: b.x, y: b.y, age: 0, big: false })
            if (ev.sound !== "boom") ev.sound = "hit"
          }
        }
      }
    }
    this.bullets = this.bullets.filter((b) => b.life > 0)
    return ev
  }

  draw(ctx: CanvasRenderingContext2D, cw: number, ch: number, t: number) {
    const pad = 40
    const s = Math.min((cw - pad * 2) / W, (ch - pad * 2 - 70) / H)
    const ox = (cw - W * s) / 2
    const oy = (ch - H * s) / 2 + 30
    ctx.fillStyle = "#15170f"
    ctx.fillRect(0, 0, cw, ch)
    ctx.save()
    ctx.translate(ox, oy)
    ctx.scale(s, s)
    // chão
    ctx.fillStyle = "#2b3122"
    ctx.fillRect(0, 0, W, H)
    ctx.strokeStyle = "rgba(255,255,255,.04)"
    ctx.lineWidth = 2
    for (let x = 0; x <= W; x += 50) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, H)
      ctx.stroke()
    }
    for (let y = 0; y <= H; y += 50) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(W, y)
      ctx.stroke()
    }
    // zonas de cada equipa
    for (const tm of [0, 1] as const) {
      ctx.fillStyle = TEAM_COLORS[tm] + "18"
      ctx.fillRect(tm === 0 ? 0 : W - 130, 0, 130, H)
    }
    ctx.strokeStyle = "rgba(255,255,255,.25)"
    ctx.lineWidth = 4
    ctx.strokeRect(2, 2, W - 4, H - 4)
    // paredes
    for (const w of WALLS) {
      ctx.fillStyle = "#555b45"
      rr(ctx, w.x, w.y, w.w, w.h, 6)
      ctx.fill()
      ctx.fillStyle = "#6b7257"
      rr(ctx, w.x, w.y, w.w, Math.min(10, w.h), 6)
      ctx.fill()
    }
    // tanques
    for (const k of this.tanks) {
      ctx.save()
      ctx.translate(k.x, k.y)
      if (k.dead > 0) {
        ctx.globalAlpha = 0.35
        ctx.fillStyle = "#222"
        ctx.beginPath()
        ctx.arc(0, 0, R, 0, Math.PI * 2)
        ctx.fill()
        ctx.globalAlpha = 1
        ctx.fillStyle = "#fff"
        ctx.font = "700 18px Inter, system-ui, sans-serif"
        ctx.textAlign = "center"
        ctx.fillText(String(Math.ceil(k.dead)), 0, 6)
        ctx.restore()
        continue
      }
      if (k.inv > 0 && Math.floor(t * 12) % 2) ctx.globalAlpha = 0.45
      ctx.rotate(k.a)
      // lagartas
      ctx.fillStyle = "#1c1c1c"
      rr(ctx, -24, -20, 48, 9, 3)
      ctx.fill()
      rr(ctx, -24, 11, 48, 9, 3)
      ctx.fill()
      // corpo
      ctx.fillStyle = TEAM_COLORS[k.team]
      rr(ctx, -20, -14, 40, 28, 7)
      ctx.fill()
      ctx.rotate(k.ta - k.a)
      // canhão e torre
      ctx.fillStyle = "#e9e9e9"
      rr(ctx, 4, -4, 30, 8, 3)
      ctx.fill()
      ctx.fillStyle = k.color
      ctx.beginPath()
      ctx.arc(0, 0, 11, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
      // nome e vida
      ctx.textAlign = "center"
      ctx.font = "700 15px Inter, system-ui, sans-serif"
      ctx.fillStyle = "#fff"
      ctx.fillText(k.name, k.x, k.y - R - 14)
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i < k.hp ? "#5ee08a" : "rgba(255,255,255,.18)"
        ctx.fillRect(k.x - 16 + i * 11, k.y - R - 9, 9, 4)
      }
    }
    // balas
    ctx.fillStyle = "#ffe14d"
    for (const b of this.bullets) {
      ctx.beginPath()
      ctx.arc(b.x, b.y, 5, 0, Math.PI * 2)
      ctx.fill()
    }
    // explosões
    for (const b of this.booms) {
      const k = b.age / 0.6
      ctx.globalAlpha = 1 - k
      ctx.fillStyle = b.big ? "#ff7a45" : "#ffe14d"
      ctx.beginPath()
      ctx.arc(b.x, b.y, (b.big ? 20 : 8) + k * (b.big ? 50 : 16), 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
    }
    ctx.restore()

    // placar
    const mm = Math.floor(this.time / 60)
    const ss = Math.floor(this.time % 60)
    ctx.textAlign = "center"
    ctx.fillStyle = "rgba(15,16,22,.85)"
    rr(ctx, cw / 2 - 220, 14, 440, 56, 16)
    ctx.fill()
    ctx.font = "800 30px Inter, system-ui, sans-serif"
    ctx.fillStyle = TEAM_COLORS[0]
    ctx.fillText(String(this.score[0]), cw / 2 - 150, 53)
    ctx.fillStyle = TEAM_COLORS[1]
    ctx.fillText(String(this.score[1]), cw / 2 + 150, 53)
    ctx.fillStyle = "#fff"
    ctx.font = "700 24px Inter, system-ui, sans-serif"
    ctx.fillText(`${mm}:${String(ss).padStart(2, "0")}`, cw / 2, 46)
    ctx.font = "600 12px Inter, system-ui, sans-serif"
    ctx.fillStyle = "rgba(255,255,255,.55)"
    ctx.fillText(`primeiro a ${TARGET}`, cw / 2, 63)
    if (this.phase === "start") {
      ctx.fillStyle = "rgba(0,0,0,.4)"
      ctx.fillRect(0, 0, cw, ch)
      ctx.fillStyle = "#fff"
      ctx.font = `900 ${Math.round(cw / 12)}px Unbounded, Inter, sans-serif`
      ctx.fillText(this.phaseT > 1 ? "PRONTOS?" : "FOGO!", cw / 2, ch / 2)
    }
  }

  snapshot(): TanksSnap {
    const r = (v: number) => Math.round(v * 10) / 10
    return {
      k: this.tanks.map((k) => [k.id, r(k.x), r(k.y), r(k.a), r(k.ta), k.hp, r(k.dead), r(k.inv), k.kills]),
      b: this.bullets.map((b) => [r(b.x), r(b.y)]),
      bo: this.booms.map((b) => [r(b.x), r(b.y), r(b.age), b.big ? 1 : 0]),
      sc: this.score,
      t: r(this.time),
      ph: this.phase,
      pt: r(this.phaseT),
    }
  }
  apply(s: TanksSnap) {
    for (const [id, x, y, a, ta, hp, dead, inv, kills] of s.k) {
      const k = this.tanks.find((q) => q.id === id)
      if (k) Object.assign(k, { x, y, a, ta, hp, dead, inv, kills })
    }
    this.bullets = s.b.map(([x, y]) => ({ x, y, vx: 0, vy: 0, owner: "", team: 0, bounces: 0, life: 1 }))
    this.booms = s.bo.map(([x, y, age, big]) => ({ x, y, age, big: !!big }))
    this.score = s.sc
    this.time = s.t
    this.phase = s.ph
    this.phaseT = s.pt
  }
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

export function create(list: GamePlayer[], minutes: number): BoxGame {
  const g = new Tanks(list, minutes)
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
    draw: (ctx, cw, ch, t) => g.draw(ctx, cw, ch, t),
    snapshot: () => g.snapshot(),
    apply: (s) => g.apply(s as TanksSnap),
    result: () => {
      const best = [...g.tanks].sort((a, b) => b.kills - a.kills)
      return {
        title: g.score[0] === g.score[1] ? "Empate!" : `Ganharam os ${TEAM_NAMES[g.score[0] > g.score[1] ? 0 : 1]}! 🏆`,
        big: [...g.score] as [number, number],
        lines: best.slice(0, 4).map((k) => ({ name: k.name, color: k.color, value: `${k.kills} abatido${k.kills === 1 ? "" : "s"}` })),
      }
    },
  }
  return w
}
