// Loja e biblioteca da consola
import { createStore } from "@/lib/mini-store"

export type Genre = "acao" | "tiros" | "desporto" | "corridas" | "festa" | "estrategia" | "aventura"
export const GENRES: [Genre, string][] = [
  ["acao", "Ação"],
  ["tiros", "Tiros"],
  ["desporto", "Desporto"],
  ["corridas", "Corridas"],
  ["festa", "Festa"],
  ["estrategia", "Estratégia"],
  ["aventura", "Aventura e RPG"],
]
/** categorias em inglês (NVIDIA, Steam) → categoria da Pilotbox */
export function genreOf(tags: string[]): Genre | undefined {
  const t = tags.map((x) => x.toLowerCase())
  const has = (...k: string[]) => k.some((x) => t.some((y) => y.includes(x)))
  if (has("shooter", "fps")) return "tiros"
  if (has("sport", "football", "soccer")) return "desporto"
  if (has("racing", "driving")) return "corridas"
  if (has("strategy", "moba", "card")) return "estrategia"
  if (has("rpg", "role", "adventure", "massively", "mmo")) return "aventura"
  if (has("casual", "party", "family", "arcade", "puzzle", "platform")) return "festa"
  if (has("action", "fighting")) return "acao"
  return undefined
}

export type Item = {
  id: string
  title: string
  kind: "game" | "cloud" | "app" | "pc" // game = jogo da Pilotbox (descarrega-se); cloud = jogo na nuvem; app = aplicação
  ready: boolean
  sub: string
  desc: string
  players: string
  size: string
  bg: string
  icon: string
  url?: string
  needsPad?: boolean
  media?: boolean // aparece no separador "Multimédia"
  logo?: string // logótipo oficial (carregado do próprio serviço)
  steam?: number // jogo do Steam (app de PC: descarrega pelo Steam)
  epicSlug?: string // página do jogo na Epic Games Store
  epicApp?: string // nome interno do jogo na Epic (para saber se está instalado)
  tags?: string
  cover?: string // capa oficial do jogo
  genre?: Genre // categoria na Pilotbox Store
  pc?: { src: "steam" | "epic"; appid?: number; app?: string; owned?: boolean; slug?: string } // jogo de PC (descarrega para este computador)
}

