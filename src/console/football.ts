// Futebol visto de cima, 1 a 4 jogadores por equipa. Tudo corre na TV (ela é o "árbitro").
import type { Pad } from "./net"
import type { BoxGame, GameEvents, GamePlayer } from "./games/types"

export type FPlayer = { id: string; name: string; team: 0 | 1; color: string }
type Body = { x: number; y: number; vx: number; vy: number; r: number }
type PState = Body & { id: string; name: string; team: 0 | 1; color: string; stamina: number; kickCd: number; prevA: boolean }

export const W = 1100
export const H = 640
const GOAL = 190 // altura da baliza
const MATCH = 180 // segundos
import { TEAM_COLORS } from "./teams"

export type Phase = "kickoff" | "play" | "goal" | "end"
export type Events = { goal?: 0 | 1; kick?: string; end?: boolean; whistle?: boolean }
export type Snap = {
  p: [string, number, number, number, number, number][]
  b: [number, number, number, number]
  sc: [number, number]
  t: number
  ph: Phase
  pt: number
  ls: string
  sb: 0 | 1
  kt: 0 | 1
}

export class Football {
  players: PState[] = []
  ball: Body = { x: W / 2, y: H / 2, vx: 0, vy: 0, r: 11 }
  score: [number, number] = [0, 0]
  time = MATCH
  phase: Phase = "kickoff"
  phaseT = 1.6
  lastScorer = ""
  scoredBy: 0 | 1 = 0
  kickoffTeam: 0 | 1 = 0

  constructor(list: FPlayer[], minutes = 3) {
    this.time = minutes * 60
    for (const p of list) this.players.push({ ...p, color: p.color || TEAM_COLORS[p.team], x: 0, y: 0, vx: 0, vy: 0, r: 20, stamina: 1, kickCd: 0, prevA: false })
    this.reset()
  }

  /** estado do jogo para enviar à box do amigo (modo online) */
  snapshot(): Snap {
    const r = (v: number) => Math.round(v * 10) / 10
    return {
      p: this.players.map((p) => [p.id, r(p.x), r(p.y), r(p.vx), r(p.vy), Math.round(p.stamina * 100) / 100]),
      b: [r(this.ball.x), r(this.ball.y), r(this.ball.vx), r(this.ball.vy)],
      sc: this.score,
      t: Math.round(this.time * 10) / 10,
      ph: this.phase,
      pt: Math.round(this.phaseT * 100) / 100,
      ls: this.lastScorer,
      sb: this.scoredBy,
      kt: this.kickoffTeam,
    }
  }
  /** aplica o estado que veio da box do anfitrião */
  apply(s: Snap) {
    for (const [id, x, y, vx, vy, st] of s.p) {
      const p = this.players.find((q) => q.id === id)
      if (!p) continue
      p.x = x
      p.y = y
      p.vx = vx
      p.vy = vy
      p.stamina = st
    }
    ;[this.ball.x, this.ball.y, this.ball.vx, this.ball.vy] = s.b
    this.score = s.sc
    this.time = s.t
    this.phase = s.ph
    this.phaseT = s.pt
    this.lastScorer = s.ls
    this.scoredBy = s.sb
    this.kickoffTeam = s.kt
  }

  reset() {
    this.ball = { x: W / 2, y: H / 2, vx: 0, vy: 0, r: 11 }
    for (const t of [0, 1] as const) {
      const team = this.players.filter((p) => p.team === t)
      team.forEach((p, i) => {
        const n = team.length
        const side = t === 0 ? -1 : 1
        p.x = W / 2 + side * (i === 0 ? 130 : 260)
        p.y = H / 2 + (n === 1 ? 0 : (i - (n - 1) / 2) * 150)
        if (i === 0 && t === this.kickoffTeam) p.x = W / 2 + side * 40
        p.vx = p.vy = 0
        p.stamina = 1
      })
    }
  }

