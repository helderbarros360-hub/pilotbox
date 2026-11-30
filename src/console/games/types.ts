// O que todos os jogos da Pilotbox têm de saber fazer (para a box, o lobby e o modo online)
import type { Pad } from "../net"

export type GamePlayer = { id: string; name: string; team: 0 | 1; color: string }
export type GameEvents = {
  sound?: "kick" | "goal" | "whistle" | "hit" | "boom" | "shoot" | "lap"
  /** jogadores a vibrar (telemóveis) */
  buzz?: { id: string; ms: number }[]
  end?: boolean
}
export type GameResult = { title: string; big?: [number, number]; lines?: { name: string; color: string; value: string }[] }

export interface BoxGame {
  update(dt: number, pads: Map<string, Pad>): GameEvents
  draw(ctx: CanvasRenderingContext2D, cw: number, ch: number, t: number): void
  /** estado para o modo online */
  snapshot(): unknown
  apply(s: unknown): void
  result(): GameResult
  /** conta-se para tocar sons do lado do amigo (modo online) */
  soundSeq: number
  lastSound?: GameEvents["sound"]
}

export type GameInfo = {
  id: string
  title: string
  icon: string
  teams: boolean // usa equipas no lobby
  help: string // controlos
  load: () => Promise<{ create: (players: GamePlayer[], minutes: number) => BoxGame }>
}

export const GAMES: Record<string, GameInfo> = {
  futebol: { id: "futebol", title: "Futebol", icon: "⚽", teams: true, help: "Analógico mexe · ✕ remata (segura para mais força) · □ passa · △ carrinho · ○/R2 corre · sozinho joga contra o computador", load: () => import("../football") },
  tanques: { id: "tanques", title: "Tanques", icon: "💥", teams: true, help: "Analógico esquerdo mexe · analógico direito aponta · ✕/R2 dispara", load: () => import("./tanks") },
  corrida: { id: "corrida", title: "Corrida", icon: "🏎️", teams: false, help: "Analógico vira · ✕/R2 acelera · ○/L2 trava", load: () => import("./racing") },
}