// logótipo oficial de um site (serviço de ícones da Google, que vai buscar o ícone ao próprio site)
export const siteLogo = (domain: string) => `https://www.google.com/s2/favicons?domain=${domain}&sz=256`
/** logótipo oficial da marca (Simple Icons), em branco */
export const brandLogo = (slug: string) => `https://cdn.simpleicons.org/${slug}/ffffff`
/** abre o jogo diretamente no GeForce NOW (a pessoa entra uma vez na conta NVIDIA; fica guardada neste aparelho) */
export const gfnLink = (gameId: number) => `https://play.geforcenow.com/games?game-id=${gameId}`
export const steamCover = (appid: number) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`

// imagens oficiais atuais (da loja da Epic; o Rocket League já não está à venda no Steam, a capa de lá é antiga)
const RL_ART = "https://cdn1.epicgames.com/offer/9773aa1aa54f4f7b80e44bef04986cea/EGS_RocketLeague_PsyonixLLC_S1_2560x1440-636e2be15bbf463abd0c4d92fb7871a5?resize=1&w=640"
export const OFFICIAL_ART: [RegExp, string][] = [
  [/^rocket league/i, RL_ART],
  [/^fortnite$/i, "https://cdn1.epicgames.com/offer/fn/FNBR_43-00_MSEE_KeyArt_FN_Logo_EGS_Launcher_Blade_2560x1440_2560x1440-b575b2bd2d0d4892b520b4262617de93?resize=1&w=640"],
]
export const STORE: Item[] = [
  {
    id: "futebol", genre: "desporto", cover: "/covers/futebol.svg",
    title: "Futebol",
    kind: "game",
    ready: true,
    sub: "Desporto · 1 a 8 jogadores",
    desc: "Futebol visto de cima, 1 contra 1 até 4 contra 4. Corre, passa, chuta e marca antes que o tempo acabe.",
    players: "1–8 jogadores",
    size: "6 KB",
    bg: "linear-gradient(135deg,#1f8a43,#0d4f25)",
    icon: "⚽",
  },
  { id: "corrida", genre: "corridas", cover: "/covers/corrida.svg", title: "Corrida", kind: "game", ready: true, sub: "Corridas · 1 a 8 jogadores", desc: "Corridas de carrinhos vistos de cima: 3 voltas, cada um por si. Cuidado com a relva, que trava!", players: "1–8 jogadores", size: "9 KB", bg: "linear-gradient(135deg,#ff5d5d,#7a1f2b)", icon: "🏎️" },
  { id: "tanques", genre: "acao", cover: "/covers/tanques.svg", title: "Tanques", kind: "game", ready: true, sub: "Ação · 2 a 8 jogadores", desc: "Batalha de tanques numa arena com obstáculos, equipa contra equipa. As balas fazem ricochete! A primeira equipa a 10 pontos ganha.", players: "2–8 jogadores", size: "10 KB", bg: "linear-gradient(135deg,#6c4bff,#22175c)", icon: "💥" },
  { id: "desenhar", genre: "festa", cover: "/covers/desenhar.svg", title: "Desenha e adivinha", kind: "game", ready: false, sub: "Brevemente", desc: "Desenha no telemóvel e os outros adivinham na TV.", players: "3–8 jogadores", size: "—", bg: "linear-gradient(135deg,#ffb84d,#8a4a00)", icon: "🎨" },
  {
    id: "fortnite", genre: "tiros", logo: siteLogo("fortnite.com"), cover: "https://cdn1.epicgames.com/offer/fn/FNBR_43-00_MSEE_KeyArt_FN_Logo_EGS_Launcher_Blade_2560x1440_2560x1440-b575b2bd2d0d4892b520b4262617de93?resize=1&w=640", epicSlug: "fortnite", epicApp: "Fortnite",
    title: "Fortnite",
    kind: "cloud",
    ready: true,
    sub: "Na nuvem · GeForce NOW",
    desc: "Joga dentro da Pilotbox, sem instalar nada — no PC, no telemóvel ou na TV. Da primeira vez entras na conta NVIDIA (grátis) e ligas a tua conta Epic Games; depois fica guardado neste aparelho e abre logo o Fortnite.",
    players: "Online · até 100",
    size: "Nuvem",
    bg: "linear-gradient(135deg,#7b2ff7,#1d0a4a)",
    icon: "🪂",
    url: gfnLink(100013311),
    needsPad: true,
  },
  {
    id: "rocketleague", genre: "desporto", cover: RL_ART, logo: siteLogo("rocketleague.com"), epicSlug: "rocket-league", epicApp: "Sugar",
    title: "Rocket League",
    kind: "cloud",
    ready: true,
    sub: "Na nuvem · GeForce NOW",
    desc: "Futebol com carros! Grátis na Epic Games. Joga dentro da Pilotbox pelo GeForce NOW: da primeira vez entras na conta NVIDIA (grátis) e ligas a conta Epic; depois abre logo o jogo.",
    players: "Online · 1–4 no ecrã",
    size: "Nuvem",
    bg: "linear-gradient(135deg,#1e88ff,#ff7a00)",
    icon: "🚗",
    url: "https://play.geforcenow.com",
    needsPad: true,
  },
  {
    id: "xbox", logo: brandLogo("xbox"),
    title: "Xbox Cloud Gaming",
    kind: "app",
    ready: true,
    sub: "Centenas de jogos na nuvem",
    desc: "Joga jogos da Xbox sem os descarregar. Alguns são grátis, outros precisam de Game Pass. Precisa de comando.",
    players: "Depende do jogo",
    size: "Nuvem",
    bg: "linear-gradient(135deg,#107c10,#0a3d0a)",
    icon: "☁️",
    url: "https://www.xbox.com/play",
    needsPad: true,
  },
  { id: "youtube", logo: brandLogo("youtube"), title: "YouTube", kind: "app", media: true, ready: true, sub: "Vídeos na TV", desc: "Pesquisa e vê qualquer vídeo, os vídeos em alta e os teus canais, sem sair da Pilotbox.", players: "—", size: "Web", bg: "linear-gradient(135deg,#ff0033,#6b0015)", icon: "▶️", url: "https://www.youtube.com/tv" },
  { id: "twitch", logo: brandLogo("twitch"), title: "Twitch", kind: "app", media: true, ready: true, sub: "Diretos de jogos", desc: "Diretos dos teus streamers preferidos, dentro da Pilotbox.", players: "—", size: "Web", bg: "linear-gradient(135deg,#9146ff,#2b0d66)", icon: "📺", url: "https://www.twitch.tv" },
  { id: "spotify", logo: brandLogo("spotify"), title: "Spotify", kind: "app", media: true, ready: true, sub: "Música enquanto jogas", desc: "Ouve as playlists mais populares enquanto jogas, sem sair da Pilotbox.", players: "—", size: "Web", bg: "linear-gradient(135deg,#1db954,#0b3d1c)", icon: "🎵", url: "https://open.spotify.com" },
  {
    id: "gfn", logo: brandLogo("nvidia"),
    title: "GeForce NOW",
    kind: "cloud",
    ready: true,
    sub: "Os teus jogos do Steam e da Epic na nuvem",
    desc: "Joga dentro da Pilotbox os jogos que tens no Steam e na Epic Games, sem os instalar — também no telemóvel. Liga as tuas contas Steam/Epic à conta NVIDIA (grátis). No plano grátis as sessões duram cerca de 1 hora e pode haver fila.",
    players: "Os teus jogos",
    size: "Nuvem",
    bg: "linear-gradient(135deg,#76b900,#1d3300)",
    icon: "☁️",
    url: "https://play.geforcenow.com",
    needsPad: true,
  },
  // ---- lojas de jogos para PC: instalam-se e abrem a partir da box (app de computador)
  { id: "steam", logo: brandLogo("steam"), title: "Steam", kind: "app", ready: true, sub: "Loja de jogos", desc: "A loja do Steam dentro da Pilotbox: vê os jogos, os grátis e adiciona-os à tua conta. Para descarregar jogos para este PC, abre as opções (☰) e instala o Steam — os jogos instalados aparecem sozinhos no início da box.", players: "—", size: "≈ 2 MB + jogos", bg: "linear-gradient(135deg,#1b2838,#0b141e)", icon: "🎮" },
  { id: "epic", logo: brandLogo("epicgames"), title: "Epic Games", kind: "app", ready: true, sub: "Loja de jogos", desc: "A loja da Epic Games dentro da Pilotbox: apanha os jogos grátis de cada semana para a tua conta. Para descarregar jogos para este PC, abre as opções (☰) e instala a Epic — os jogos instalados aparecem sozinhos no início da box.", players: "—", size: "≈ 150 MB + jogos", bg: "linear-gradient(135deg,#2a2a2a,#0d0d0d)", icon: "🛒" },
  // ---- jogos grátis para PC (descarregam pelo Steam, a partir da box)
  ...([
    [1097150, "Fall Guys", "Corridas de obstáculos malucas com 32 jogadores.", "Festa · online", "🫘", "#ff4fa3"],
    [1677740, "Stumble Guys", "Corridas de eliminação até 32 jogadores, rápidas e divertidas.", "Festa · online", "🏃", "#ffb000"],
    [1665460, "eFootball", "Futebol com clubes e seleções reais, grátis.", "Desporto · online", "⚽", "#0050ff"],
    [291550, "Brawlhalla", "Lutas de plataformas até 8 jogadores, também no mesmo ecrã.", "Luta · 1–8", "🥊", "#2a8bff"],
    [230410, "Warframe", "Ação cooperativa no espaço com ninjas espaciais.", "Ação · co-op", "🌌", "#3a4a8a"],
    [236390, "War Thunder", "Batalhas com aviões, tanques e navios.", "Simulação · online", "✈️", "#7a5a2a"],
    [440, "Team Fortress 2", "O clássico de equipas com 9 classes.", "Ação · online", "🔧", "#b04a2a"],
    [570, "Dota 2", "Estratégia 5 contra 5 com mais de 100 heróis.", "Estratégia · online", "🛡️", "#a3261b"],
    [2767030, "Marvel Rivals", "Heróis e vilões da Marvel em batalhas 6 contra 6.", "Ação · online", "🦸", "#c0182b"],
    [1172470, "Apex Legends", "Battle royale em equipas de 3 com lendas.", "Ação · online", "🎯", "#d12a2a"],
    [730, "Counter-Strike 2", "O jogo tático de equipas mais jogado do Steam.", "Ação · online", "💣", "#e38b00"],
  ] as const).map(
    ([steam, title, desc, sub, icon, color]): Item => ({
      id: `steam-${steam}`,
      title,
      kind: "pc",
      ready: true,
      sub,
      desc: `${desc} Grátis.`,
      players: "Online",
      size: "PC",
      bg: `linear-gradient(135deg,${color},#0b0c11)`,
      icon,
      steam,
      cover: steamCover(steam),
    }),
  ),
]

