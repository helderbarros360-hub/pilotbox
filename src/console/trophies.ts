// Troféus dos jogos da Pilotbox (como os da PlayStation): ficam no utilizador e na conta (nuvem)
import { createStore } from "@/lib/mini-store"

export type Trophy = { id: string; title: string; desc: string; tier: "bronze" | "prata" | "ouro" | "platina"; icon: string }
export const TROPHIES: Trophy[] = [
  { id: "first-game", title: "Bem-vindo à Pilotbox", desc: "Joga o teu primeiro jogo da Pilotbox", tier: "bronze", icon: "🎮" },
  { id: "first-goal", title: "Golaço!", desc: "Marca um golo no Futebol", tier: "bronze", icon: "⚽" },
  { id: "goals-25", title: "Ponta de lança", desc: "Marca 25 golos no Futebol", tier: "prata", icon: "🥅" },
  { id: "first-boom", title: "Na mira", desc: "Destrói um tanque nos Tanques", tier: "bronze", icon: "💥" },
  { id: "booms-50", title: "Comandante", desc: "Destrói 50 tanques", tier: "prata", icon: "🎖️" },
  { id: "first-lap", title: "Primeira volta", desc: "Completa uma volta na Corrida", tier: "bronze", icon: "🏁" },
  { id: "laps-30", title: "Piloto de corrida", desc: "Completa 30 voltas na Corrida", tier: "prata", icon: "🏎️" },
  { id: "all-games", title: "Experimenta tudo", desc: "Joga o Futebol, os Tanques e a Corrida", tier: "prata", icon: "🧭" },
  { id: "party-4", title: "Casa cheia", desc: "Joga com 4 ou mais jogadores", tier: "prata", icon: "👨‍👩‍👧‍👦" },
  { id: "online", title: "Sem fronteiras", desc: "Joga online com a box de um amigo", tier: "ouro", icon: "🌍" },
  { id: "games-20", title: "Viciado na Pilotbox", desc: "Joga 20 partidas", tier: "ouro", icon: "🔥" },
  { id: "platinum", title: "Lenda da Pilotbox", desc: "Desbloqueia todos os outros troféus", tier: "platina", icon: "🏆" },
]
export const TIER_COLOR: Record<Trophy["tier"], string> = { bronze: "#cd7f32", prata: "#c0c7d0", ouro: "#ffcc33", platina: "#9fe6ff" }

type Data = { got: Record<string, number>; stats: Record<string, number> }
const key = (pid: string) => `playbox:tro:${pid}`
const load = (pid: string): Data => {
  try {
    const v = JSON.parse(localStorage.getItem(key(pid)) || "null")
    if (v?.got) return { got: v.got, stats: v.stats ?? {} }
  } catch {}
  return { got: {}, stats: {} }
}
export const trophyData = createStore<Record<string, Data>>({})
export function trophiesOf(pid: string): Data {
  const all = trophyData.get()
  if (!all[pid]) trophyData.set({ ...all, [pid]: load(pid) })
  return trophyData.get()[pid]
}
function save(pid: string, d: Data) {
  trophyData.set({ ...trophyData.get(), [pid]: d })
  try {
    localStorage.setItem(key(pid), JSON.stringify(d))
  } catch {}
}
/** junta troféus vindos da nuvem (de outra box) */
export function mergeTrophies(pid: string, cloud?: { got?: Record<string, number>; stats?: Record<string, number> }) {
  if (!cloud) return
  const d = trophiesOf(pid)
  const got = { ...cloud.got, ...d.got }
  const stats = { ...d.stats }
  for (const [k, v] of Object.entries(cloud.stats ?? {})) stats[k] = Math.max(stats[k] ?? 0, v)
  save(pid, { got, stats })
}
/** conta uma estatística e devolve os troféus novos que isso desbloqueou */
export function track(pid: string, ev: { stat?: string; add?: number; unlock?: string }): Trophy[] {
  const d = trophiesOf(pid)
  const got = { ...d.got }
  const stats = { ...d.stats }
  if (ev.stat) stats[ev.stat] = (stats[ev.stat] ?? 0) + (ev.add ?? 1)
  const fresh: string[] = []
  const give = (id: string) => {
    if (!got[id]) {
      got[id] = Date.now()
      fresh.push(id)
    }
  }
  if (ev.unlock) give(ev.unlock)
  const s = (k: string) => stats[k] ?? 0
  if (s("games") >= 1) give("first-game")
  if (s("games") >= 20) give("games-20")
  if (s("goals") >= 1) give("first-goal")
  if (s("goals") >= 25) give("goals-25")
  if (s("booms") >= 1) give("first-boom")
  if (s("booms") >= 50) give("booms-50")
  if (s("laps") >= 1) give("first-lap")
  if (s("laps") >= 30) give("laps-30")
  if (s("played-futebol") && s("played-tanques") && s("played-corrida")) give("all-games")
  if (TROPHIES.filter((t) => t.id !== "platinum").every((t) => got[t.id])) give("platinum")
  save(pid, { got, stats })
  return fresh.map((id) => TROPHIES.find((t) => t.id === id)!).filter(Boolean)
}
