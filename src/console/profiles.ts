// Utilizadores da consola (como as contas na PlayStation), guardados no aparelho da TV.
import { createStore } from "@/lib/mini-store"

export type Profile = {
  id: string
  name: string
  avatar: number // índice em AVATARS
  wallpaper: string // id em WALLPAPERS, "game" (arte do jogo) ou "custom"
  acc?: string // conta online (ID online para amigos)
  uid?: string // conta Pilotbox (e-mail) — a mesma em todas as boxes
  email?: string
  createdAt: number
}

export const AVATARS = [
  { e: "🦊", bg: "#ff7a45" },
  { e: "🐼", bg: "#e6e6e6" },
  { e: "🐯", bg: "#ffb84d" },
  { e: "🐸", bg: "#5ee08a" },
  { e: "🐙", bg: "#ff7ac6" },
  { e: "🦄", bg: "#c77dff" },
  { e: "🐲", bg: "#19e3b1" },
  { e: "🤖", bg: "#4dabff" },
  { e: "👾", bg: "#8b7bff" },
  { e: "🦁", bg: "#ffc83d" },
  { e: "🐵", bg: "#c08a5b" },
  { e: "🐧", bg: "#6fd3ff" },
  { e: "🦈", bg: "#5b8cff" },
  { e: "🐺", bg: "#9aa3b5" },
  { e: "🦖", bg: "#7bd389" },
  { e: "⚡", bg: "#ffe14d" },
]

const KEY = "playbox:profiles"
const CUR = "playbox:current"
const wpKey = (id: string) => `playbox:wp:${id}`

function load(): Profile[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null")
    if (Array.isArray(v)) return v
  } catch {}
  return []
}
export const profiles = createStore<Profile[]>(load())
export const current = createStore<string | null>(null)

function save(list: Profile[]) {
  profiles.set(list)
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {}
}

export const lastUser = () => {
  try {
    return localStorage.getItem(CUR)
  } catch {
    return null
  }
}
export function signIn(id: string) {
  current.set(id)
  try {
    localStorage.setItem(CUR, id)
  } catch {}
}
export const me = () => profiles.get().find((p) => p.id === current.get()) ?? null

export const newProfileId = () => Math.random().toString(36).slice(2, 10)
export function createProfile(name: string, avatar: number, extra: Partial<Profile> = {}): Profile {
  const p: Profile = { id: newProfileId(), name: name.trim().slice(0, 16) || "Jogador", avatar, wallpaper: "game", createdAt: Date.now(), ...extra }
  save([...profiles.get(), p])
  return p
}
export function updateProfile(id: string, patch: Partial<Profile>) {
  save(profiles.get().map((p) => (p.id === id ? { ...p, ...patch } : p)))
}
export function deleteProfile(id: string) {
  save(profiles.get().filter((p) => p.id !== id))
  try {
    localStorage.removeItem(wpKey(id))
  } catch {}
  if (current.get() === id) current.set(null)
}

// ---- imagem de fundo própria (uma por utilizador)
export const customWallpaper = createStore<Record<string, string>>({})
export function getCustom(id: string) {
  const cached = customWallpaper.get()[id]
  if (cached !== undefined) return cached
  let v = ""
  try {
    v = localStorage.getItem(wpKey(id)) || ""
  } catch {}
  customWallpaper.set({ ...customWallpaper.get(), [id]: v })
  return v
}
/** guarda a imagem; devolve false se não houver espaço no aparelho */
export function setCustom(id: string, dataUrl: string) {
  try {
    localStorage.setItem(wpKey(id), dataUrl)
  } catch {
    return false
  }
  customWallpaper.set({ ...customWallpaper.get(), [id]: dataUrl })
  updateProfile(id, { wallpaper: "custom" })
  return true
}

/** reduz uma imagem para caber bem no ecrã (e no armazenamento) */
export async function shrinkImage(src: Blob | string, max = 1600, quality = 0.82): Promise<string> {
  const url = typeof src === "string" ? src : URL.createObjectURL(src)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement("canvas")
    c.width = Math.round(img.naturalWidth * k)
    c.height = Math.round(img.naturalHeight * k)
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL("image/jpeg", quality)
  } finally {
    if (typeof src !== "string") URL.revokeObjectURL(url)
  }
}
