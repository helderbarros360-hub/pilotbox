// Definições da consola (guardadas no aparelho da TV)
import { createStore } from "@/lib/mini-store"

export type ConsoleSettings = {
  volume: number // 0..100
  sfx: boolean
  scale: number // tamanho da interface: 85..125 (%)
  vibrate: boolean
  deadzone: number // 5..35 (%)
  minutes: number // duração dos jogos
  saver: boolean // protetor de ecrã
  consoleMode: boolean // Modo Consola (app de PC): esconde o Windows, só se vê a Pilotbox
  autostart: boolean // abrir a Pilotbox quando o PC liga
  pinHash: string // controlo parental: PIN (guardado só como "impressão digital")
  pinSettings: boolean // pedir PIN para abrir as Definições
  pinStore: boolean // pedir PIN para abrir a loja
  dailyLimit: number // minutos de jogo por dia (0 = sem limite)
}

const KEY = "playbox:settings"
const DEFAULTS: ConsoleSettings = { volume: 70, sfx: true, scale: 100, vibrate: true, deadzone: 15, minutes: 3, saver: true, consoleMode: false, autostart: false, pinHash: "", pinSettings: false, pinStore: false, dailyLimit: 0 }

function load(): ConsoleSettings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") }
  } catch {
    return DEFAULTS
  }
}

export const settings = createStore<ConsoleSettings>(load())
export function setSetting<K extends keyof ConsoleSettings>(k: K, v: ConsoleSettings[K]) {
  const next = { ...settings.get(), [k]: v }
  settings.set(next)
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {}
}
export function resetSettings() {
  settings.set({ ...DEFAULTS })
  try {
    localStorage.removeItem(KEY)
  } catch {}
}