const KEY = "playbox:library"
function load(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null")
    if (Array.isArray(v)) return v
  } catch {}
  // a consola já vem com estes instalados (como a PS5 traz alguns)
  return ["futebol", "youtube"]
}
export const library = createStore<string[]>(load())
function save(v: string[]) {
  library.set(v)
  try {
    localStorage.setItem(KEY, JSON.stringify(v))
  } catch {}
}
export const owned = (id: string) => library.get().includes(id)
export const addToLibrary = (id: string) => !owned(id) && save([id, ...library.get()])
export const removeFromLibrary = (id: string) => save(library.get().filter((x) => x !== id))
export const touch = (id: string) => save([id, ...library.get().filter((x) => x !== id)])

/** "Descarregar" um jogo da Pilotbox: vai buscar o código do jogo e guarda-o no aparelho */
export async function download(id: string, onProgress: (p: number) => void) {
  const started = performance.now()
  let done = false
  const job = (async () => {
    const { GAMES } = await import("./games/types")
    if (GAMES[id]) await GAMES[id].load()
    done = true
  })()
  // progresso suave (no mínimo ~1,6 s para se ver a barra)
  await new Promise<void>((res) => {
    const tick = () => {
      const t = (performance.now() - started) / 1600
      const p = done ? Math.min(1, Math.max(t, 0.9)) : Math.min(0.9, t)
      onProgress(p)
      if (p >= 1) return res()
      requestAnimationFrame(tick)
    }
    tick()
  })
  await job
  addToLibrary(id)
}