  update(dt: number, pads: Map<string, Pad>): Events {
    const ev: Events = {}
    if (this.phase === "end") return ev
    if (this.phase === "kickoff" || this.phase === "goal") {
      this.phaseT -= dt
      if (this.phaseT <= 0) {
        if (this.phase === "goal") {
          this.reset()
          this.phase = "kickoff"
          this.phaseT = 1.2
        } else {
          this.phase = "play"
          ev.whistle = true
        }
      }
      if (this.phase !== "play") return ev
    }

    this.time -= dt
    if (this.time <= 0) {
      this.time = 0
      this.phase = "end"
      ev.end = true
      return ev
    }

    // jogadores
    for (const p of this.players) {
      const pad = pads.get(p.id)
      let ix = pad?.x ?? 0
      let iy = pad?.y ?? 0
      const len = Math.hypot(ix, iy)
      if (len > 1) {
        ix /= len
        iy /= len
      }
      const sprint = !!(pad?.b || pad?.r2 || pad?.r1) && p.stamina > 0.05 && len > 0.1
      p.stamina = Math.max(0, Math.min(1, p.stamina + (sprint ? -0.55 : 0.28) * dt))
      const acc = sprint ? 2300 : 1700
      const max = sprint ? 330 : 240
      p.vx += ix * acc * dt
      p.vy += iy * acc * dt
      const sp = Math.hypot(p.vx, p.vy)
      if (sp > max) {
        p.vx = (p.vx / sp) * max
        p.vy = (p.vy / sp) * max
      }
      const fr = Math.pow(0.0009, dt) // travagem
      p.vx *= fr
      p.vy *= fr
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.x = Math.max(p.r, Math.min(W - p.r, p.x))
      p.y = Math.max(p.r, Math.min(H - p.r, p.y))

      // chutar (no momento em que carrega no A)
      p.kickCd = Math.max(0, p.kickCd - dt)
      const a = !!(pad?.a || pad?.c)
      if (a && !p.prevA && p.kickCd === 0) {
        const dx = this.ball.x - p.x
        const dy = this.ball.y - p.y
        const d = Math.hypot(dx, dy)
        if (d < p.r + this.ball.r + 14) {
          const power = 620 + Math.hypot(p.vx, p.vy) * 0.6
          this.ball.vx = (dx / d) * power
          this.ball.vy = (dy / d) * power
          p.kickCd = 0.25
          this.lastScorer = p.name
          ev.kick = p.id
        }
      }
      p.prevA = a
    }

    // choques entre jogadores
    for (let i = 0; i < this.players.length; i++)
      for (let j = i + 1; j < this.players.length; j++) collide(this.players[i], this.players[j], 0.5)

    // bola
    const b = this.ball
    for (const p of this.players) {
      const hit = collide(p, b, 0.85, 0.25)
      if (hit) this.lastScorer = p.name
    }
    b.x += b.vx * dt
    b.y += b.vy * dt
    const bf = Math.pow(0.35, dt)
    b.vx *= bf
    b.vy *= bf

    const top = (H - GOAL) / 2
    const bottom = (H + GOAL) / 2
    if (b.y - b.r < 0) {
      b.y = b.r
      b.vy = Math.abs(b.vy) * 0.8
    }
    if (b.y + b.r > H) {
      b.y = H - b.r
      b.vy = -Math.abs(b.vy) * 0.8
    }
    const inMouth = b.y > top && b.y < bottom
    if (b.x - b.r < 0) {
      if (inMouth) return this.goal(1, ev)
      b.x = b.r
      b.vx = Math.abs(b.vx) * 0.8
    }
    if (b.x + b.r > W) {
      if (inMouth) return this.goal(0, ev)
      b.x = W - b.r
      b.vx = -Math.abs(b.vx) * 0.8
    }
    return ev
  }

  private goal(team: 0 | 1, ev: Events): Events {
    this.score[team]++
    this.scoredBy = team
    this.kickoffTeam = team === 0 ? 1 : 0
    this.phase = "goal"
    this.phaseT = 2.6
    ev.goal = team
    return ev
  }

