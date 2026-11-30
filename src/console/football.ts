// Futebol visto de cima, 1 a 4 jogadores por equipa. Tudo corre na TV (ela é o "árbitro").
import type { Pad } from "./net"
import type { BoxGame, GameEvents, GamePlayer } from "./games/types"

export type FPlayer = { id: string; name: string; team: 0 | 1; color: string }
type Body = { x: number; y: number; vx: number; vy: number; r: number }
type PState = Body & { id: string; name: string; team: 0 | 1; color: string; stamina: number; kickCd: number; prevA: boolean; prevC: boolean; prevD: boolean; bot?: "gk" | "ai"; face: number; charge: number; tackle: number; step: number }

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
    const mk = (p: FPlayer, bot?: "gk" | "ai"): PState => ({ ...p, color: p.color || TEAM_COLORS[p.team], x: 0, y: 0, vx: 0, vy: 0, r: 20, stamina: 1, kickCd: 0, prevA: false, prevC: false, prevD: false, bot, face: p.team === 0 ? 0 : Math.PI, charge: 0, tackle: 0, step: 0 })
    for (const p of list) this.players.push(mk(p))
    // como no GOALS: cada equipa tem guarda-redes; se uma equipa não tiver ninguém, joga o computador
    for (const t of [0, 1] as const) {
      const humans = list.filter((p) => p.team === t).length
      if (!humans) for (let i = 0; i < Math.max(1, list.filter((p) => p.team !== t).length); i++) this.players.push(mk({ id: `ai${t}${i}`, name: `CPU ${i + 1}`, team: t, color: TEAM_COLORS[t] }, "ai"))
      this.players.push(mk({ id: `gk${t}`, name: "GR", team: t, color: "#ffd23f" }, "gk"))
    }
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
    for (const g of this.players.filter((p) => p.bot === "gk")) {
      g.x = g.team === 0 ? 36 : W - 36
      g.y = H / 2
      g.vx = g.vy = 0
    }
    for (const t of [0, 1] as const) {
      const team = this.players.filter((p) => p.team === t && p.bot !== "gk")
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
      const pad = p.bot ? this.botPad(p) : pads.get(p.id)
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
      const max = (sprint ? 330 : 240) * (p.bot === "gk" ? 0.85 : p.bot === "ai" ? 0.86 : 1)
      if (len > 0.15) p.face = Math.atan2(iy, ix)
      p.step += Math.hypot(p.vx, p.vy) * dt * 0.05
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
      if (p.bot === "gk") {
        // o guarda-redes não sai da grande área
        p.x = p.team === 0 ? Math.min(p.x, 140) : Math.max(p.x, W - 140)
        p.y = Math.max(H / 2 - 150, Math.min(H / 2 + 150, p.y))
      }

      p.kickCd = Math.max(0, p.kickCd - dt)
      p.tackle = Math.max(0, p.tackle - dt)
      const dxB = this.ball.x - p.x
      const dyB = this.ball.y - p.y
      const dB = Math.hypot(dxB, dyB) || 1
      const near = dB < p.r + this.ball.r + 16
      // ✕ remate: carrega para ganhar força, larga para rematar (um toque = remate normal)
      const a = !!pad?.a
      if (a) p.charge = Math.min(1, p.charge + dt * 1.6)
      if (!a && p.prevA && p.kickCd === 0) {
        if (near) {
          const power = 560 + p.charge * 520 + Math.hypot(p.vx, p.vy) * 0.4
          const dir = Math.atan2(dyB, dxB) * 0.35 + p.face * 0.65
          this.ball.vx = Math.cos(dir) * power
          this.ball.vy = Math.sin(dir) * power
          p.kickCd = 0.25
          this.lastScorer = p.name
          ev.kick = p.id
        }
        p.charge = 0
      }
      if (!a) p.charge = 0
      p.prevA = a
      // □ passe: para o colega mais bem colocado na direção para onde estás virado
      const c = !!pad?.c
      if (c && !p.prevC && p.kickCd === 0 && near) {
        const mates = this.players.filter((q) => q !== p && q.team === p.team)
        let best: PState | null = null
        let bestScore = -1
        for (const q of mates) {
          const ang = Math.atan2(q.y - p.y, q.x - p.x)
          const diff = Math.abs(Math.atan2(Math.sin(ang - p.face), Math.cos(ang - p.face)))
          const dist = Math.hypot(q.x - p.x, q.y - p.y)
          const score = Math.cos(diff) - dist / 2000
          if (diff < 1.3 && score > bestScore) (best = q), (bestScore = score)
        }
        const tx = best ? best.x + best.vx * 0.3 : p.x + Math.cos(p.face) * 300
        const ty = best ? best.y + best.vy * 0.3 : p.y + Math.sin(p.face) * 300
        const dist = Math.hypot(tx - p.x, ty - p.y) || 1
        const power = Math.min(820, 300 + dist * 1.15)
        this.ball.vx = ((tx - this.ball.x) / dist) * power
        this.ball.vy = ((ty - this.ball.y) / dist) * power
        p.kickCd = 0.25
        this.lastScorer = p.name
        ev.kick = p.id
      }
      p.prevC = c
      // △ carrinho: um arranque rápido para roubar a bola
      const d = !!pad?.d
      if (d && !p.prevD && p.tackle === 0 && !p.bot) {
        p.vx += Math.cos(p.face) * 520
        p.vy += Math.sin(p.face) * 520
        p.tackle = 1.1
        if (near) {
          this.ball.vx += Math.cos(p.face) * 380
          this.ball.vy += Math.sin(p.face) * 380
          this.lastScorer = p.name
        }
      }
      p.prevD = d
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

  /** o "comando" dos jogadores do computador (guarda-redes e adversários) */
  private botPad(p: PState): Pad {
    const b = this.ball
    const pad = { x: 0, y: 0, rx: 0, ry: 0, a: false, b: false, c: false, d: false, l1: false, r1: false, l2: false, r2: false, start: false, select: false, home: false } as Pad
    const goalX = p.team === 0 ? 0 : W // a baliza que defende
    const attackX = p.team === 0 ? W : 0
    const toward = (tx: number, ty: number, slow = 30) => {
      const dx = tx - p.x
      const dy = ty - p.y
      const d = Math.hypot(dx, dy)
      if (d > slow) {
        pad.x = dx / d
        pad.y = dy / d
      } else if (d > 4) {
        pad.x = (dx / d) * (d / slow)
        pad.y = (dy / d) * (d / slow)
      }
      return d
    }
    const dBall = Math.hypot(b.x - p.x, b.y - p.y)
    const near = dBall < p.r + b.r + 16
    if (p.bot === "gk") {
      const line = p.team === 0 ? 36 : W - 36
      const danger = Math.abs(b.x - goalX) < 260
      if (danger && dBall < 120) toward(b.x, b.y, 10)
      else toward(line + (p.team === 0 ? 1 : -1) * Math.min(40, Math.abs(b.x - goalX) / 10), Math.max(H / 2 - 85, Math.min(H / 2 + 85, b.y)), 20)
      if (near) {
        // aliviar para o lado do campo contrário
        p.face = Math.atan2(H / 2 - p.y + (Math.random() - 0.5) * 300, attackX - p.x)
        pad.a = p.kickCd === 0 && !p.prevA ? true : false
      }
      return pad
    }
    // jogador do computador: vai à bola e remata para a baliza
    const mates = this.players.filter((q) => q.team === p.team && q.bot !== "gk")
    const closest = mates.reduce((m, q) => (Math.hypot(b.x - q.x, b.y - q.y) < Math.hypot(b.x - m.x, b.y - m.y) ? q : m), mates[0])
    if (closest === p) {
      // aproxima-se por trás da bola, do lado contrário ao da baliza adversária
      const ang = Math.atan2(H / 2 - b.y, attackX - b.x)
      const behindX = b.x - Math.cos(ang) * 26
      const behindY = b.y - Math.sin(ang) * 26
      toward(dBall > 60 ? b.x : behindX, dBall > 60 ? b.y : behindY, 8)
      pad.b = dBall > 160 && p.stamina > 0.5
      if (near) {
        p.face = Math.atan2(H / 2 + (Math.random() - 0.5) * 120 - p.y, attackX - p.x)
        if (Math.abs(b.x - attackX) < 420) pad.a = !p.prevA
        else pad.c = !p.prevC && Math.random() < 0.02
      }
    } else {
      // os outros mantêm a posição entre a bola e a baliza
      toward((b.x + goalX) / 2, H / 2 + (b.y - H / 2) * 0.6, 40)
    }
    return pad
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
    const s = Math.min((cw - pad * 2) / (W + 120), (ch - pad * 2 - 70) / (H + 120))
    const ox = (cw - W * s) / 2
    const oy = (ch - H * s) / 2 + 30
    // estádio: bancadas com público
    const sky = ctx.createLinearGradient(0, 0, 0, ch)
    sky.addColorStop(0, "#0d1220")
    sky.addColorStop(1, "#06080e")
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, cw, ch)
    ctx.save()
    ctx.translate(ox, oy)
    ctx.scale(s, s)
    const stand = (x: number, y: number, w: number, h: number) => {
      ctx.fillStyle = "#1a2133"
      ctx.fillRect(x, y, w, h)
      const cols = ["#ff7a45", "#19e3b1", "#ffffff", "#4dabff", "#ffd23f", "#ff5d8f"]
      for (let i = 0; i < (w * h) / 90; i++) {
        const px = x + ((i * 37.7) % w)
        const py = y + ((i * 13.3 + Math.floor((i * 37.7) / w) * 9) % h)
        const jump = this.phase === "goal" ? Math.abs(Math.sin(t * 9 + i)) * 4 : Math.sin(t * 2 + i) * 0.6
        ctx.fillStyle = cols[i % cols.length]
        ctx.globalAlpha = 0.55
        ctx.fillRect(px, py - jump, 4, 4)
      }
      ctx.globalAlpha = 1
    }
    stand(-60, -58, W + 120, 44)
    stand(-60, H + 14, W + 120, 44)
    // relva cortada às riscas (como num estádio)
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = i % 2 ? "#2f9e4f" : "#2a9147"
      ctx.fillRect((W / 14) * i, 0, W / 14 + 1, H)
    }
    const vign = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, W * 0.7)
    vign.addColorStop(0, "rgba(255,255,255,.06)")
    vign.addColorStop(1, "rgba(0,0,0,.25)")
    ctx.fillStyle = vign
    ctx.fillRect(0, 0, W, H)
    ctx.strokeStyle = "rgba(255,255,255,.88)"
    ctx.lineWidth = 4
    ctx.strokeRect(2, 2, W - 4, H - 4)
    ctx.beginPath()
    ctx.moveTo(W / 2, 0)
    ctx.lineTo(W / 2, H)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(W / 2, H / 2, 85, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = "rgba(255,255,255,.88)"
    ctx.beginPath()
    ctx.arc(W / 2, H / 2, 5, 0, Math.PI * 2)
    ctx.fill()
    for (const side of [0, 1]) {
      const x = side ? W - 150 : 0
      ctx.strokeRect(x, H / 2 - 160, 150, 320)
      ctx.strokeRect(side ? W - 60 : 0, H / 2 - 90, 60, 180)
      ctx.beginPath()
      ctx.arc(side ? W - 110 : 110, H / 2, 4, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(side ? W - 110 : 110, H / 2, 70, side ? Math.PI * 0.62 : -Math.PI * 0.38, side ? Math.PI * 1.38 : Math.PI * 0.38)
      ctx.stroke()
    }
    // balizas com rede
    for (const side of [0, 1]) {
      const gx = side ? W : -34
      const gy = (H - GOAL) / 2
      ctx.fillStyle = "rgba(255,255,255,.1)"
      ctx.fillRect(gx, gy, 34, GOAL)
      ctx.strokeStyle = "rgba(255,255,255,.35)"
      ctx.lineWidth = 1
      for (let k = 0; k <= 34; k += 8) {
        ctx.beginPath()
        ctx.moveTo(gx + k, gy)
        ctx.lineTo(gx + k, gy + GOAL)
        ctx.stroke()
      }
      for (let k = 0; k <= GOAL; k += 8) {
        ctx.beginPath()
        ctx.moveTo(gx, gy + k)
        ctx.lineTo(gx + 34, gy + k)
        ctx.stroke()
      }
      ctx.strokeStyle = "#fff"
      ctx.lineWidth = 6
      ctx.beginPath()
      ctx.moveTo(side ? W : 0, gy)
      ctx.lineTo(side ? W + 34 : -34, gy)
      ctx.lineTo(side ? W + 34 : -34, gy + GOAL)
      ctx.lineTo(side ? W : 0, gy + GOAL)
      ctx.stroke()
    }

    // sombras
    const b = this.ball
    for (const p of this.players) {
      ctx.fillStyle = "rgba(0,0,0,.28)"
      ctx.beginPath()
      ctx.ellipse(p.x + 5, p.y + 8, p.r * 1.05, p.r * 0.7, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    // jogadores (vistos de cima: pés, corpo com a camisola, cabeça virada para onde corre)
    for (const p of this.players) {
      const kit = p.bot === "gk" ? "#ffd23f" : TEAM_COLORS[p.team]
      const cs = Math.cos(p.face)
      const sn = Math.sin(p.face)
      const sw = Math.sin(p.step) * 7
      ctx.fillStyle = "#1b1b1b"
      for (const k of [-1, 1]) {
        ctx.beginPath()
        ctx.arc(p.x + cs * sw * k - sn * 8 * k, p.y + sn * sw * k + cs * 8 * k, 6, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.face)
      ctx.fillStyle = kit
      ctx.beginPath()
      ctx.ellipse(0, 0, p.r * 0.72, p.r, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.lineWidth = 3
      ctx.strokeStyle = p.bot === "gk" ? "#222" : p.color
      ctx.stroke()
      ctx.fillStyle = "#f1c7a3"
      ctx.beginPath()
      ctx.arc(3, 0, p.r * 0.48, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = "#3b2416"
      ctx.beginPath()
      ctx.arc(-1, 0, p.r * 0.42, Math.PI * 0.5, Math.PI * 1.5)
      ctx.fill()
      ctx.restore()
      if (p.tackle > 0.8) {
        ctx.strokeStyle = "rgba(255,255,255,.5)"
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.moveTo(p.x - cs * 30, p.y - sn * 30)
        ctx.lineTo(p.x - cs * 55, p.y - sn * 55)
        ctx.stroke()
      }
      // raio de chuto quando perto da bola
      if (!p.bot && Math.hypot(b.x - p.x, b.y - p.y) < p.r + b.r + 16) {
        ctx.strokeStyle = "rgba(255,255,255,.7)"
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.r + 9, 0, Math.PI * 2)
        ctx.stroke()
      }
      // força do remate / energia
      if (p.charge > 0.05) {
        ctx.fillStyle = "rgba(0,0,0,.5)"
        ctx.fillRect(p.x - 22, p.y + p.r + 6, 44, 7)
        ctx.fillStyle = p.charge > 0.8 ? "#ff5d5d" : "#ffd23f"
        ctx.fillRect(p.x - 22, p.y + p.r + 6, 44 * p.charge, 7)
      } else if (!p.bot && p.stamina < 0.98) {
        ctx.fillStyle = "rgba(0,0,0,.4)"
        ctx.fillRect(p.x - 18, p.y + p.r + 6, 36, 5)
        ctx.fillStyle = p.stamina > 0.3 ? "#7CFFB2" : "#ff6b6b"
        ctx.fillRect(p.x - 18, p.y + p.r + 6, 36 * p.stamina, 5)
      }
      if (p.bot !== "gk") {
        ctx.font = "700 16px Inter, system-ui, sans-serif"
        ctx.textAlign = "center"
        ctx.lineWidth = 4
        ctx.strokeStyle = "rgba(0,0,0,.6)"
        ctx.strokeText(p.name.slice(0, 12), p.x, p.y - p.r - 11)
        ctx.fillStyle = p.bot ? "rgba(255,255,255,.7)" : "#fff"
        ctx.fillText(p.name.slice(0, 12), p.x, p.y - p.r - 11)
      }
    }
    // bola (com sombra e a rodar)
    const bs = Math.hypot(b.vx, b.vy)
    ctx.fillStyle = "rgba(0,0,0,.32)"
    ctx.beginPath()
    ctx.ellipse(b.x + 3 + bs * 0.004, b.y + 6, b.r, b.r * 0.7, 0, 0, Math.PI * 2)
    ctx.fill()
    if (bs > 500) {
      ctx.strokeStyle = "rgba(255,255,255,.25)"
      ctx.lineWidth = b.r
      ctx.lineCap = "round"
      ctx.beginPath()
      ctx.moveTo(b.x, b.y)
      ctx.lineTo(b.x - b.vx * 0.04, b.y - b.vy * 0.04)
      ctx.stroke()
      ctx.lineCap = "butt"
    }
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