// ---- jogos do GeForce NOW (vêm da lista oficial da NVIDIA; guardados para abrir mais depressa)
export type GfnGame = { id: number; title: string; store: string; steam?: number; free: boolean; genre: string; genres?: string[] }
const GFN_KEY = "playbox:gfn"
export function gfnItem(g: GfnGame): Item {
  const hue = [...g.title].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
  return {
    id: `gfn-${g.id}`,
    title: g.title,
    kind: "cloud",
    ready: true,
    sub: g.free ? "Grátis" : "Precisas de ter o jogo",
    desc: `${g.title} a correr na nuvem, dentro da Pilotbox, sem instalar nada.${g.free ? " É grátis." : ` Tens de ter o jogo na tua conta ${g.store}.`} Da primeira vez entras na conta NVIDIA (grátis) e ligas a conta ${g.store}; depois fica guardado neste aparelho.`,
    players: g.genre || "Online",
    size: "Nuvem",
    bg: `linear-gradient(135deg,hsl(${hue} 65% 40%),hsl(${(hue + 40) % 360} 60% 14%))`,
    icon: "☁️",
    url: gfnLink(g.id),
    needsPad: true,
    cover: g.steam ? steamCover(g.steam) : undefined,
    tags: "gfn",
    genre: genreOf(g.genres ?? [g.genre]),
  }
}
function loadGfn(): Item[] {
  try {
    const v = JSON.parse(localStorage.getItem(GFN_KEY) || "null")
    if (Array.isArray(v)) return v.map(gfnItem)
  } catch {}
  return []
}
export const gfnItems = createStore<Item[]>(loadGfn())
const SKIP = /^(fortnite|rocket league)$/i
export async function refreshGfn() {
  try {
    const r = await fetch("/api/gfn/games")
    const d = (await r.json()) as { items: GfnGame[] }
    const list = d.items.filter((g) => !SKIP.test(g.title)).sort((a, b) => Number(b.free) - Number(a.free) || a.title.localeCompare(b.title))
    if (!list.length) return
    // guarda só o essencial dos grátis + os que estão na biblioteca
    const lib = new Set(library.get())
    const keep = list.filter((g) => g.free || lib.has(`gfn-${g.id}`))
    try {
      localStorage.setItem(GFN_KEY, JSON.stringify(keep))
    } catch {}
    gfnItems.set(keep.map(gfnItem))
  } catch {}
}