  // ---------------------------------------------------------------------------
  draw(ctx: CanvasRenderingContext2D, cw: number, ch: number, t: number) {
    const pad = 40
    const s = Math.min((cw - pad * 2) / W, (ch - pad * 2 - 70) / H)
    const ox = (cw - W * s) / 2
    const oy = (ch - H * s) / 2 + 30
    ctx.fillStyle = "#0b2a17"
    ctx.fillRect(0, 0, cw, ch)

    ctx.save()
    ctx.translate(ox, oy)
    ctx.scale(s, s)
    // relva às riscas
    for (let i = 0; i < 11; i++) {
      ctx.fillStyle = i % 2 ? "#2f9e4f" : "#2a9147"
      ctx.fillRect((W / 11) * i, 0, W / 11 + 1, H)
    }
    ctx.strokeStyle = "rgba(255,255,255,.85)"
    ctx.lineWidth = 4
    ctx.strokeRect(2, 2, W - 4, H - 4)
    ctx.beginPath()
    ctx.moveTo(W / 2, 0)
    ctx.lineTo(W / 2, H)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(W / 2, H / 2, 85, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = "rgba(255,255,255,.85)"
    ctx.beginPath()
    ctx.arc(W / 2, H / 2, 5, 0, Math.PI * 2)
    ctx.fill()
    for (const side of [0, 1]) {
      const x = side ? W - 150 : 0
      ctx.strokeRect(x, H / 2 - 160, 150, 320)
      ctx.strokeRect(side ? W - 60 : 0, H / 2 - 90, 60, 180)
    }
    // balizas
    for (const side of [0, 1]) {
      ctx.fillStyle = "rgba(255,255,255,.18)"
      ctx.fillRect(side ? W : -34, (H - GOAL) / 2, 34, GOAL)
      ctx.strokeStyle = TEAM_COLORS[side]
      ctx.lineWidth = 6
      ctx.strokeRect(side ? W : -34, (H - GOAL) / 2, 34, GOAL)
    }

    // sombras + jogadores
    const b = this.ball
    for (const p of this.players) {
      ctx.fillStyle = "rgba(0,0,0,.25)"
      ctx.beginPath()
      ctx.ellipse(p.x + 4, p.y + 7, p.r, p.r * 0.75, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    for (const p of this.players) {
      ctx.fillStyle = TEAM_COLORS[p.team]
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
      ctx.fill()
      ctx.lineWidth = 4
      ctx.strokeStyle = p.color
      ctx.stroke()
      ctx.lineWidth = 2
      ctx.strokeStyle = "rgba(0,0,0,.35)"
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.r + 2, 0, Math.PI * 2)
      ctx.stroke()
      // raio de chuto quando perto da bola
      if (Math.hypot(b.x - p.x, b.y - p.y) < p.r + b.r + 14) {
        ctx.strokeStyle = "rgba(255,255,255,.7)"
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.r + 8, 0, Math.PI * 2)
        ctx.stroke()
      }
      // barra de energia
      if (p.stamina < 0.98) {
        ctx.fillStyle = "rgba(0,0,0,.4)"
        ctx.fillRect(p.x - 18, p.y + p.r + 6, 36, 5)
        ctx.fillStyle = p.stamina > 0.3 ? "#7CFFB2" : "#ff6b6b"
        ctx.fillRect(p.x - 18, p.y + p.r + 6, 36 * p.stamina, 5)
      }
      ctx.font = "700 17px Inter, system-ui, sans-serif"
      ctx.textAlign = "center"
      ctx.lineWidth = 4
      ctx.strokeStyle = "rgba(0,0,0,.6)"
      ctx.strokeText(p.name.slice(0, 12), p.x, p.y - p.r - 10)
      ctx.fillStyle = "#fff"
      ctx.fillText(p.name.slice(0, 12), p.x, p.y - p.r - 10)
    }
    // bola
    ctx.fillStyle = "rgba(0,0,0,.3)"
    ctx.beginPath()
    ctx.ellipse(b.x + 3, b.y + 5, b.r, b.r * 0.7, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = "#fff"
    ctx.beginPath()
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = "#222"
    const rot = (b.x + b.y) / 9
    for (let k = 0; k < 3; k++) {
      ctx.beginPath()
      ctx.arc(b.x + Math.cos(rot + k * 2.1) * 5, b.y + Math.sin(rot + k * 2.1) * 5, 2.6, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()

    // placar
    const mm = Math.floor(this.time / 60)
    const ss = Math.floor(this.time % 60)
    ctx.textAlign = "center"
    ctx.fillStyle = "rgba(15,16,22,.85)"
    roundRect(ctx, cw / 2 - 190, 14, 380, 56, 16)
    ctx.fill()
    ctx.font = "800 30px Inter, system-ui, sans-serif"
    ctx.fillStyle = TEAM_COLORS[0]
    ctx.fillText(String(this.score[0]), cw / 2 - 120, 53)
    ctx.fillStyle = TEAM_COLORS[1]
    ctx.fillText(String(this.score[1]), cw / 2 + 120, 53)
    ctx.fillStyle = "#fff"
    ctx.font = "700 26px Inter, system-ui, sans-serif"
    ctx.fillText(`${mm}:${String(ss).padStart(2, "0")}`, cw / 2, 52)

    // avisos
    if (this.phase === "goal") {
      const k = Math.min(1, (2.6 - this.phaseT) * 3)
      ctx.save()
      ctx.globalAlpha = k
      ctx.fillStyle = "rgba(0,0,0,.45)"
      ctx.fillRect(0, 0, cw, ch)
      ctx.translate(cw / 2, ch / 2)
      const sc = 1 + Math.sin(t * 8) * 0.04
      ctx.scale(sc, sc)
      ctx.font = `900 ${Math.round(cw / 9)}px Unbounded, Inter, sans-serif`
      ctx.fillStyle = TEAM_COLORS[this.scoredBy]
      ctx.fillText("GOLO!", 0, 0)
      ctx.font = "700 28px Inter, system-ui, sans-serif"
      ctx.fillStyle = "#fff"
      ctx.fillText(this.lastScorer, 0, 50)
      ctx.restore()
    } else if (this.phase === "kickoff") {
      ctx.font = "800 34px Inter, system-ui, sans-serif"
      ctx.fillStyle = "#fff"
      ctx.fillText(this.phaseT > 0.6 ? "Preparar…" : "Já!", cw / 2, ch - 24)
    }
  }
}

function collide(a: Body, b: Body, bounce: number, push = 0.5): boolean {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const d = Math.hypot(dx, dy)
  const min = a.r + b.r
  if (d === 0 || d >= min) return false
  const nx = dx / d
  const ny = dy / d
  const overlap = min - d
  a.x -= nx * overlap * push
  a.y -= ny * overlap * push
  b.x += nx * overlap * (1 - push)
  b.y += ny * overlap * (1 - push)
  const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny
  if (rv < 0) {
    const j = -(1 + bounce) * rv
    a.vx -= j * nx * push
    a.vy -= j * ny * push
    b.vx += j * nx * (1 - push)
    b.vy += j * ny * (1 - push)
  }
  return true
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** o Futebol no formato comum dos jogos da Pilotbox */
export function create(list: GamePlayer[], minutes: number): BoxGame {
  const g = new Football(list, minutes)
  const w: BoxGame = {
    soundSeq: 0,
    update(dt, pads) {
      const ev = g.update(dt, pads)
      const out: GameEvents = {}
      if (ev.kick) {
        out.sound = "kick"
        out.buzz = [{ id: ev.kick, ms: 25 }]
      }
      if (ev.whistle) out.sound = "whistle"
      if (ev.goal !== undefined) {
        out.sound = "goal"
        out.buzz = g.players.filter((p) => p.team === ev.goal).map((p) => ({ id: p.id, ms: 300 }))
      }
      if (ev.end) {
        out.end = true
        out.sound = "whistle"
      }
      if (out.sound) {
        w.soundSeq++
        w.lastSound = out.sound
      }
      return out
    },
    draw: (ctx, cw, ch, t) => g.draw(ctx, cw, ch, t),
    snapshot: () => g.snapshot(),
    apply: (s) => g.apply(s as Snap),
    result: () => ({ title: g.score[0] === g.score[1] ? "Empate!" : `Ganharam os ${TEAM_NAMES_F[g.score[0] > g.score[1] ? 0 : 1]}! 🏆`, big: [...g.score] as [number, number] }),
  }
  return w
}
const TEAM_NAMES_F = ["Verdes", "Laranjas"]