// ---- jogos de PC (Steam + Epic) juntos numa só lista da Pilotbox Store
export const pcItems = createStore<Item[]>([])
const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "")
export function pcItem(src: "steam" | "epic", o: { title: string; cover?: string; appid?: number; app?: string; owned?: boolean; slug?: string; free?: boolean; genre?: Genre }): Item {
  const hue = [...o.title].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
  return {
    id: src === "steam" ? `pcs-${o.appid}` : `pce-${o.app ?? norm(o.title)}`,
    title: o.title,
    kind: "pc",
    ready: true,
    sub: o.owned ? "Na tua conta" : "Grátis",
    desc: o.owned
      ? "Já é teu. Descarrega para este PC e joga a partir da Pilotbox, com o comando."
      : "Grátis. Descarrega para este PC e joga a partir da Pilotbox, com o comando. Quando acabar de descarregar, aparece no início.",
    players: "Online",
    size: "—",
    bg: `linear-gradient(135deg,hsl(${hue} 65% 40%),hsl(${(hue + 40) % 360} 60% 14%))`,
    icon: "🎮",
    cover: OFFICIAL_ART.find(([r]) => r.test(o.title))?.[1] ?? o.cover,
    needsPad: false,
    genre: o.genre,
    pc: { src, appid: o.appid, app: o.app, owned: o.owned, slug: o.slug },
  }
}
/** junta as listas e tira repetidos (o mesmo jogo no Steam e na Epic: fica o que já é teu, senão a Epic) */
export function mergePc(lists: Item[][]) {
  const out = new Map<string, Item>()
  for (const it of lists.flat()) {
    const k = norm(it.title)
    const prev = out.get(k)
    if (!prev || (!prev.pc?.owned && it.pc?.owned)) out.set(k, { ...it, genre: it.genre ?? prev?.genre, cover: it.cover ?? prev?.cover })
    else if (!prev.genre && it.genre) out.set(k, { ...prev, genre: it.genre })
  }
  return [...out.values()].sort((a, b) => Number(!!b.pc?.owned) - Number(!!a.pc?.owned) || a.title.localeCompare(b.title))
}

// ---- capas oficiais que faltam: a box pergunta ao servidor (Steam/Epic) e guarda neste aparelho
const ART_KEY = "playbox:art"
const artLoad = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(ART_KEY) || "{}")
  } catch {
    return {}
  }
}
export const artCache = createStore<Record<string, string>>(artLoad())
const asked = new Set<string>()
const queue: { key: string; title: string; slug?: string; appid?: number }[] = []
let running = 0
function pump() {
  while (running < 3 && queue.length) {
    const job = queue.shift()!
    running++
    fetch(`/api/art?t=${encodeURIComponent(job.title)}${job.slug ? `&slug=${encodeURIComponent(job.slug)}` : ""}${job.appid ? `&appid=${job.appid}` : ""}`)
      .then((r) => r.json())
      .then((d: { cover?: string }) => {
        const next = { ...artCache.get(), [job.key]: d.cover || "" }
        artCache.set(next)
        try {
          localStorage.setItem(ART_KEY, JSON.stringify(next))
        } catch {}
      })
      .catch(() => {})
      .finally(() => {
        running--
        pump()
      })
  }
}
/** capa oficial para um jogo sem imagem ("" = não há) */
export function artFor(title: string, slug?: string, appid?: number): string | undefined {
  const key = title.toLowerCase() + (appid ? `#${appid}` : "")
  const have = artCache.get()[key]
  if (have !== undefined) return have || undefined
  if (!asked.has(key)) {
    asked.add(key)
    queue.push({ key, title, slug, appid })
    pump()
  }
  return undefined
}
