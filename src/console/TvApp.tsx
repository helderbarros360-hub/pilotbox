import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import QRCode from "qrcode"
import { useNavigate } from "react-router-dom"
import { Monitor, Bell, Bluetooth, Camera, Lock, Mic, MicOff, Trophy as TrophyIcon, Cable, Check, Cloud, Download, Gamepad2, Globe, UserPlus, HardDrive, Keyboard, LayoutGrid, Library, Power, Settings2, ShoppingBag, Smartphone, Users, Wifi, WifiOff } from "lucide-react"
import { BUTTONS, EMPTY_PAD, PhoneLink, TvHost, clearKeys, fixPad, isLocal, type OnlinePlayer, type ToPhone, padActive, readGamepads, readKeyboard, type Btn, type LocalPad, type Pad, type Remote } from "./net"
import { GAMES, type BoxGame } from "./games/types"
import { TEAM_COLORS, TEAM_NAMES } from "./teams"
import { sfx } from "./sfx"
import { resetSettings, setSetting, settings, type ConsoleSettings } from "./settings"
import { GENRES, OFFICIAL_ART, type Genre, STORE, artCache, artFor, addToLibrary, download, gfnItems, library, mergePc, pcItem, pcItems, refreshGfn, removeFromLibrary, siteLogo, steamCover, touch, type Item } from "./library"
import { AVATARS, createProfile, newProfileId, current, customWallpaper, deleteProfile, getCustom, lastUser, profiles, setCustom, shrinkImage, signIn, updateProfile, type Profile } from "./profiles"
import { WALLPAPERS } from "./wallpapers"
import { IN_BOX } from "./apps"
import { useStore } from "@/lib/mini-store"
import * as social from "@/lib/social"
import * as account from "@/lib/account"
import { joinParty, leaveParty, setMuted, voice } from "@/lib/voice"
import { BUILD, report, setAppVersion, watchErrors } from "@/lib/report"
import { TIER_COLOR, TROPHIES, mergeTrophies, track, trophiesOf, trophyData } from "./trophies"
import { canInstall, install, installed, isAndroid, isIOS, isWindows } from "@/lib/install"
import { PcHost, hostCfg, saveHostCfg } from "@/lib/remotepc"
import { FULL_APPS, hostBridge, epicBridge, markAppOpen, openInBox, storageBridge, type Capture, type StorageInfo, type EpicGame, fullAppOpen, onAppUpdate, onExternalLauncher, getLaunchers, getPcGames, installLauncher, onLauncherDownload, isNativeApp, launchPcGame, nativePlatform, onFullAppClosed, openBluetoothSettings, openCloudGame, openFullApp, quitApp, type PcGame } from "@/lib/native"

// ============================================================================ tipos
type Kind = "phone" | "pad" | "keys" | "online"
type SyncMsg = Extract<ToPhone, { t: "sync" }>
type KbPurpose = "yt" | "join" | "handle" | "add" | "email" | "password" | "field"
const KB_TITLE: Record<KbPurpose, string> = { yt: "Pesquisar no YouTube", join: "Código da box do teu amigo", handle: "Escolhe o teu ID online", add: "ID online do teu amigo", email: "E-mail da conta Pilotbox", password: "Palavra-passe", field: "" }
// no e-mail e na palavra-passe o "ç" dá lugar ao "@"
const kbRows = (p: KbPurpose) => (p === "email" || p === "password" ? KB_ROWS.map((r) => r.replace("ç", "@")) : KB_ROWS)
const FR_TABS = ["Amigos", "Pedidos", "Adicionar"] as const
type Player = { id: string; name: string; slot: number; color: string; team: 0 | 1; kind: Kind; label: string; ms?: number }
type Screen = "boot" | "users" | "newuser" | "home" | "store" | "library" | "settings" | "app" | "youtube" | "guest" | "friends" | "epic" | "signup" | "verify" | "captures" | "trophies" | "chat" | "notifs" | "profile" | "voice" | "lobby" | "game" | "end"
type Overlay = null | "quick" | "pair" | "item" | "confirm" | "pause" | "keyboard" | "online" | "fmenu" | "invite" | "menu" | "playing"
type Press = { id: string; left: boolean; right: boolean; up: boolean; down: boolean } & Record<Btn, boolean>
type Toast = { id: number; text: string; color: string; icon?: ReactNode }
type Video = { id: string; title: string; channel: string; channelId: string; thumb: string; published: string; live: boolean; duration: string; views?: number }
type Tile = { kind: "item"; item: Item } | { kind: "pc"; game: PcGame } | { kind: "store" } | { kind: "library" } | { kind: "apps" }
// jogos da loja que também podem estar instalados no PC
const PC_MATCH: Record<string, RegExp> = { fortnite: /^fortnite$/i, rocketleague: /rocket league/i }

const COLORS = ["#ff5d5d", "#4dabff", "#5ee08a", "#ffb84d", "#c77dff", "#4de0d6", "#ff7ac6", "#e6e6e6"]
const SAVER_AFTER = 120_000
const byId = (id: string) => STORE.find((x) => x.id === id) ?? gfnItems.get().find((x) => x.id === id) ?? pcItems.get().find((x) => x.id === id)
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

// teclado no ecrã
const KB_ROWS = ["1234567890", "qwertyuiop", "asdfghjklç", "zxcvbnm-_."]
const KB_SPECIAL = ["Aa", "Espaço", "Apagar", "Concluir"]

// YouTube
const YT_TABS = [
  { label: "Pesquisar", kind: "search" },
  { label: "Em alta", kind: "trending", cat: "" },
  { label: "Música", kind: "trending", cat: "music" },
  { label: "Jogos", kind: "trending", cat: "gaming" },
  { label: "Desporto", kind: "trending", cat: "sports" },
  { label: "Entretenimento", kind: "trending", cat: "entertainment" },
  { label: "Comédia", kind: "trending", cat: "comedy" },
] as const
const fmtViews = (n?: number) => (n === undefined ? "" : n >= 1e9 ? `${(n / 1e9).toFixed(1)} mil M` : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(".0", "")} M` : n >= 1e3 ? `${Math.round(n / 1e3)} mil` : String(n))
function ago(iso: string) {
  const d = (Date.now() - new Date(iso).getTime()) / 1000
  if (!iso || isNaN(d)) return ""
  if (d < 3600) return `há ${Math.max(1, Math.round(d / 60))} min`
  if (d < 86400) return `há ${Math.round(d / 3600)} h`
  if (d < 86400 * 30) return `há ${Math.round(d / 86400)} dias`
  if (d < 86400 * 365) return `há ${Math.round(d / 86400 / 30)} meses`
  return `há ${Math.round(d / 86400 / 365)} anos`
}

function fmtBytes(n: number) {
  if (n < 1024) return `${Math.round(n)} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(1)} GB`
}
function parseSize(s: string) {
  const m = /([\d.,]+)\s*(KB|MB|GB)/i.exec(s)
  if (!m) return 0
  return parseFloat(m[1].replace(",", ".")) * { KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 }[m[2].toUpperCase() as "KB"]
}

// loja
const STORE_CATS = ["Destaques", ...GENRES.map(([, n]) => n), "Os teus jogos", "Apps"]
// os jogos de PC (Steam) do catálogo fixo ficam escondidos (agora vêm da lista dinâmica)
const SHOWN = STORE.filter((x) => x.kind !== "pc")
const normT = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "")
const isAppItem = (x: Item) => x.kind === "app" || x.id === "gfn"
/** todos os jogos (da box, na nuvem e de PC), sem repetidos: no PC fica a versão para descarregar */
function allGames(): Item[] {
  const desk = nativePlatform() === "desktop"
  const order = desk ? [pcItems.get(), SHOWN.filter((x) => !isAppItem(x)), gfnItems.get()] : [SHOWN.filter((x) => !isAppItem(x)), gfnItems.get()]
  const out = new Map<string, Item>()
  for (const it of order.flat()) {
    const k = normT(it.title)
    if (!out.has(k)) out.set(k, it)
    else if (!out.get(k)!.genre && it.genre) out.set(k, { ...out.get(k)!, genre: it.genre })
  }
  return [...out.values()]
}
const storeList = (cat: number): Item[] => {
  const games = allGames()
  if (cat === 0) {
    const box = games.filter((x) => x.kind === "game")
    const star = games.filter((x) => x.kind !== "game" && (x.pc?.owned || /^(fortnite|rocket league|goals)$/i.test(x.title)))
    const top = games.filter((x) => x.kind !== "game" && x.cover && !star.includes(x)).slice(0, 16)
    return [...box.sort((a, b) => Number(b.ready) - Number(a.ready)), ...star, ...top]
  }
  if (cat <= GENRES.length) return games.filter((x) => x.genre === GENRES[cat - 1][0])
  if (cat === GENRES.length + 1) {
    const lib = new Set(library.get())
    return games.filter((x) => x.pc?.owned || lib.has(x.id))
  }
  return SHOWN.filter(isAppItem)
}

// definições
type Row =
  | { id: keyof ConsoleSettings; label: string; kind: "range"; min: number; max: number; step: number; unit: string }
  | { id: keyof ConsoleSettings; label: string; kind: "bool" }
  | { id: "wallpaper"; label: string; kind: "choice" }
  | { id: "kick"; label: string; kind: "cycle" }
  | { id: string; label: string; kind: "action"; hint?: string }
  | { id: string; label: string; kind: "info"; hint: string }
const SECTIONS: { name: string; icon: ReactNode; rows: Row[] }[] = [
  {
    name: "Utilizadores",
    icon: <Users />,
    rows: [
      { id: "account", label: "Conta Pilotbox (entrar ou criar)", kind: "action", hint: "O mesmo utilizador em qualquer box" },
      { id: "editUser", label: "Mudar nome e avatar", kind: "action" },
      { id: "switchUser", label: "Mudar de utilizador", kind: "action" },
      { id: "newUser", label: "Adicionar utilizador", kind: "action" },
      { id: "deleteUser", label: "Eliminar este utilizador", kind: "action" },
    ],
  },
  {
    name: "Tema e fundo",
    icon: <LayoutGrid />,
    rows: [
      { id: "wallpaper", label: "Imagem de fundo", kind: "choice" },
      { id: "pickImage", label: "Escolher uma imagem deste aparelho", kind: "action", hint: "Abre os ficheiros (usa o rato ou o toque)" },
      { id: "phoneImage", label: "Enviar uma imagem do telemóvel", kind: "info", hint: "No comando do telemóvel, toca em ⚙ → Imagem de fundo" },
      { id: "scale", label: "Tamanho da interface", kind: "range", min: 85, max: 125, step: 5, unit: "%" },
    ],
  },
  {
    name: "Comandos",
    icon: <Gamepad2 />,
    rows: [
      { id: "pair", label: "Emparelhar um comando", kind: "action", hint: "Telemóvel, PS4, PS5 ou Xbox" },
      { id: "bluetooth", label: "Abrir as definições de Bluetooth", kind: "action", hint: "Comando PS liga mas não mexe? Fecha o Steam ou desliga lá o \"Suporte de configuração PlayStation\"" },
      { id: "kick", label: "Desligar comando", kind: "cycle" },
      { id: "vibrate", label: "Vibração (telemóveis e comandos)", kind: "bool" },
      { id: "deadzone", label: "Zona morta dos analógicos", kind: "range", min: 5, max: 35, step: 5, unit: "%" },
    ],
  },
  {
    name: "Som",
    icon: <span className="text-[2.6vh]">🔊</span>,
    rows: [
      { id: "volume", label: "Volume", kind: "range", min: 0, max: 100, step: 10, unit: "%" },
      { id: "sfx", label: "Sons do menu", kind: "bool" },
    ],
  },
  {
    name: "Jogos",
    icon: <span className="text-[2.6vh]">⚽</span>,
    rows: [{ id: "minutes", label: "Duração dos jogos", kind: "range", min: 1, max: 10, step: 1, unit: " min" }],
  },
  {
    name: "Armazenamento",
    icon: <HardDrive />,
    rows: [
      { id: "storageWhere", label: "Onde guardar os jogos", kind: "action", hint: "Este PC ou um disco externo (como na PS5)" },
      { id: "importGames", label: "Trazer jogos que já tenho", kind: "action", hint: "Os jogos instalados pela Epic passam a abrir pela box, sem descarregar" },
      { id: "manageGames", label: "Gerir jogos e apps instalados", kind: "action", hint: "Abre a biblioteca para desinstalar" },
      { id: "clearCache", label: "Limpar ficheiros temporários", kind: "action", hint: "Os jogos e os utilizadores não são apagados" },
    ],
  },
  {
    name: "Controlo parental",
    icon: <Lock />,
    rows: [
      { id: "setPin", label: "PIN do controlo parental", kind: "action", hint: "4 números · pedido para mudar estas opções" },
      { id: "pinSettings", label: "Pedir PIN para abrir as Definições", kind: "bool" },
      { id: "pinStore", label: "Pedir PIN para abrir a loja", kind: "bool" },
      { id: "dailyLimit", label: "Tempo de jogo por dia (0 = sem limite)", kind: "range", min: 0, max: 300, step: 15, unit: " min" },
    ],
  },
  {
    name: "Sistema",
    icon: <Settings2 />,
    rows: [
      { id: "pcPlay", label: "Jogar no meu PC de casa", kind: "action", hint: "Abre os jogos instalados no teu PC de casa, aqui (código + PIN)" },
      { id: "pcHost", label: "O meu PC: jogar este PC noutro sítio", kind: "action" },
      { id: "pcPad", label: "O meu PC: instalar o comando virtual", kind: "action", hint: "Uma vez, neste PC de casa: para os jogos receberem o comando de longe" },
      { id: "pcNewPin", label: "O meu PC: mudar o PIN", kind: "action", hint: "Quem tinha o PIN antigo deixa de conseguir entrar" },
      { id: "consoleMode", label: "Modo Consola", kind: "bool" },
      { id: "autostart", label: "Abrir a Pilotbox quando o PC liga", kind: "bool" },
      { id: "install", label: "Instalar a Pilotbox neste aparelho", kind: "action", hint: "Fica com ícone e abre em ecrã inteiro, como uma consola" },
      { id: "version", label: "Versão", kind: "info", hint: "" },
      { id: "saver", label: "Protetor de ecrã", kind: "bool" },
      { id: "fullscreen", label: "Ecrã inteiro", kind: "action" },
      { id: "reset", label: "Repor definições", kind: "action" },
      { id: "off", label: "Desligar a Pilotbox", kind: "action" },
    ],
  },
]

const QUICK = [
  { id: "home", label: "Início", icon: <LayoutGrid /> },
  { id: "library", label: "Biblioteca", icon: <Library /> },
  { id: "store", label: "Loja", icon: <ShoppingBag /> },
  { id: "pair", label: "Comandos", icon: <Gamepad2 /> },
  { id: "friends", label: "Amigos", icon: <Users /> },
  { id: "captures", label: "Capturas", icon: <Camera /> },
  { id: "trophies", label: "Troféus", icon: <TrophyIcon /> },
  { id: "voice", label: "Voz", icon: <Mic /> },
  { id: "mypc", label: "O meu PC", icon: <Monitor /> },
  { id: "users", label: "Utilizador", icon: <UserPlus /> },
  { id: "settings", label: "Definições", icon: <Settings2 /> },
  { id: "off", label: "Desligar", icon: <Power /> },
] as const
const PAUSE = ["Continuar", "Recomeçar", "Emparelhar comandos", "Sair do jogo"]

function actionLabel(it: Item, have: boolean, dl: boolean) {
  if (dl) return "A descarregar…"
  if (!it.ready) return "Brevemente"
  if (it.kind === "game") return have ? "Jogar" : "Descarregar"
  return have ? "Abrir" : "Obter"
}

// ============================================================================ peças de interface
const GLYPH: Record<string, [string, string]> = { a: ["✕", "#8fb4ff"], b: ["○", "#ff7a7a"], c: ["□", "#ff9be0"], d: ["△", "#5ee8b0"], start: ["☰", "#fff"], home: ["⌂", "#fff"], l1: ["L1", "#fff"] }
function G({ k }: { k: keyof typeof GLYPH }) {
  const [s, c] = GLYPH[k]
  return (
    <span className="mx-[0.3vh] inline-grid size-[2.6vh] place-items-center rounded-full bg-white/10 align-middle text-[1.6vh] font-black" style={{ color: c }}>
      {s}
    </span>
  )
}
function Hints({ items }: { items: [keyof typeof GLYPH, string][] }) {
  return (
    <div className="flex flex-wrap items-center gap-[2.4vh] text-[1.8vh] text-white/70">
      {items.map(([k, t]) => (
        <span key={k + t}>
          <G k={k} /> {t}
        </span>
      ))}
    </div>
  )
}
function Avatar({ i, size = 6, ring = false }: { i: number; size?: number; ring?: boolean }) {
  const a = AVATARS[i % AVATARS.length]
  return (
    <span className={`grid shrink-0 place-items-center rounded-full ${ring ? "ring-[0.5vh] ring-white" : ""}`} style={{ width: `${size}vh`, height: `${size}vh`, background: a.bg, fontSize: `${size * 0.55}vh` }}>
      {a.e}
    </span>
  )
}
function ItemArt({ it: it0, big = false }: { it: Item; big?: boolean }) {
  // imagens oficiais quando existem; se faltar ou não carregar, vai buscá-la ao Steam/Epic; senão fica o ícone por baixo
  useStore(artCache)
  const [bad, setBad] = useState("")
  const game = it0.kind === "pc" || it0.kind === "cloud"
  const steamId = it0.pc?.appid ?? Number(/steam\/apps\/(\d+)/.exec(it0.cover ?? "")?.[1]) ?? undefined
  const needs = game && !it0.logo && (!it0.cover || bad === it0.cover)
  const fetched = needs ? artFor(it0.title, it0.pc?.slug, steamId || undefined) : undefined
  const it = needs ? { ...it0, cover: fetched && fetched !== bad ? fetched : undefined } : it0
  const hide = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.target as HTMLImageElement
    if (game && img.getAttribute("src") === it0.cover) return setBad(it0.cover)
    img.style.display = "none"
  }
  return (
    <span className="absolute inset-0 overflow-hidden" style={{ background: it.bg }}>
      <span className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,.25),transparent_55%)]" />
      <span className={`absolute ${big ? "right-[6%] top-1/2 -translate-y-1/2 text-[40vh] opacity-90" : "inset-0 grid place-items-center text-[6.5vh]"} drop-shadow-2xl`}>{it.icon}</span>
      {it.logo && !it.cover && (
        <span className={`absolute ${big ? "right-[8%] top-1/2 size-[42vh] -translate-y-1/2" : "inset-0 m-auto size-[58%]"} grid place-items-center`} style={{ background: it.bg }}>
          <img src={it.logo} alt="" className="h-full w-full object-contain drop-shadow-2xl" onError={(e) => (((e.target as HTMLImageElement).parentElement as HTMLElement).style.display = "none")} />
        </span>
      )}
      {it.cover && <img src={it.cover} alt="" loading="lazy" className={`absolute inset-0 h-full w-full object-cover ${big ? "opacity-90" : ""}`} onError={hide} />}
    </span>
  )
}
// imagens oficiais de jogos conhecidos que estejam instalados sem capa (ex.: pela Epic)
const KNOWN_ART: [RegExp, { cover?: string; logo?: string }][] = [
  [/rocket league/i, { cover: OFFICIAL_ART[0][1] }],
  [/^fortnite$/i, { cover: OFFICIAL_ART[1][1] }],
  [/^fortnite$/i, { logo: siteLogo("fortnite.com") }],
  [/fall guys/i, { cover: steamCover(1097150) }],
]
function PcArt({ g, big = false }: { g: PcGame; big?: boolean }) {
  const known = KNOWN_ART.find(([r]) => r.test(g.title))?.[1]
  useStore(artCache)
  const cover = g.image ?? known?.cover ?? artFor(g.title)
  const logo = !cover ? known?.logo : undefined
  const hue = [...g.title].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
  return (
    <span className="absolute inset-0 overflow-hidden" style={{ background: `linear-gradient(135deg,hsl(${hue} 70% 42%),hsl(${(hue + 40) % 360} 60% 16%))` }}>
      {!big && <span className="absolute inset-0 grid place-items-center px-[1vh] text-center text-[2vh] font-black leading-tight text-white drop-shadow-lg">{g.title}</span>}
      {logo && <img src={logo} alt="" className={`absolute inset-0 m-auto object-contain drop-shadow-2xl ${big ? "right-[8%] left-auto size-[42vh]" : "size-[58%]"}`} onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />}
      {cover && <img src={cover} alt="" className={`absolute inset-0 h-full w-full object-cover ${big ? "opacity-90" : ""}`} onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />}
    </span>
  )
}
function SpecialArt({ t }: { t: Exclude<Tile["kind"], "item" | "pc"> }) {
  const map = {
    store: { bg: "linear-gradient(135deg,#19e3b1,#0c6d8f)", icon: <ShoppingBag className="size-[45%]" /> },
    library: { bg: "linear-gradient(135deg,#3a3f55,#1a1c26)", icon: <Library className="size-[45%]" /> },
    apps: { bg: "linear-gradient(135deg,#3a3f55,#1a1c26)", icon: <LayoutGrid className="size-[45%]" /> },
  }[t]
  return (
    <span className="absolute inset-0 grid place-items-center text-white" style={{ background: map.bg }}>
      {map.icon}
    </span>
  )
}

// ============================================================================ consola
export default function TvApp() {
  const host = useMemo(() => new TvHost(), [])
  const nav = useNavigate()
  const cfg = useStore(settings)
  const lib = useStore(library)
  useStore(gfnItems) // a loja redesenha quando chega a lista do GeForce NOW
  useStore(pcItems)
  useEffect(() => {
    refreshGfn()
  }, [])
  const users = useStore(profiles)
  const meId = useStore(current)
  const customs = useStore(customWallpaper)
  const myAcc = useStore(social.myAccount)
  const socialSt = useStore(social.socialState)
  const fl = useStore(social.friends)
  const invs = useStore(social.invites)
  const onlineCount = fl.filter((x) => x.s === "ok" && social.isOnline(x.presence)).length
  const pendingIn = fl.filter((x) => x.s === "in").length + invs.length
  const [players, setPlayers] = useState<Player[]>([])
  const [qr, setQr] = useState("")
  const [net, setNet] = useState<"starting" | "ready" | "error">("starting")
  const [toasts, setToasts] = useState<Toast[]>([])
  const [dl, setDl] = useState<{ id: string; p: number } | null>(null)
  const [, setTick] = useState(0)
  const bump = () => setTick((x) => (x + 1) % 1e9)
  const fileInput = useRef<HTMLInputElement>(null)
  const ytPaused = useRef(false)
  // jogos instalados no PC (só na app de computador)
  const [pcGames, setPcGames] = useState<PcGame[]>([])
  const pcRef = useRef<PcGame[]>([])
  pcRef.current = pcGames
  const loadPcGames = () => {
    if (nativePlatform() === "desktop") getPcGames().then(setPcGames)
  }
  useEffect(() => {
    if (nativePlatform() !== "desktop") return
    const load = loadPcGames
    load()
    window.addEventListener("focus", load)
    return () => window.removeEventListener("focus", load)
  }, [])
  const pcVersion = (id: string) => (PC_MATCH[id] ? pcRef.current.find((g) => PC_MATCH[id].test(g.title)) : undefined)
  const [storage, setStorage] = useState<{ used: number; quota: number; disk?: { total: number; free: number }; parts: { label: string; bytes: number; color: string }[] } | null>(null)

  const ui = useRef({
    screen: "boot" as Screen,
    overlay: null as Overlay,
    back: "home" as Screen, // para onde voltar ao fechar a loja/biblioteca/definições
    // utilizadores
    userF: 0,
    nu: { editId: null as string | null, avatar: 0, name: "", zone: 0 as 0 | 1, key: 11, caps: false, makeAccount: false },
    menu: { title: "", sub: "", opts: [] as { id: string; label: string }[], f: 0 },
    playF: 0,
    // início
    tab: 0,
    zone: "row" as "top" | "row" | "hero" | "apps",
    topF: 0,
    rowF: [1, 0],
    heroF: 0,
    // loja
    st: { cat: 0, zone: "grid" as "cats" | "grid" | "detail", f: 0, detail: null as string | null },
    libF: 0,
    gameId: "futebol",
    // app aberta dentro da box (YouTube, Spotify, Twitch)
    ap: { id: "", f: 0, playing: -1, full: false },
    // YouTube
    yt: { tab: 1, zone: "grid" as "tabs" | "grid" | "player", f: 0, items: [] as Video[], next: "", loading: false, error: "", query: "", title: "", playing: null as Video | null, full: false, time: 0, paused: false },
    // teclado no ecrã (pesquisas)
    kb: { text: "", key: 11, caps: false, purpose: "yt" as KbPurpose, title: "" },
    su: { mode: "up" as "up" | "in", forId: null as string | null, avatar: 0, name: "", email: "", pw: "", pw2: "", handle: "", terms: false, remember: true, f: 0, busy: false, err: "" },
    // amigos
    fr: { tab: 0, zone: "list" as "tabs" | "list", f: 0 },
    ep: { f: 0 },
    cap: { f: 0, big: "" as string, bigImg: "" as string },
    tro: { f: 0 },
    chat: { with: "", f: 0 },
    nf: { f: 0 },
    pf: { f: 0 },
    vc: { f: 0 },
    fmenu: { id: "", f: 0 },
    invite: null as social.Invite | null,
    inviteF: 0,
    // definições
    se: { sec: 0, zone: "secs" as "secs" | "rows", row: 0, kick: 0 },
    // sobreposições
    quickF: 0,
    itemMenu: { id: "", f: 0 },
    confirmF: 1,
    pauseF: 0,
    saver: false,
    lastInput: Date.now(),
    busy: false,
  })
  const remotes = useRef(new Map<string, Remote>())
  const pads = useRef(new Map<string, Pad>())
  const prev = useRef(new Map<string, Pad>())
  const latch = useRef(new Map<string, Set<Btn>>())
  const holds = useRef(new Map<string, { x: number; y: number; next: number }>())
  const imgParts = useRef(new Map<string, string[]>())
  const playersRef = useRef<Player[]>([])
  playersRef.current = players
  const game = useRef<BoxGame | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  // ---- modo online
  // anfitrião: boxes de amigos ligadas a esta box
  const boxes = useRef(new Map<string, string>())
  const gidRef = useRef(0)
  const lastSync = useRef(0)
  // convidado: ligação à box do amigo
  const online = useRef({
    link: null as PhoneLink | null,
    code: "",
    state: "idle" as "idle" | "connecting" | "open" | "error",
    err: "",
    sync: null as SyncMsg | null,
    game: null as BoxGame | null,
    gid: -1,
    snd: 0,
    sig: "",
    pressed: new Map<string, Set<Btn>>(),
    lastSend: 0,
    timer: 0 as ReturnType<typeof setTimeout> | 0,
  })

  const joinUrl = `${location.origin}/c/${host.code}${isLocal() ? "?local=1" : ""}`
  const me = (): Profile | null => profiles.get().find((p) => p.id === current.get()) ?? null

  const go = (s: Screen) => {
    const u = ui.current
    if (u.screen === "guest" && s !== "guest") leaveOnline()
    if (u.screen === "lobby" && s !== "lobby" && s !== "game" && mm.current.state !== "idle") stopMatchmaking()
    u.screen = s
    ;(window as unknown as { __pbScreen?: string }).__pbScreen = s
    u.overlay = null
    u.saver = false
    bump()
  }
  const open = (o: Overlay) => {
    ui.current.overlay = o
    bump()
  }
  const toast = (text: string, color = "#ffffff", icon?: ReactNode) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t.slice(-3), { id, text, color, icon }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3400)
  }

  // ---------------------------------------------------------------- arranque
  useEffect(() => {
    document.title = "Pilotbox"
    sfx.boot()
    const bootT = setTimeout(() => {
      const list = profiles.get()
      const last = lastUser()
      ui.current.userF = Math.max(0, list.findIndex((p) => p.id === last))
      go("users")
    }, 2300)
    QRCode.toDataURL(joinUrl, { margin: 1, width: 420, color: { dark: "#0a0b10", light: "#ffffff" } }).then(setQr)
    host.onJoin = (r) => {
      remotes.current.set(r.id, r)
      // a box de um amigo (modo online) não é um jogador: traz os jogadores dela
      if (r.name.startsWith("box:")) {
        if (r.via === "relay") {
          r.send({ t: "full" })
          return
        }
        const nm = r.name.slice(4) || "um amigo"
        boxes.current.set(r.id, nm)
        sfx.join()
        toast(`A box de ${nm} juntou-se online`, "#4dabff", <Globe className="size-[2.2vh]" />)
        // partida rápida: quando o adversário chega, o jogo começa sozinho
        if (mm.current.state === "waiting") {
          stopMatchmaking()
          toast("Adversário encontrado! O jogo começa já…", "#19e3b1")
          setTimeout(() => ui.current.screen === "lobby" && startGame(), 2500)
        }
        bump()
        return
      }
      addPlayer(r.id, r.name, "phone", "Telemóvel")
    }
    host.onLeave = (id) => {
      if (boxes.current.has(id)) {
        const nm = boxes.current.get(id)
        boxes.current.delete(id)
        remotes.current.delete(id)
        for (const k of [...pads.current.keys()]) if (k.startsWith(`${id}/`)) pads.current.delete(k)
        setPlayers((l) => l.filter((x) => !x.id.startsWith(`${id}/`)))
        toast(`A box de ${nm} saiu`, "#4dabff", <Globe className="size-[2.2vh]" />)
        bump()
        return
      }
      remotes.current.delete(id)
      pads.current.delete(id)
      const p = playersRef.current.find((x) => x.id === id)
      if (p) toast(`${p.name} desligou-se`, p.color, <Smartphone className="size-[2.2vh]" />)
      setPlayers((l) => l.filter((x) => x.id !== id))
    }
    host.onMsg = (id, m) => {
      if (m.t === "pad") {
        const old = pads.current.get(id)
        if (old) {
          const l = latch.current.get(id) ?? new Set<Btn>()
          for (const k of BUTTONS) if (m.p[k] && !old[k]) l.add(k)
          latch.current.set(id, l)
        }
        pads.current.set(id, m.p)
      } else if (m.t === "hello") setPlayers((l) => l.map((p) => (p.id === id ? { ...p, name: m.name.slice(0, 14) } : p)))
      else if (m.t === "ping") remotes.current.get(id)?.send({ t: "pong", at: m.at })
      else if (m.t === "lat") setPlayers((l) => l.map((p) => (p.id === id ? { ...p, ms: m.ms } : p)))
      else if (m.t === "img") gotImagePart(id, m)
      else if (m.t === "rpads" && boxes.current.has(id)) gotRemotePads(id, m.list)
      else if (m.t === "text" && ui.current.overlay === "keyboard") {
        ui.current.kb.text = m.v.slice(0, 60)
        if (m.done) kbDone()
        else bump()
      }
    }
    host
      .start()
      .then(() => setNet("ready"))
      .catch(() => setNet("error"))

    // Android: o botão "voltar" do comando da TV funciona como ○
    let backSub: { remove: () => void } | null = null
    if (isNativeApp())
      import("@capacitor/app").then(({ App }) =>
        App.addListener("backButton", () => {
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "Backspace", key: "Backspace" }))
          setTimeout(() => window.dispatchEvent(new KeyboardEvent("keyup", { code: "Backspace", key: "Backspace" })), 60)
        }).then((h) => (backSub = h)),
      )
    const onDisc = (e: GamepadEvent) => {
      const id = `gp${e.gamepad.index}`
      const p = playersRef.current.find((x) => x.id === id)
      if (!p) return
      pads.current.delete(id)
      setPlayers((l) => l.filter((x) => x.id !== id))
      toast(`${p.label} desligado`, p.color, <Gamepad2 className="size-[2.2vh]" />)
    }
    window.addEventListener("gamepaddisconnected", onDisc)
    return () => {
      clearTimeout(bootT)
      host.stop()
      window.removeEventListener("gamepaddisconnected", onDisc)
      backSub?.remove()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function gotImagePart(from: string, m: { id: string; i: number; n: number; data: string }) {
    const parts = imgParts.current.get(m.id) ?? new Array<string>(m.n).fill("")
    parts[m.i] = m.data
    imgParts.current.set(m.id, parts)
    if (parts.some((x) => !x)) return
    imgParts.current.delete(m.id)
    const who = me()
    const r = remotes.current.get(from)
    if (!who) {
      r?.send({ t: "imgfail", why: "Entra primeiro num utilizador na TV." })
      return
    }
    if (setCustom(who.id, parts.join(""))) {
      if (who.uid) account.saveWallpaper(who.id, parts.join(""))
      r?.send({ t: "imgok" })
      sfx.join()
      toast("Imagem de fundo atualizada", "#19e3b1")
    } else r?.send({ t: "imgfail", why: "Não há espaço na TV para esta imagem." })
  }

  function addPlayer(id: string, name: string, kind: Kind, label: string) {
    setPlayers((l) => {
      if (l.some((p) => p.id === id)) return l
      if (l.length >= 8) {
        remotes.current.get(id)?.send({ t: "full" })
        return l
      }
      const used = new Set(l.map((p) => p.slot))
      let slot = 0
      while (used.has(slot)) slot++
      const t0 = l.filter((p) => p.team === 0).length
      const t1 = l.filter((p) => p.team === 1).length
      // o primeiro comando ligado à TV fica com o nome do utilizador
      const who = me()
      const local = (k: Kind) => k === "pad" || k === "keys"
      const nm = local(kind) && who && !l.some((p) => local(p.kind)) ? who.name : name
      const p: Player = { id, name: nm.slice(0, 14) || `Jogador ${slot + 1}`, slot, color: COLORS[slot], team: t0 <= t1 ? 0 : 1, kind, label }
      sfx.join()
      const icon = kind === "phone" ? <Smartphone className="size-[2.2vh]" /> : kind === "pad" ? <Gamepad2 className="size-[2.2vh]" /> : kind === "online" ? <Globe className="size-[2.2vh]" /> : <Keyboard className="size-[2.2vh]" />
      setTimeout(() => toast(kind === "online" ? `${p.name} (online) · Jogador ${slot + 1}` : `${kind === "phone" ? p.name : label} ligado · Jogador ${slot + 1}`, p.color, icon), 0)
      return [...l, p]
    })
  }

  // ================================================================ modo online (anfitrião)
  function gotRemotePads(boxId: string, list: { lid: string; name: string; p: Pad }[]) {
    const boxName = boxes.current.get(boxId) ?? "amigo"
    const seen = new Set<string>()
    for (const e of list.slice(0, 8)) {
      const vid = `${boxId}/${e.lid}`
      seen.add(vid)
      const p = fixPad(e.p)
      const old = pads.current.get(vid)
      if (old) {
        const l = latch.current.get(vid) ?? new Set<Btn>()
        for (const k of BUTTONS) if (p[k] && !old[k]) l.add(k)
        latch.current.set(vid, l)
      }
      pads.current.set(vid, p)
      if (!playersRef.current.some((x) => x.id === vid)) addPlayer(vid, e.name, "online", `Online · ${boxName}`)
    }
    const gone = playersRef.current.filter((x) => x.id.startsWith(`${boxId}/`) && !seen.has(x.id))
    if (gone.length) setPlayers((l) => l.filter((x) => !gone.some((g) => g.id === x.id)))
  }
  function broadcastSync(now: number) {
    if (!boxes.current.size || now - lastSync.current < 33) return
    lastSync.current = now
    const sc = ui.current.screen
    const mode: SyncMsg["mode"] = sc === "lobby" ? "lobby" : sc === "game" ? "game" : sc === "end" ? "end" : "menu"
    const msg: SyncMsg = {
      t: "sync",
      mode,
      host: me()?.name ?? "Amigo",
      minutes: settings.get().minutes,
      gid: gidRef.current,
      game: ui.current.gameId,
      snd: game.current?.soundSeq ?? 0,
      sound: game.current?.lastSound,
      players: playersRef.current.map((p): OnlinePlayer => ({ id: p.id, name: p.name, team: p.team, color: p.color, slot: p.slot, label: p.label })),
      s: (mode === "game" || mode === "end") && game.current ? game.current.snapshot() : undefined,
    }
    for (const id of boxes.current.keys()) remotes.current.get(id)?.send(msg)
  }

  // ================================================================ modo online (convidado)
  function joinOnline(raw: string) {
    const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, "")
    if (code.length !== 5) {
      toast("O código tem 5 letras/números", "#ffb84d")
      return sfx.no()
    }
    if (code === host.code) {
      toast("Esse é o código desta box. Escreve o da box do teu amigo.", "#ffb84d")
      return sfx.no()
    }
    leaveOnline()
    const on = online.current
    const link = new PhoneLink(code, `box:${me()?.name ?? "Amigo"}`)
    Object.assign(on, { link, code, state: "connecting", err: "", sync: null, game: null, gid: -1, snd: 0, sig: "" })
    link.onState = (st) => {
      if (on.link !== link) return
      if (st === "open" && link.via === "relay") return onlineFail("As duas casas não conseguem ligar-se diretamente (a rede de uma delas bloqueia). Tenta noutra rede Wi-Fi.")
      if (st === "error") return onlineFail("Não encontrei essa box. Confirma o código que aparece na TV do teu amigo.")
      if (st === "closed" && on.state !== "error") return onlineFail("A ligação à box do teu amigo terminou.")
      on.state = st === "open" ? "open" : on.state
      bump()
    }
    link.onMsg = (m) => {
      if (on.link !== link) return
      if (m.t === "sync") onSync(m)
      if (m.t === "full") onlineFail("A box do teu amigo já está cheia (8 jogadores).")
    }
    link.connect().catch(() => onlineFail("Não consegui ligar. Verifica a internet."))
    on.timer = setTimeout(() => {
      if (on.link === link && !on.sync) onlineFail("A box do teu amigo não respondeu. Confirma o código e que ela está ligada.")
    }, 15000)
    sfx.select()
    go("guest")
  }
  function onlineFail(err: string) {
    const on = online.current
    on.link?.close()
    on.link = null
    on.state = "error"
    on.err = err
    sfx.no()
    bump()
  }
  function leaveOnline() {
    const on = online.current
    if (on.timer) clearTimeout(on.timer)
    on.link?.close()
    Object.assign(on, { link: null, state: "idle", err: "", sync: null, game: null, gid: -1, sig: "" })
  }
  let creating = false
  async function onSync(m: SyncMsg) {
    const on = online.current
    if (!on.sync && m.mode === "game") trophy({ unlock: "online" })
    on.sync = m
    on.state = "open"
    if ((m.mode === "game" || m.mode === "end") && m.s !== undefined && GAMES[m.game]) {
      if (!on.game || on.gid !== m.gid) {
        if (creating) return
        creating = true
        const mod = await GAMES[m.game].load().finally(() => (creating = false))
        on.game = mod.create(
          m.players.map((p) => ({ id: p.id, name: p.name, team: p.team, color: p.color })),
          m.minutes,
        )
        on.gid = m.gid
        on.snd = m.snd
      }
      on.game.apply(m.s)
      // os sons do jogo do anfitrião também tocam aqui
      if (m.snd > on.snd && m.sound) playSound(m.sound)
      on.snd = m.snd
    }
    const sig = `${m.mode}|${m.host}|${m.players.map((p) => p.id + p.team + p.name).join(",")}`
    if (sig !== on.sig) {
      on.sig = sig
      bump()
    }
  }
  /** envia os comandos desta box para a do amigo (inclui toques rápidos entre envios) */
  function sendRemotePads(now: number) {
    const on = online.current
    if (!on.link || on.state !== "open") return
    for (const p of playersRef.current) {
      const cur = pads.current.get(p.id)
      if (!cur) continue
      const set = on.pressed.get(p.id) ?? new Set<Btn>()
      for (const k of BUTTONS) if (cur[k]) set.add(k)
      on.pressed.set(p.id, set)
    }
    if (now - on.lastSend < 33) return
    on.lastSend = now
    const list = playersRef.current.map((p) => {
      const cur = dz(pads.current.get(p.id) ?? EMPTY_PAD)
      const set = on.pressed.get(p.id)
      const out: Pad = { ...cur }
      if (set) for (const k of set) out[k] = true
      return { lid: p.id.replace(/\//g, "_"), name: p.name, p: out }
    })
    on.pressed.clear()
    on.link.send({ t: "rpads", list })
  }
  function navGuest(ps: Press[]) {
    const on = online.current
    const mode = on.sync?.mode
    for (const p of ps) {
      if (p.b && (on.state !== "open" || mode !== "game")) {
        sfx.back()
        leaveOnline()
        go("lobby")
      }
    }
  }

  // ================================================================ amigos
  function openFriends() {
    ui.current.fr = { tab: 0, zone: "list", f: 0 }
    sfx.select()
    go("friends")
  }
  async function createHandle(q: string) {
    const who = me()
    if (!who) return
    toast("A criar o teu ID online…", "#4dabff", <Users className="size-[2.2vh]" />)
    const r = await social.createAccount(q, who.avatar)
    if (r.error || !r.id) {
      sfx.no()
      return toast(r.error ?? "Erro", "#ff5d5d")
    }
    updateProfile(who.id, { acc: r.id })
    account.saveCloud(who.id, { acc: r.id, name: who.name, avatar: who.avatar })
    await social.signInAccount(who.id, r.id)
    sfx.join()
    toast(`O teu ID online é ${q.trim()}`, "#19e3b1", <Check className="size-[2.2vh]" />)
  }
  async function sendFriendRequest(q: string) {
    const err = await social.addFriend(q)
    if (err) {
      sfx.no()
      return toast(err, "#ffb84d")
    }
    sfx.select()
    toast(`Pedido de amizade enviado a ${q.trim()}`, "#19e3b1", <UserPlus className="size-[2.2vh]" />)
    ui.current.fr.tab = 1
    bump()
  }
  type FrRow = { kind: "friend" | "in" | "out"; f: social.Friend } | { kind: "inv"; i: social.Invite } | { kind: "add" }
  function frRows(tab = ui.current.fr.tab): FrRow[] {
    const list = social.friends.get()
    if (tab === 0)
      return list
        .filter((x) => x.s === "ok")
        .sort((a, b) => Number(social.isOnline(b.presence)) - Number(social.isOnline(a.presence)) || a.name.localeCompare(b.name))
        .map((f) => ({ kind: "friend", f }))
    if (tab === 1)
      return [
        ...social.invites.get().map((i): FrRow => ({ kind: "inv", i })),
        ...list.filter((x) => x.s === "in").map((f): FrRow => ({ kind: "in", f })),
        ...list.filter((x) => x.s === "out").map((f): FrRow => ({ kind: "out", f })),
      ]
    return [{ kind: "add" }]
  }
  function navFriends(ps: Press[]) {
    const u = ui.current
    const fr = u.fr
    for (const p of ps) {
      if (!social.myAccount.get()) {
        if (p.a) openKeyboard("handle")
        if (p.b) {
          sfx.back()
          go("home")
        }
        continue
      }
      if (p.l1 || p.r1 || (fr.zone === "tabs" && (p.left || p.right))) {
        fr.tab = clamp(fr.tab + (p.r1 || p.right ? 1 : -1), 0, FR_TABS.length - 1)
        fr.f = 0
        sfx.tick()
        bump()
        continue
      }
      if (fr.zone === "tabs") {
        if (p.down || p.a) {
          fr.zone = "list"
          sfx.tick()
          bump()
        }
        if (p.b) {
          sfx.back()
          go("home")
        }
        continue
      }
      const rows = frRows()
      if (p.up || p.down) {
        if (p.up && fr.f === 0) fr.zone = "tabs"
        else fr.f = clamp(fr.f + (p.down ? 1 : -1), 0, Math.max(0, rows.length - 1))
        sfx.tick()
        bump()
      }
      if (p.b) {
        sfx.back()
        go("home")
      }
      const r = rows[fr.f]
      if (!r) {
        if (p.a && fr.tab !== 2) {
          fr.tab = 2
          bump()
        }
        continue
      }
      if (p.a) {
        if (r.kind === "add") openKeyboard("add")
        if (r.kind === "friend") {
          u.fmenu = { id: r.f.id, f: 0 }
          sfx.select()
          open("fmenu")
        }
        if (r.kind === "in") social.acceptFriend(r.f.id).then((e) => (e ? toast(e, "#ff5d5d") : (sfx.join(), toast(`Tu e ${r.f.name} agora são amigos!`, "#19e3b1"))))
        if (r.kind === "inv") acceptInvite(r.i)
      }
      if (p.c && (r.kind === "in" || r.kind === "out")) {
        social.removeFriend(r.f.id)
        sfx.back()
        toast(r.kind === "in" ? "Pedido recusado" : "Pedido cancelado")
      }
      if (p.c && r.kind === "inv") social.clearInvite(r.i.from)
    }
  }
  function friendOpts(fid: string) {
    const f = social.friends.get().find((x) => x.id === fid)
    const canJoin = !!f && social.isOnline(f.presence) && !!f.presence?.box && f.presence.box !== host.code && !!f.presence.joinable
    return [
      ...(canJoin ? [{ id: "join", label: `Juntar-me ao jogo de ${f!.name}` }] : []),
      { id: "chat", label: "Mensagens" },
      { id: "voice", label: "Conversa de voz" },
      { id: "invite", label: "Convidar para a minha box" },
      { id: "remove", label: "Remover amigo" },
      { id: "cancel", label: "Cancelar" },
    ]
  }
  function navFriendMenu(ps: Press[]) {
    const u = ui.current
    const opts = friendOpts(u.fmenu.id)
    for (const p of ps) {
      if (p.up || p.down) {
        u.fmenu.f = (u.fmenu.f + (p.down ? 1 : opts.length - 1)) % opts.length
        sfx.tick()
        bump()
      }
      if (p.b) {
        u.overlay = null
        sfx.back()
        bump()
      }
      if (p.a) friendChoose(opts[u.fmenu.f]?.id)
    }
  }
  async function friendChoose(id?: string) {
    const u = ui.current
    const f = social.friends.get().find((x) => x.id === u.fmenu.id)
    u.overlay = null
    bump()
    if (!f || !id || id === "cancel") return
    if (id === "chat") return openChat(f.id)
    if (id === "voice") return voiceInvite(f.id, f.name)
    if (id === "join" && f.presence?.box) {
      sfx.select()
      return joinOnline(f.presence.box)
    }
    if (id === "invite") {
      const gi = GAMES[u.gameId] ?? GAMES.futebol
      const ok = await social.inviteFriend(f.id, host.code, gi.id, gi.title)
      if (!ok) return toast("Não consegui enviar o convite", "#ff5d5d")
      sfx.select()
      toast(`Convite enviado a ${f.name} para jogar ${gi.title}`, "#19e3b1", <Bell className="size-[2.2vh]" />)
      // o amigo vai entrar no lobby do jogo
      if (u.screen !== "lobby" && u.screen !== "game") go("lobby")
    }
    if (id === "remove") {
      await social.removeFriend(f.id)
      toast(`${f.name} foi removido dos amigos`)
    }
  }
  function acceptInvite(i: social.Invite) {
    social.clearInvite(i.from)
    ui.current.overlay = null
    sfx.select()
    if (i.game === "voice") return void voiceJoin(i.code)
    joinOnline(i.code)
  }
  function navInvite(ps: Press[]) {
    const u = ui.current
    const i = u.invite
    for (const p of ps) {
      if (p.left || p.right) {
        u.inviteF = 1 - u.inviteF
        sfx.tick()
        bump()
      }
      if ((p.a && u.inviteF === 0) || p.start) {
        if (i) acceptInvite(i)
      } else if (p.b || (p.a && u.inviteF === 1)) {
        u.overlay = null
        sfx.back()
        bump()
      }
    }
  }

  // ================================================================ conta Pilotbox
  const menuCb = useRef<((id: string) => void) | null>(null)
  function openMenu(title: string, sub: string, opts: { id: string; label: string }[], cb: (id: string) => void, withCancel = true) {
    const u = ui.current
    u.menu = { title, sub, opts: withCancel ? [...opts, { id: "cancel", label: "Cancelar" }] : opts, f: 0 }
    menuCb.current = cb
    u.overlay = "menu"
    sfx.select()
    bump()
  }
  const PLAY_OPTS = ["Voltar ao jogo", "Ir ao início (o jogo continua aberto)", "Amigos"]
  function playChoose(i: number) {
    const u = ui.current
    u.overlay = null
    bump()
    if (i === 0) window.pilotboxNative?.backToGame?.()
    if (i === 1) go("home")
    if (i === 2) openFriends()
  }
  function navPlaying(ps: Press[]) {
    const u = ui.current
    for (const p of ps) {
      if (p.up || p.down) {
        u.playF = (u.playF + (p.down ? 1 : PLAY_OPTS.length - 1)) % PLAY_OPTS.length
        sfx.tick()
        bump()
      }
      if (p.a) playChoose(u.playF)
      if (p.b || p.home) playChoose(0)
    }
  }
  function navMenu(ps: Press[]) {
    const u = ui.current
    const m = u.menu
    for (const p of ps) {
      if (p.up || p.down) {
        m.f = (m.f + (p.down ? 1 : m.opts.length - 1)) % m.opts.length
        sfx.tick()
        bump()
      }
      if (p.b) {
        u.overlay = null
        sfx.back()
        bump()
      }
      if (p.a) menuPick(m.opts[m.f]?.id)
    }
  }
  function menuPick(id?: string) {
    const u = ui.current
    u.overlay = null
    bump()
    const cb = menuCb.current
    menuCb.current = null
    if (id && id !== "cancel") cb?.(id)
  }
  // ---- formulário de conta (criar / entrar), como numa consola a sério
  const SU_FIELDS = { up: ["avatar", "name", "email", "pw", "pw2", "handle", "terms", "remember", "submit"], in: ["email", "pw", "remember", "submit", "forgot"] } as const
  function openAccountForm(mode: "up" | "in", forId: string | null) {
    const u = ui.current
    const p = forId ? profiles.get().find((x) => x.id === forId) : null
    u.su = { mode, forId, avatar: p?.avatar ?? profiles.get().length % AVATARS.length, name: p?.name ?? "", email: p?.email ?? "", pw: "", pw2: "", handle: "", terms: false, remember: true, f: mode === "in" && p?.email ? 1 : 0, busy: false, err: "" }
    sfx.select()
    go("signup")
  }
  function accountSignIn(profileId: string | null) {
    openAccountForm("in", profileId)
  }
  function accountSignUp(profileId: string | null, name?: string, avatar?: number) {
    openAccountForm("up", profileId)
    if (name) ui.current.su.name = name
    if (avatar !== undefined) ui.current.su.avatar = avatar
  }
  function suEdit(field: string) {
    const su = ui.current.su
    const set = (k: "name" | "email" | "pw" | "pw2" | "handle") => (v: string) => {
      su[k] = v
      su.err = ""
      bump()
    }
    if (field === "name") ask("field", set("name"), { title: "O teu nome", text: su.name })
    if (field === "email") ask("email", set("email"), { text: su.email })
    if (field === "pw") ask("password", set("pw"), { title: "Palavra-passe (8+ caracteres, letras e números)" })
    if (field === "pw2") ask("password", set("pw2"), { title: "Confirma a palavra-passe" })
    if (field === "handle") ask("field", (v) => set("handle")(v.toLowerCase().replace(/[^a-z0-9_]/g, "")), { title: "ID online (como os amigos te encontram)", text: su.handle })
  }
  function navSignup(ps: Press[]) {
    const u = ui.current
    const su = u.su
    const fields = SU_FIELDS[su.mode]
    for (const p of ps) {
      if (su.busy) continue
      const field = fields[su.f]
      if (p.up || p.down) {
        su.f = clamp(su.f + (p.down ? 1 : -1), 0, fields.length - 1)
        sfx.tick()
        bump()
      }
      if (field === "avatar" && (p.left || p.right)) {
        su.avatar = (su.avatar + (p.right ? 1 : AVATARS.length - 1)) % AVATARS.length
        sfx.tick()
        bump()
      }
      if (p.b) {
        sfx.back()
        go(su.forId ? "settings" : "users")
      }
      if (p.start) suSubmit()
      if (!p.a) continue
      if (field === "terms") su.terms = !su.terms
      else if (field === "remember") su.remember = !su.remember
      else if (field === "submit") suSubmit()
      else if (field === "forgot") accountReset(su.email)
      else if (field !== "avatar") suEdit(field)
      sfx.tick()
      bump()
    }
  }
  async function suSubmit() {
    const u = ui.current
    const su = u.su
    const fail = (m: string) => {
      su.err = m
      sfx.no()
      bump()
    }
    if (!account.emailOk(su.email)) return fail("Escreve um e-mail válido")
    if (!su.pw) return fail("Escreve a palavra-passe")
    if (su.mode === "up") {
      if (!su.name.trim()) return fail("Escreve o teu nome")
      const pp = account.passwordProblem(su.pw)
      if (pp) return fail(pp)
      if (su.pw !== su.pw2) return fail("As palavras-passe não são iguais")
      if (su.handle && !social.handleOk(su.handle)) return fail("O ID online tem de ter 3 a 16 letras, números ou _")
      if (!su.terms) return fail("Tens de aceitar os Termos e a Privacidade")
    }
    su.busy = true
    su.err = ""
    bump()
    const id = su.forId ?? newProfileId()
    if (su.mode === "in") {
      const r = await account.signIn(id, su.email, su.pw, su.remember)
      su.busy = false
      if (r.error || !r.uid) return fail(r.error ?? "Erro")
      const d = r.data
      const same = profiles.get().find((p) => p.uid === r.uid && p.id !== id)
      if (same && !su.forId) {
        toast(`${same.name} já está nesta box`, "#ffb84d")
        return pickUser(profiles.get().findIndex((p) => p.id === same.id))
      }
      const patch = { uid: r.uid, email: su.email.trim(), ...(d?.acc ? { acc: d.acc } : {}), ...(d?.wallpaper && d.wallpaper !== "custom" ? { wallpaper: d.wallpaper } : {}) }
      if (su.forId) {
        updateProfile(su.forId, { ...patch, ...(d ? { name: d.name, avatar: d.avatar } : {}) })
        social.signInAccount(su.forId, d?.acc ?? null)
        go(profiles.get().find((p) => p.id === current.get()) ? "home" : "users")
      } else {
        createProfile(d?.name ?? su.email.split("@")[0].slice(0, 16), d?.avatar ?? 0, { id, ...patch })
        pickUser(profiles.get().findIndex((p) => p.id === id))
      }
      applyCloud(su.forId ?? id, d)
      sfx.join()
      toast(`Bem-vindo de volta, ${d?.name ?? su.email}!`, "#19e3b1", <Check className="size-[2.2vh]" />)
      if (!r.verified) toast("Ainda não confirmaste o teu e-mail · vê a tua caixa de correio", "#ffb84d")
      return
    }
    const existing = su.forId ? profiles.get().find((p) => p.id === su.forId) : null
    const r = await account.signUp(id, su.email, su.pw, { name: su.name.trim(), avatar: su.avatar, ...(existing?.acc ? { acc: existing.acc } : {}), ...(existing?.wallpaper ? { wallpaper: existing.wallpaper } : {}) }, su.remember)
    if (r.error || !r.uid) {
      su.busy = false
      return fail(r.error ?? "Erro")
    }
    if (su.forId) updateProfile(su.forId, { uid: r.uid, email: su.email.trim(), name: su.name.trim(), avatar: su.avatar })
    else createProfile(su.name.trim(), su.avatar, { id, uid: r.uid, email: su.email.trim() })
    // ID online escolhido no registo
    if (su.handle && !existing?.acc) {
      const h = await social.createAccount(su.handle, su.avatar, id)
      if (h.id) {
        updateProfile(id, { acc: h.id })
        account.saveCloud(id, { acc: h.id })
      } else toast(h.error ?? "Não consegui criar o ID online · podes criá-lo nos Amigos", "#ffb84d")
    }
    su.busy = false
    su.f = 0
    sfx.join()
    go("verify")
  }
  async function verifyCheck() {
    const id = ui.current.su.forId ?? profiles.get().find((p) => p.email === ui.current.su.email.trim())?.id
    if (!id) return
    const ok = await account.isVerified(id)
    if (!ok) {
      sfx.no()
      return toast("Ainda não está confirmado · abre o e-mail e carrega no link", "#ffb84d")
    }
    sfx.join()
    toast("E-mail confirmado! A tua conta está pronta.", "#19e3b1", <Check className="size-[2.2vh]" />)
    pickUser(profiles.get().findIndex((p) => p.id === id))
  }
  function navVerify(ps: Press[]) {
    const u = ui.current
    for (const p of ps) {
      if (p.left || p.right || p.up || p.down) {
        u.su.f = (u.su.f + (p.right || p.down ? 1 : 2)) % 3
        sfx.tick()
        bump()
      }
      if (p.a) {
        const id = u.su.forId ?? profiles.get().find((x) => x.email === u.su.email.trim())?.id
        if (u.su.f === 0) verifyCheck()
        if (u.su.f === 1 && id) account.resendVerification(id).then((e) => toast(e ?? `Enviei outra vez para ${u.su.email}`, e ? "#ff5d5d" : "#19e3b1"))
        if (u.su.f === 2 && id) pickUser(profiles.get().findIndex((x) => x.id === id))
      }
    }
  }
  function accountReset(email0 = "") {
    ask(
      "email",
      async (email) => {
        const err = await account.resetPassword(email)
        toast(err ?? `Enviei um e-mail para ${email} para mudares a palavra-passe`, err ? "#ff5d5d" : "#19e3b1")
      },
      { text: email0 },
    )
  }
  // ---- nuvem da conta: definições, biblioteca e imagem de fundo seguem-te para qualquer box
  async function applyCloud(pid: string, d: account.CloudUser | null | undefined) {
    if (!d) return
    if (d.trophies) mergeTrophies(pid, d.trophies as never)
    if (d.settings) for (const [k, v] of Object.entries(d.settings)) if (k in settings.get()) setSetting(k as keyof ConsoleSettings, v as never)
    if (d.library) for (const id of [...d.library].reverse()) if (byId(id)) addToLibrary(id)
    if (d.wallpaper === "custom") {
      const img = await account.loadWallpaper(pid)
      if (img) setCustom(pid, img)
    } else if (d.wallpaper) updateProfile(pid, { wallpaper: d.wallpaper })
  }
  const cloudT = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    const p = profiles.get().find((x) => x.id === current.get())
    if (!p?.uid) return
    if (cloudT.current) clearTimeout(cloudT.current)
    cloudT.current = setTimeout(() => account.saveCloud(p.id, { settings: cfg as unknown as Record<string, unknown>, library: lib, wallpaper: p.wallpaper, name: p.name, avatar: p.avatar }), 1500)
  }, [cfg, lib, meId, users]) // eslint-disable-line react-hooks/exhaustive-deps

  function accountMenu() {
    const who0 = me()
    if (!who0) return
    if (who0.uid)
      return openMenu("Conta Pilotbox", `Entraste como ${who0.email}`, [{ id: "out", label: "Terminar sessão nesta box" }], async () => {
        await account.signOut(who0.id)
        updateProfile(who0.id, { uid: undefined, email: undefined })
        social.signInAccount(who0.id, who0.acc ?? null)
        toast("Sessão terminada. Este utilizador ficou só nesta box.")
      })
    openMenu("Conta Pilotbox", "Com uma conta ficas com o mesmo nome, avatar, ID online e amigos em qualquer box.", [
      { id: "up", label: "Criar conta para este utilizador" },
      { id: "in", label: "Entrar numa conta que já tenho" },
      { id: "reset", label: "Esqueci-me da palavra-passe" },
    ], (id) => {
      if (id === "up") accountSignUp(who0.id, who0.name, who0.avatar)

      if (id === "in") accountSignIn(who0.id)
      if (id === "reset") accountReset()
    })
  }

  function removePlayer(id: string) {
    remotes.current.get(id)?.send({ t: "kicked" })
    remotes.current.delete(id)
    pads.current.delete(id)
    setPlayers((l) => l.filter((p) => p.id !== id))
  }

  useEffect(() => {
    for (const p of players) remotes.current.get(p.id)?.send({ t: "welcome", slot: p.slot, color: p.color, team: p.team, name: p.name })
  }, [players])
  const sc = ui.current.screen
  useEffect(() => {
    const mode = sc === "game" ? "game" : sc === "end" ? "end" : "menu"
    for (const r of remotes.current.values()) {
      r.send({ t: "screen", mode, title: sc === "game" ? "Futebol" : undefined })
      r.send({ t: "cfg", vibrate: cfg.vibrate, deadzone: cfg.deadzone / 100 })
    }
  }, [sc, players.length, cfg.vibrate, cfg.deadzone])

  // quando se fecha uma app completa (app instalada), volta-se ao início
  useEffect(
    () =>
      onFullAppClosed(() => {
        ui.current.lastInput = Date.now()
        clearKeys()
        bump()
      }),
    [],
  )

  // ---- amigos: avisos e o que estou a fazer
  useEffect(() => {
    social.onFriendRequest((f) => {
      sfx.join()
      toast(`${f.name} quer ser teu amigo · abre os Amigos`, "#4dabff", <UserPlus className="size-[2.2vh]" />)
      notify({ icon: "👋", text: `${f.name} quer ser teu amigo`, go: "friends" })
    })
    social.onAccepted((f) => {
      sfx.join()
      toast(`${f.name} aceitou o teu pedido de amizade`, "#19e3b1", <Users className="size-[2.2vh]" />)
      notify({ icon: "🤝", text: `${f.name} aceitou o teu pedido de amizade`, go: "friends" })
    })
    social.onInvite((i) => {
      sfx.join()
      notify({ icon: "🎮", text: `${i.name} convidou-te para jogar ${i.gameTitle}`, go: "friends" })
      const u = ui.current
      if (u.screen === "game" || u.screen === "guest" || u.overlay) {
        toast(`${i.name} convidou-te para jogar ${i.gameTitle} · abre os Amigos`, "#4dabff", <Bell className="size-[2.2vh]" />)
        return
      }
      u.invite = i
      u.inviteF = 0
      u.overlay = "invite"
      bump()
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const scr = ui.current.screen
  const gid0 = ui.current.gameId
  useEffect(() => {
    const inGame = scr === "lobby" || scr === "game" || scr === "end"
    const gi = GAMES[gid0]
    social.setActivity({
      state: "online",
      game: inGame ? gid0 : scr === "guest" ? online.current.sync?.game ?? null : null,
      gameTitle: inGame ? gi?.title ?? null : scr === "guest" ? GAMES[online.current.sync?.game ?? ""]?.title ?? null : null,
      box: host.code,
      joinable: scr === "lobby" && players.length < 8,
    })
  }, [scr, gid0, players.length, myAcc?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // o leitor do YouTube diz em que segundo vai (para andar ±10 s com o comando)
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (!/youtube/.test(e.origin) || typeof e.data !== "string") return
      try {
        const d = JSON.parse(e.data)
        if (d.event === "infoDelivery" && typeof d.info?.currentTime === "number") ui.current.yt.time = d.info.currentTime
        if (d.event === "onReady" || d.event === "initialDelivery") frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening" }), "*")
      } catch {}
    }
    window.addEventListener("message", onMsg)
    return () => window.removeEventListener("message", onMsg)
  }, [])

  // teclado físico ao escrever o nome
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (ui.current.overlay === "keyboard") {
        const kb = ui.current.kb
        if (e.key === "Backspace") kb.text = kb.text.slice(0, -1)
        else if (e.key === "Enter") return kbDone()
        else if (e.key === "Escape") return kbCancel()
        else if (e.key.length === 1 && kb.text.length < 60) kb.text += e.key
        else return
        e.preventDefault()
        sfx.tick()
        syncTyping()
        bump()
        return
      }
      if (ui.current.screen !== "newuser") return
      const nu = ui.current.nu
      if (e.key === "Backspace") nu.name = nu.name.slice(0, -1)
      else if (e.key === "Enter") return finishUser()
      else if (e.key === "Escape") return cancelUser()
      else if (e.key.length === 1 && nu.name.length < 16) nu.name += e.key
      else return
      e.preventDefault()
      nu.zone = 1
      sfx.tick()
      bump()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- ciclo principal
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const typing = ui.current.screen === "newuser" || ui.current.overlay === "keyboard"
      if (typing) clearKeys() // as letras escritas não contam como botões
      const locals: LocalPad[] = [...readGamepads(), ...(typing ? [] : readKeyboard())]
      for (const { id, pad, label } of locals) {
        pads.current.set(id, pad)
        if (padActive(pad) && !playersRef.current.some((p) => p.id === id)) {
          // o botão que ligou o comando também conta como carregar
          latch.current.set(id, new Set(BUTTONS.filter((k) => pad[k])))
          const isPadId = id.startsWith("gp") || id.startsWith("na")
          addPlayer(id, isPadId ? label : id === "kb1" ? "Teclado 1" : "Teclado 2", isPadId ? "pad" : "keys", label)
        }
      }
      const u = ui.current
      const presses = edges(now)
      // uma app ou jogo na nuvem está aberto por cima da box: o comando é só dele
      if (fullAppOpen()) presses.length = 0
      const any = presses.some((p) => p.left || p.right || p.up || p.down || BUTTONS.some((k) => p[k]))
      if (any) u.lastInput = Date.now()

      if (u.saver) {
        if (any) {
          u.saver = false
          bump()
        }
      } else if (u.screen === "game") {
        if (u.overlay === "pause") navPause(presses)
        else if (u.overlay === "pair") navPair(presses)
        else if (presses.some((p) => p.start || p.home)) {
          u.overlay = "pause"
          u.pauseF = 0
          sfx.select()
          bump()
        } else runGame(dt)
        drawGame(now)
        broadcastSync(now)
      } else {
        // botão Pilotbox: centro de controlo, em qualquer menu
        const homeBtn = presses.find((p) => p.home)
        // botão SELECT/SHARE (como o "Create" da PS): tira uma captura de ecrã
        if (presses.some((p) => p.select) && window.pilotboxNative?.capture) takeCapture()
        // Modo Consola: com um jogo de PC aberto, o botão do meio traz a Pilotbox por cima do jogo
        if (homeBtn && playingRef.current && u.overlay !== "playing") {
          window.pilotboxNative?.showBox?.()
          u.overlay = "playing"
          u.playF = 0
          sfx.select()
          bump()
        } else if (u.overlay === "playing") navPlaying(presses)
        else if (homeBtn && u.screen !== "boot" && u.screen !== "newuser" && me()) {
          if (u.overlay === "quick") u.overlay = null
          else {
            u.overlay = "quick"
            u.quickF = 0
          }
          sfx.select()
          bump()
        } else if (u.overlay === "keyboard") navKeyboard(presses)
        else if (u.overlay === "quick") navQuick(presses)
        else if (u.overlay === "pair") navPair(presses)
        else if (u.overlay === "item") navItemMenu(presses)
        else if (u.overlay === "confirm") navConfirm(presses)
        else if (u.overlay === "fmenu") navFriendMenu(presses)
        else if (u.overlay === "menu") navMenu(presses)
        else if (u.overlay === "invite") navInvite(presses)
        else if (u.screen === "users") navUsers(presses)
        else if (u.screen === "newuser") navNewUser(presses)
        else if (u.screen === "home") navHome(presses)
        else if (u.screen === "store") navStore(presses)
        else if (u.screen === "library") navLibrary(presses)
        else if (u.screen === "settings") navSettings(presses)
        else if (u.screen === "app") navApp(presses)
        else if (u.screen === "youtube") navYouTube(presses)
        else if (u.screen === "guest") navGuest(presses)
        else if (u.screen === "friends") navFriends(presses)
        else if (u.screen === "epic") navEpic(presses)
        else if (u.screen === "signup") navSignup(presses)
        else if (u.screen === "verify") navVerify(presses)
        else if (u.screen === "captures") navCaptures(presses)
        else if (u.screen === "trophies") navTrophies(presses)
        else if (u.screen === "chat") navChat(presses)
        else if (u.screen === "notifs") navNotifs(presses)
        else if (u.screen === "profile") navProfile(presses)
        else if (u.screen === "voice") navVoice(presses)
        else if (u.overlay === "online") navOnlineMenu(presses)
        else if (u.screen === "lobby") navLobby(presses)
        else if (u.screen === "end") navEnd(presses)
        broadcastSync(now)
        if (u.screen === "guest") {
          sendRemotePads(now)
          const og = online.current
          if (og.sync && (og.sync.mode === "game" || og.sync.mode === "end") && og.game) drawGame(now, og.game)
        }
        if (settings.get().saver && u.screen !== "boot" && u.screen !== "guest" && Date.now() - u.lastInput > SAVER_AFTER && !u.saver) {
          u.saver = true
          bump()
        }
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    const clock = setInterval(bump, 30_000)
    return () => {
      cancelAnimationFrame(raf)
      clearInterval(clock)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const dz = (p: Pad): Pad => {
    const d = settings.get().deadzone / 100
    const f = (v: number) => (Math.abs(v) < d ? 0 : Math.sign(v) * ((Math.abs(v) - d) / (1 - d)))
    return { ...p, x: f(p.x), y: f(p.y), rx: f(p.rx), ry: f(p.ry) }
  }

  /** transforma o estado dos comandos em "carregou agora" (com repetição ao manter carregado) */
  function edges(now: number): Press[] {
    const out: Press[] = []
    const inPlay = ui.current.screen === "game" && !ui.current.overlay
    const typing = ui.current.screen === "newuser" || ui.current.overlay === "keyboard"
    for (const p of playersRef.current) {
      const cur = pads.current.get(p.id) ?? EMPTY_PAD
      const old = prev.current.get(p.id) ?? EMPTY_PAD
      prev.current.set(p.id, cur)
      if (typing && p.kind === "keys") continue
      const l = latch.current.get(p.id)
      const press = { id: p.id, left: false, right: false, up: false, down: false } as Press
      for (const k of BUTTONS) {
        // durante o jogo, ✕ e □ ficam guardados para o chuto
        const keep = inPlay && (k === "a" || k === "c")
        press[k] = (cur[k] && !old[k]) || (!keep && !!l?.has(k))
        if (!keep) l?.delete(k)
      }
      const dir = (v: number) => (v > 0.6 ? 1 : v < -0.6 ? -1 : 0)
      const cx = dir(cur.x)
      const cy = dir(cur.y)
      const h = holds.current.get(p.id) ?? { x: 0, y: 0, next: 0 }
      let fx = 0
      let fy = 0
      if (cx !== h.x || cy !== h.y) {
        if (cx !== h.x) fx = cx
        if (cy !== h.y) fy = cy
        h.x = cx
        h.y = cy
        h.next = now + 380
      } else if ((cx || cy) && now >= h.next) {
        fx = cx
        fy = cy
        h.next = now + 110
      }
      holds.current.set(p.id, h)
      press.left = fx < 0
      press.right = fx > 0
      press.up = fy < 0
      press.down = fy > 0
      out.push(press)
    }
    return out
  }

  // ================================================================ utilizadores
  function navUsers(ps: Press[]) {
    const u = ui.current
    const n = profiles.get().length + 1
    for (const p of ps) {
      if (p.left || p.right) {
        u.userF = clamp(u.userF + (p.right ? 1 : -1), 0, n - 1)
        sfx.tick()
        bump()
      }
      if (p.a) pickUser(u.userF)
      if (p.c) open("pair")
      if (p.b && me()) {
        sfx.back()
        go(u.back === "users" ? "home" : "home")
      }
    }
  }
  function pickUser(i: number) {
    const list = profiles.get()
    if (i >= list.length) return startNewUser(null)
    const p = list[i]
    // conta Pilotbox sem "manter sessão": pede a palavra-passe outra vez (como na PS)
    if (p.uid && !ui.current.su.busy) {
      account.accountEmail(p.id).then((email) => {
        if (email) account.loadCloud(p.id).then((d) => applyCloud(p.id, d))
        if (!email && ui.current.screen !== "signup") {
          toast("A sessão terminou · entra outra vez na tua conta", "#ffb84d")
          openAccountForm("in", p.id)
        }
      })
    }
    signIn(p.id)
    social.signInAccount(p.id, p.acc ?? null)
    sfx.select()
    // o primeiro comando da TV passa a ter o nome deste utilizador
    setPlayers((l) => {
      const first = l.find((x) => x.kind !== "phone")
      return first ? l.map((x) => (x.id === first.id ? { ...x, name: p.name } : x)) : l
    })
    toast(`Olá, ${p.name}!`, AVATARS[p.avatar % AVATARS.length].bg, <Avatar i={p.avatar} size={2.6} />)
    const u = ui.current
    u.zone = "row"
    u.tab = 0
    u.rowF = [lib.length > 0 ? 1 : 0, 0]
    go("home")
  }

  function startNewUser(editId: string | null, makeAccount = false) {
    const u = ui.current
    if (!editId && !makeAccount && !u.nu.makeAccount && u.screen !== "newuser") {
      // como na PS: entrar com a conta, criar uma, ou jogar sem conta
      return openMenu("Adicionar utilizador", "Com uma conta Pilotbox ficas com o mesmo nome, avatar, ID online e amigos em qualquer box.", [
        { id: "signin", label: "Entrar com a minha conta Pilotbox" },
        { id: "signup", label: "Criar conta Pilotbox" },
        { id: "local", label: "Utilizador sem conta (só nesta box)" },
        { id: "reset", label: "Esqueci-me da palavra-passe" },
      ], (id) => {
        if (id === "signin") return accountSignIn(null)
        if (id === "signup") return openAccountForm("up", null)
        if (id === "local") return startLocalUser()
        if (id === "reset") return accountReset()
      }, true)
    }
    const ed = editId ? profiles.get().find((p) => p.id === editId) : null
    u.nu = { editId, avatar: ed ? ed.avatar : profiles.get().length % AVATARS.length, name: ed ? ed.name : "", zone: ed ? 1 : 0, key: 11, caps: false, makeAccount }
    sfx.select()
    go("newuser")
  }
  function startLocalUser() {
    const u = ui.current
    u.nu = { editId: null, avatar: profiles.get().length % AVATARS.length, name: "", zone: 0, key: 11, caps: false, makeAccount: false }
    sfx.select()
    go("newuser")
  }
  function finishUser() {
    clearKeys()
    const u = ui.current
    const nu = u.nu
    const name = nu.name.trim() || `Jogador ${profiles.get().length + 1}`
    sfx.select()
    if (nu.editId) {
      updateProfile(nu.editId, { name, avatar: nu.avatar })
      account.saveCloud(nu.editId, { name, avatar: nu.avatar })
      toast("Utilizador atualizado", "#19e3b1")
      go("settings")
    } else if (nu.makeAccount) {
      accountSignUp(null, name, nu.avatar)
    } else {
      const p = createProfile(name, nu.avatar)
      pickUser(profiles.get().findIndex((x) => x.id === p.id))
    }
  }
  function cancelUser() {
    clearKeys()
    sfx.back()
    go(ui.current.nu.editId ? "settings" : "users")
  }
  function typeKey(k: number) {
    const nu = ui.current.nu
    if (k >= 40) {
      const s = k - 40
      if (s === 0) nu.caps = !nu.caps
      if (s === 1 && nu.name.length < 16 && nu.name.length > 0) nu.name += " "
      if (s === 2) nu.name = nu.name.slice(0, -1)
      if (s === 3) return finishUser()
    } else if (nu.name.length < 16) {
      const ch = KB_ROWS[Math.floor(k / 10)][k % 10]
      nu.name += nu.caps || nu.name === "" || nu.name.endsWith(" ") ? ch.toUpperCase() : ch
    }
    sfx.tick()
    bump()
  }
  function navNewUser(ps: Press[]) {
    const nu = ui.current.nu
    for (const p of ps) {
      if (p.start) return finishUser()
      if (nu.zone === 0) {
        if (p.left || p.right) {
          nu.avatar = (nu.avatar + (p.right ? 1 : AVATARS.length - 1)) % AVATARS.length
          sfx.tick()
          bump()
        }
        if (p.down || p.a) {
          nu.zone = 1
          sfx.tick()
          bump()
        }
        if (p.b) return cancelUser()
        continue
      }
      const row = Math.floor(nu.key / 10)
      const col = nu.key % 10
      if (p.left || p.right) {
        const d = p.right ? 1 : -1
        nu.key = row === 4 ? 40 + ((nu.key - 40 + d + 4) % 4) : row * 10 + ((col + d + 10) % 10)
        sfx.tick()
        bump()
      }
      if (p.up) {
        if (row === 0) nu.zone = 0
        else if (row === 4) nu.key = 30 + Math.min(9, (nu.key - 40) * 3)
        else nu.key -= 10
        sfx.tick()
        bump()
      }
      if (p.down) {
        if (row === 3) nu.key = 40 + Math.min(3, Math.floor(col / 2.5))
        else if (row < 3) nu.key += 10
        sfx.tick()
        bump()
      }
      if (p.a) typeKey(nu.key)
      if (p.c) typeKey(42)
      if (p.d) typeKey(41)
      if (p.b) {
        if (nu.name) typeKey(42)
        else return cancelUser()
      }
    }
  }

  // ================================================================ início
  const homeTiles = (tab = ui.current.tab): Tile[] => {
    const items = library
      .get()
      .map(byId)
      .filter((x): x is Item => !!x)
    if (tab === 0)
      return [
        { kind: "store" },
        ...items.filter((x) => !x.media).map((item) => ({ kind: "item" as const, item })),
        // jogos do PC (sem repetir os que já estão no início, como o Fortnite: esse tem a versão do PC nas opções)
        ...pcRef.current.filter((g) => !items.some((it) => (PC_MATCH[it.id]?.test(g.title) ?? false) || it.title.toLowerCase() === g.title.toLowerCase())).map((game) => ({ kind: "pc" as const, game })),
        { kind: "library" },
      ]
    return [...items.filter((x) => x.media).map((item) => ({ kind: "item" as const, item })), { kind: "apps" }]
  }
  // como na PlayStation: em cima só o início; as apps (YouTube, Spotify…) ficam numa prateleira por baixo
  const TOP = ["Início", "", "Amigos", "Notificações", "Definições", "Utilizador"]

  function navHome(ps: Press[]) {
    const u = ui.current
    for (const p of ps) {
      u.tab = 0
      const tiles = homeTiles(0)
      const f = clamp(u.rowF[0], 0, tiles.length - 1)
      if (p.c) {
        open("pair")
        continue
      }
      if (u.zone === "apps") {
        const apps = homeTiles(1)
        const af = clamp(u.rowF[1], 0, apps.length - 1)
        if (p.left || p.right) {
          u.rowF[1] = clamp(af + (p.right ? 1 : -1), 0, apps.length - 1)
          sfx.tick()
          bump()
        }
        if (p.up || p.b) {
          u.zone = "row"
          sfx.tick()
          bump()
        }
        if (p.a) activateTile(apps[af])
        if (p.start && apps[af]?.kind === "item") openItemMenu(apps[af])
        continue
      }
      if (u.zone === "top") {
        if (p.left || p.right) {
          let n = clamp(u.topF + (p.right ? 1 : -1), 0, TOP.length - 1)
          if (n === 1) n = p.right ? 2 : 0
          u.topF = n
          sfx.tick()
          bump()
        }
        if (p.down || (p.a && u.topF === 0)) {
          u.zone = "row"
          sfx.tick()
          bump()
        } else if (p.a) {
          sfx.select()
          if (u.topF === 2) openFriends()
          if (u.topF === 3) openNotifs()
          if (u.topF === 4) openSettings()
          if (u.topF === 5) openProfile()
        }
        continue
      }
      if (u.zone === "row") {
        if (p.left || p.right) {
          u.rowF[u.tab] = clamp(f + (p.right ? 1 : -1), 0, tiles.length - 1)
          u.heroF = 0
          sfx.tick()
          bump()
        }
        if (p.up || p.b) {
          u.zone = "top"
          u.topF = 0
          sfx.tick()
          bump()
        }
        // puxar para baixo: aparecem as apps
        if (p.down) {
          u.zone = "apps"
          sfx.tick()
          bump()
        }
        if (p.a) activateTile(tiles[f])
        if (p.start) openItemMenu(tiles[f])
        continue
      }
      // zona dos botões
      const t = tiles[f]
      const nBtn = t?.kind === "item" ? 2 : 1
      if (p.left || p.right) {
        u.heroF = clamp(u.heroF + (p.right ? 1 : -1), 0, nBtn - 1)
        sfx.tick()
        bump()
      }
      if (p.up || p.b) {
        u.zone = "row"
        sfx.tick()
        bump()
      }
      if (p.down) {
        u.zone = "apps"
        sfx.tick()
        bump()
      }
      if (p.a) {
        if (u.heroF === 0) activateTile(t)
        else openItemMenu(t)
      }
      if (p.start) openItemMenu(t)
    }
  }

  function activateTile(t: Tile | undefined) {
    if (!t) return
    if (t.kind === "store") return openStore(0)
    if (t.kind === "apps") return openStore(STORE_CATS.length - 1)
    if (t.kind === "library") {
      ui.current.libF = 0
      ui.current.back = "home"
      sfx.select()
      return go("library")
    }
    if (t.kind === "pc") return playPc(t.game)
    activate(t.item)
  }
  function openItemMenu(t: Tile | undefined) {
    if (!t || t.kind !== "item") return
    ui.current.itemMenu = { id: t.item.id, f: 0 }
    sfx.select()
    open("item")
  }
  function openStore(cat: number) {
    if (settings.get().pinStore && settings.get().pinHash && !pinOk.current) return withPin(true, () => openStore(cat))
    const u = ui.current
    u.st = { cat, zone: "grid", f: 0, detail: null }
    sfx.select()
    go("store")
  }
  function openSettings() {
    withPin(settings.get().pinSettings, () => {
      ui.current.se = { sec: 0, zone: "secs", row: 0, kick: 0 }
      go("settings")
    })
  }
  function switchUser() {
    pinOk.current = false
    const u = ui.current
    u.userF = Math.max(0, profiles.get().findIndex((p) => p.id === current.get()))
    sfx.select()
    go("users")
  }

  // ---- Steam e Epic Games: instalar e abrir a partir da box
  const launchDl = useRef<Record<string, number>>({})
  useEffect(() => {
    onLauncherDownload(({ name, p }) => {
      launchDl.current[name] = p
      if (p >= 1) {
        delete launchDl.current[name]
        toast(`Instalador ${name === "steam" ? "do Steam" : "da Epic Games"} aberto · segue os passos no ecrã`, "#19e3b1", <Check className="size-[2.2vh]" />)
      }
      bump()
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    onExternalLauncher((k) => toast(`O ${k === "steam" ? "Steam" : "Epic Games"} do PC está a descarregar o jogo · quando acabar, aparece no início da Pilotbox`, "#4dabff", <Download className="size-[2.2vh]" />))
    onAppUpdate(() => toast("Há uma versão nova da Pilotbox · instala-se sozinha quando fechares a app", "#19e3b1", <Download className="size-[2.2vh]" />))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // ================================================================ Epic Games dentro da box
  const [epic, setEpic] = useState<{ phase: "start" | "setup" | "login" | "loading" | "list" | "error"; user: string | null; games: EpicGame[]; msg: string }>({ phase: "start", user: null, games: [], msg: "" })
  const epicProg = useRef<Record<string, number>>({})
  useEffect(() => {
    epicBridge()?.onProgress(({ app, p, msg }) => {
      if (p >= 1 || p < 0) {
        delete epicProg.current[app]
        const g = epicRef.current.games.find((x) => x.app === app)
        if (p >= 1) {
          sfx.join()
          toast(`${g?.title ?? app} está pronto a jogar!`, "#19e3b1", <Check className="size-[2.2vh]" />)
          loadPcGames()
          loadEpic()
        } else {
          toast(`Não consegui descarregar ${g?.title ?? app}${msg ? ` · ${msg.slice(0, 80)}` : ""}`, "#ff5d5d")
          report("epic-download", app, { msg: msg ?? "" })
        }
      } else epicProg.current[app] = p
      bump()
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const epicRef = useRef(epic)
  epicRef.current = epic
  async function loadEpic() {
    const e = epicBridge()
    if (!e) return
    setEpic((x) => ({ ...x, phase: x.games.length ? x.phase : "loading", msg: "" }))
    const st = await e.status()
    if (!st.ready) {
      setEpic((x) => ({ ...x, phase: "setup", msg: "A preparar a Epic Games na Pilotbox…" }))
      const r = await e.setup()
      if (r !== "ok") report("epic-setup", r)
      if (r !== "ok") return setEpic((x) => ({ ...x, phase: "error", msg: r === "only-windows" ? "Por agora isto só funciona na Pilotbox para Windows." : "Não consegui preparar a Epic Games. Verifica a internet e tenta outra vez." }))
    }
    const st2 = await e.status()
    if (!st2.user) return setEpic((x) => ({ ...x, phase: "login", user: null }))
    const lib = await e.library()
    if (lib.error || !lib.games) {
      report("epic-biblioteca", lib.error ?? "sem jogos")
      return setEpic((x) => ({ ...x, phase: "error", user: st2.user, msg: lib.error ?? "Erro" }))
    }
    const games = lib.games.sort((a, b) => Number(b.installed) - Number(a.installed) || a.title.localeCompare(b.title))
    setEpic({ phase: "list", user: st2.user, games, msg: "" })
  }
  function openEpic() {
    ui.current.ep = { f: 0 }
    sfx.select()
    go("epic")
    loadEpic()
  }
  async function epicLogin() {
    const e = epicBridge()
    if (!e) return
    markAppOpen()
    toast("Entra na tua conta Epic Games · a Pilotbox não vê a tua palavra-passe", "#4dabff")
    const r = await e.login()
    markAppOpen(false)
    if (r.ok) {
      sfx.join()
      toast(`Entraste como ${r.user}`, "#19e3b1", <Check className="size-[2.2vh]" />)
      loadEpic()
    } else {
      toast("Não entraste na conta Epic", "#ffb84d")
      report("epic-login", "falhou")
    }
  }
  async function epicAction(g: EpicGame) {
    const e = epicBridge()
    if (!e) return
    if (g.installed) {
      const ok = await launchPcGame({ id: "epicbox:" + g.app, title: g.title, source: "epic", launch: `pilotbox-epic:${g.app}` })
      sfx.select()
      return toast(ok ? `A abrir ${g.title}… quando saíres do jogo, voltas à Pilotbox` : `Não consegui abrir ${g.title}`, ok ? "#19e3b1" : "#ff5d5d", <Gamepad2 className="size-[2.2vh]" />)
    }
    if (epicProg.current[g.app] !== undefined) return toast(`${g.title} já está a descarregar…`)
    const r = await e.install(g.app)
    if (r === "busy") return toast("Espera que acabe o download que está a decorrer", "#ffb84d")
    if (r !== "started") return toast("Não consegui começar o download", "#ff5d5d")
    epicProg.current[g.app] = 0
    sfx.select()
    toast(`A descarregar ${g.title} para este PC…`, "#4dabff", <Download className="size-[2.2vh]" />)
    bump()
  }
  function navEpic(ps: Press[]) {
    const u = ui.current
    const ep = epicRef.current
    for (const p of ps) {
      if (p.b) {
        sfx.back()
        go(u.back === "store" ? "store" : "home")
        continue
      }
      if (p.d) {
        sfx.select()
        openFullApp("epic")
        continue
      }
      if (p.start && ep.phase === "list") {
        importEpicGames()
        continue
      }
      if (ep.phase === "login" && p.a) epicLogin()
      if (ep.phase === "error" && p.a) loadEpic()
      if (ep.phase !== "list") continue
      const n = ep.games.length
      const COLS = gridCols(5)
      const mv = p.left ? -1 : p.right ? 1 : p.up ? -COLS : p.down ? COLS : 0
      if (mv) {
        u.ep.f = clamp(u.ep.f + mv, 0, Math.max(0, n - 1))
        sfx.tick()
        bump()
      }
      const g = ep.games[u.ep.f]
      if (!g) continue
      if (p.a) epicAction(g)
      if (p.c) {
        if (epicProg.current[g.app] !== undefined) {
          epicBridge()?.cancel()
          toast("Download cancelado")
        } else if (g.installed)
          epicBridge()
            ?.uninstall(g.app)
            .then((ok) => {
              toast(ok ? `${g.title} desinstalado` : "Não consegui desinstalar", ok ? undefined : "#ff5d5d")
              loadPcGames()
              loadEpic()
            })
      }
    }
  }

  // ================================================================ Jogos de PC (Steam + Epic juntos)
  const [pcSrc, setPcSrc] = useState<{ steam: { appid: number; title: string; cover: string; genre?: Genre }[]; weekly: { title: string; slug: string; cover: string; now: boolean }[] }>({ steam: [], weekly: [] })
  useEffect(() => {
    fetch("/api/steam/free")
      .then((r) => r.json())
      .then((d) => setPcSrc((x) => ({ ...x, steam: d.items ?? [] })))
      .catch(() => {})
    fetch("/api/epic/free")
      .then((r) => r.json())
      .then((d) => setPcSrc((x) => ({ ...x, weekly: (d.items ?? []).filter((i: { now: boolean }) => i.now) })))
      .catch(() => {})
    // se já entraste na Epic neste PC, carrega os teus jogos em segundo plano
    epicBridge()
      ?.status()
      .then((st) => {
        if (st.ready && st.user) loadEpic()
      })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const gfnList = useStore(gfnItems)
  useEffect(() => {
    const owned = epic.games.map((g) => pcItem("epic", { title: g.title, cover: g.image, app: g.app, owned: true }))
    const weekly = pcSrc.weekly.map((w) => pcItem("epic", { title: w.title, cover: w.cover, slug: w.slug, free: true }))
    // jogos grátis da Epic (lista do GeForce NOW): para os teres, "obténs" na loja da Epic
    const epicF2P = gfnList.filter((x) => x.sub.includes("Grátis") && x.sub.endsWith("Epic")).map((x) => pcItem("epic", { title: x.title, cover: x.cover, free: true }))
    // jogos em destaque escolhidos à mão (ex.: GOALS, futebol online grátis)
    const featured = [pcItem("steam", { title: "GOALS", appid: 2753000, free: true, genre: "desporto", cover: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2753000/e82c01d4d194e5652239f884cc023008b6168b50/header.jpg" })]
    const steam = [...featured, ...pcSrc.steam.map((g) => pcItem("steam", { title: g.title, cover: g.cover, appid: g.appid, free: true, genre: g.genre }))]
    const steamMine = pcGames.filter((g) => g.source === "steam" && g.appid).map((g) => pcItem("steam", { title: g.title, cover: g.image, appid: g.appid, owned: true }))
    pcItems.set(mergePc([owned, steamMine, weekly, steam, epicF2P]))
  }, [epic.games, pcSrc, gfnList, pcGames])

  /** estado de um jogo de PC: instalado / a descarregar / por descarregar */
  function pcState(it: Item): { installed: boolean; p?: number } {
    const pc = it.pc!
    if (pc.src === "steam") {
      const g = pcRef.current.find((x) => x.id === `steam:${pc.appid}`)
      return { installed: !!g && g.progress === undefined, p: g?.progress }
    }
    const g = pc.app ? epicRef.current.games.find((x) => x.app === pc.app) : undefined
    return { installed: !!g?.installed, p: pc.app ? epicProg.current[pc.app] : undefined }
  }
  function pcLabel(it: Item) {
    const st = pcState(it)
    if (st.p !== undefined) return `A descarregar ${Math.round(st.p * 100)}%`
    if (st.installed) return "Jogar"
    if (it.pc!.src === "epic" && !it.pc!.owned) return "Obter grátis"
    return "Descarregar"
  }
  async function activatePc(it: Item) {
    const pc = it.pc!
    if (nativePlatform() !== "desktop") {
      sfx.no()
      return toast("Jogos de PC descarregam-se na Pilotbox para Windows · aqui podes jogar na nuvem (Na nuvem)", "#ffb84d")
    }
    const st = pcState(it)
    if (st.p !== undefined) return toast(`${it.title} está a descarregar…`)
    if (pc.src === "steam") {
      if (!(await getLaunchers()).steam) {
        if ((await hostBridge()?.canInstall()) === false) return noAdmin(it.title)
        toast("Para jogos do Steam, a Pilotbox precisa do Steam neste PC (fica escondido). Vou instalá-lo.", "#4dabff")
        const steamItem = byId("steam")
        if (steamItem) installLauncherOnPc(steamItem)
        return
      }
      sfx.select()
      if (st.installed) {
        toast(`A abrir ${it.title}… quando saíres do jogo, voltas à Pilotbox`, "#19e3b1", <Gamepad2 className="size-[2.2vh]" />)
        return void launchPcGame({ id: `steam:${pc.appid}`, title: it.title, source: "steam", launch: `steam://rungameid/${pc.appid}` })
      }
      toast(`A descarregar ${it.title}… confirma no Steam (só da primeira vez). Quando acabar, aparece no início.`, "#4dabff", <Download className="size-[2.2vh]" />)
      return void launchPcGame({ id: `steam:${pc.appid}`, title: it.title, source: "steam", launch: `steam://install/${pc.appid}` })
    }
    // Epic
    const e = epicBridge()
    if (!e) return toast("Atualiza a app da Pilotbox para descarregar jogos da Epic", "#ffb84d")
    const status = await e.status()
    if (!status.ready || !status.user) {
      toast("Primeiro entra na tua conta Epic Games (uma vez)", "#4dabff")
      return openEpic()
    }
    const mine = pc.app ? epicRef.current.games.find((g) => g.app === pc.app) : epicRef.current.games.find((g) => g.title.toLowerCase() === it.title.toLowerCase())
    if (mine) return epicAction(mine)
    // ainda não é teu: obtém-no na loja da Epic (dentro da box); quando fechares, a lista atualiza
    sfx.select()
    toast(`Carrega em "Obter" na página da Epic · depois volta (botão do meio) e descarrega`, "#4dabff")
    const url = pc.slug ? `https://store.epicgames.com/pt-PT/p/${pc.slug}` : `https://store.epicgames.com/pt-PT/browse?q=${encodeURIComponent(it.title)}&sortBy=relevancy&sortDir=DESC&count=40`
    const off = onFullAppClosed(() => {
      off()
      loadEpic()
    })
    openInBox(url, "epic")
  }

  // ---- trazer jogos da Epic já instalados (sem descarregar)
  async function importEpicGames() {
    const e = epicBridge()
    if (!e?.importInstalled) {
      sfx.no()
      return toast("Atualiza a app da Pilotbox para usar isto", "#ffb84d")
    }
    const st = await e.status()
    if (!st.ready || !st.user) {
      toast("Primeiro entra na tua conta Epic Games na box", "#4dabff")
      return openEpic()
    }
    toast("A procurar os jogos da Epic neste PC…", "#4dabff", <Download className="size-[2.2vh]" />)
    const r = await e.importInstalled()
    if (!r.ok) {
      report("epic-importar", r.error ?? "")
      return toast(`Não consegui trazer os jogos${r.error ? ` · ${r.error}` : ""}`, "#ff5d5d")
    }
    sfx.join()
    toast(r.found ? `${r.found} jogo(s) da Epic agora abrem pela box, sem o programa da Epic!` : "Não encontrei jogos novos da Epic neste PC", r.found ? "#19e3b1" : "#ffb84d", <Check className="size-[2.2vh]" />)
    loadPcGames()
    loadEpic()
  }

  // ---- mensagens com amigos
  const msgs = useStore(social.messages)
  const CHAT_QUICK = ["Bora jogar?", "Já vou!", "GG! 🎉", "Agora não posso", "✍️ Escrever…"]
  function openChat(fid: string) {
    ui.current.chat = { with: fid, f: 0 }
    social.markRead(fid)
    sfx.select()
    go("chat")
  }
  async function chatSend(text: string) {
    const fid = ui.current.chat.with
    const ok = await social.sendMessage(fid, text)
    if (!ok) {
      sfx.no()
      return toast("Não consegui enviar a mensagem", "#ff5d5d")
    }
    sfx.tick()
    social.markRead(fid)
  }
  function navChat(ps: Press[]) {
    const u = ui.current
    for (const p of ps) {
      if (p.left || p.right) {
        u.chat.f = clamp(u.chat.f + (p.right ? 1 : -1), 0, CHAT_QUICK.length - 1)
        sfx.tick()
        bump()
      }
      if (p.a) {
        if (u.chat.f === CHAT_QUICK.length - 1) {
          const f = social.friends.get().find((x) => x.id === u.chat.with)
          ask("field", (v) => v && chatSend(v), { title: `Mensagem para ${f?.name ?? "o teu amigo"}` })
        } else chatSend(CHAT_QUICK[u.chat.f])
      }
      if (p.d) {
        const f = social.friends.get().find((x) => x.id === u.chat.with)
        if (f) {
          u.fmenu = { id: f.id, f: 0 }
          friendChoose("invite")
        }
      }
      if (p.b) {
        sfx.back()
        go("friends")
      }
    }
  }
  useEffect(() => {
    social.onMessage((m) => {
      if (ui.current.screen === "chat" && ui.current.chat.with === m.with) {
        social.markRead(m.with)
        sfx.tick()
        return bump()
      }
      sfx.join()
      toast(`💬 ${m.name}: ${m.text.slice(0, 60)}`, "#4dabff")
      notify({ icon: "💬", text: `${m.name}: ${m.text.slice(0, 80)}`, go: `chat:${m.with}` })
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- conversa de voz (party)
  const vstate = useStore(voice)
  function openVoice() {
    ui.current.vc = { f: 0 }
    sfx.select()
    go("voice")
  }
  async function voiceJoin(code?: string) {
    toast(code ? "A entrar na conversa de voz…" : "A começar uma conversa de voz…", "#4dabff", <Mic className="size-[2.2vh]" />)
    const id = await joinParty(code)
    if (!id) {
      sfx.no()
      return toast(voice.get().error || "Não consegui começar a conversa de voz", "#ff5d5d"), null
    }
    sfx.join()
    openVoice()
    return id
  }
  async function voiceInvite(fid: string, name: string) {
    const code = voice.get().code ?? (await voiceJoin())
    if (!code) return
    const ok = await social.inviteFriend(fid, code, "voice", "Conversa de voz")
    toast(ok ? `Convite de voz enviado a ${name}` : "Não consegui convidar", ok ? "#19e3b1" : "#ff5d5d", <Mic className="size-[2.2vh]" />)
  }
  const VC_OPTS = () => (vstate.code ? [vstate.muted ? "Ligar o microfone" : "Silenciar o microfone", "Convidar um amigo", "Sair da conversa"] : ["Começar uma conversa de voz"])
  function navVoice(ps: Press[]) {
    const u = ui.current
    const opts = VC_OPTS()
    for (const p of ps) {
      if (p.up || p.down || p.left || p.right) {
        u.vc.f = clamp(u.vc.f + (p.down || p.right ? 1 : -1), 0, opts.length - 1)
        sfx.tick()
        bump()
      }
      if (p.c && vstate.code) setMuted(!vstate.muted)
      if (p.a) {
        if (!vstate.code) voiceJoin()
        else if (u.vc.f === 0) setMuted(!vstate.muted)
        else if (u.vc.f === 1) {
          const online = social.friends.get().filter((x) => x.s === "ok")
          if (!online.length) toast("Ainda não tens amigos para convidar", "#ffb84d")
          else
            openMenu(
              "Convidar para a conversa",
              "",
              online.map((x) => ({ id: x.id, label: `${x.name}${social.isOnline(x.presence) ? " · online" : ""}` })),
              (fid) => voiceInvite(fid, online.find((x) => x.id === fid)?.name ?? ""),
            )
        } else if (u.vc.f === 2) {
          leaveParty()
          toast("Saíste da conversa de voz")
          u.vc.f = 0
        }
      }
      if (p.b) {
        sfx.back()
        go("home")
      }
    }
  }

  // ---- centro de notificações (como o da PS)
  type Notif = { id: number; icon: string; text: string; at: number; go?: string }
  const [notifs, setNotifs] = useState<Notif[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("playbox:notifs") || "[]")
    } catch {
      return []
    }
  })
  const [notifSeen, setNotifSeen] = useState(() => Number(localStorage.getItem("playbox:notifs-seen") || 0))
  const notifNew = notifs.filter((n) => n.at > notifSeen).length
  function notify(n: Omit<Notif, "id" | "at">) {
    setNotifs((l) => {
      const next = [{ ...n, id: Date.now() + Math.random(), at: Date.now() }, ...l].slice(0, 50)
      try {
        localStorage.setItem("playbox:notifs", JSON.stringify(next))
      } catch {}
      return next
    })
  }
  function openNotifs() {
    ui.current.nf = { f: 0 }
    const now = Date.now()
    setNotifSeen(now)
    try {
      localStorage.setItem("playbox:notifs-seen", String(now))
    } catch {}
    sfx.select()
    go("notifs")
  }
  function notifGo(n?: Notif) {
    if (!n?.go) return
    if (n.go.startsWith("chat:")) return openChat(n.go.slice(5))
    if (n.go === "friends") return openFriends()
    if (n.go === "trophies") return openTrophies()
    if (n.go === "captures") return openCaptures()
  }
  function navNotifs(ps: Press[]) {
    const u = ui.current
    for (const p of ps) {
      if (p.up || p.down) {
        u.nf.f = clamp(u.nf.f + (p.down ? 1 : -1), 0, Math.max(0, notifs.length - 1))
        sfx.tick()
        bump()
      }
      if (p.a) notifGo(notifs[u.nf.f])
      if (p.c) {
        setNotifs([])
        try {
          localStorage.removeItem("playbox:notifs")
        } catch {}
      }
      if (p.b) {
        sfx.back()
        go("home")
      }
    }
  }

  // ---- controlo parental
  const pinOk = useRef(false) // PIN já pedido nesta sessão (até mudar de utilizador)
  async function hashPin(pin: string) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`pilotbox:${pin}`))
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("")
  }
  function withPin(need: boolean, then: () => void) {
    const h = settings.get().pinHash
    if (!need || !h || pinOk.current) return then()
    ask(
      "field",
      async (v) => {
        if ((await hashPin(v.trim())) === h) {
          pinOk.current = true
          then()
        } else {
          sfx.no()
          toast("PIN errado", "#ff5d5d")
        }
      },
      { title: "PIN do controlo parental" },
    )
  }
  function setParentPin() {
    const go2 = () =>
      ask(
        "field",
        async (v) => {
          const pin = v.trim()
          if (!pin) {
            setSetting("pinHash", "")
            return toast("PIN removido · o controlo parental está desligado")
          }
          if (!/^\d{4}$/.test(pin)) return toast("O PIN tem de ter 4 números", "#ffb84d")
          setSetting("pinHash", await hashPin(pin))
          pinOk.current = true
          toast("PIN guardado", "#19e3b1", <Lock className="size-[2.2vh]" />)
        },
        { title: "Novo PIN (4 números) · vazio para remover" },
      )
    withPin(true, go2)
  }
  // tempo de jogo de hoje (por utilizador, neste aparelho)
  const playMin = useRef(0)
  const limitShown = useRef(false)
  useEffect(() => {
    const t = setInterval(() => {
      const u = ui.current
      const pid = current.get()
      if (!pid) return
      const playingNow = u.screen === "game" || u.screen === "guest" || !!playingRef.current
      if (!playingNow) return
      const day = new Date().toISOString().slice(0, 10)
      const k = `playbox:play:${pid}:${day}`
      const m = Number(localStorage.getItem(k) || 0) + 1
      try {
        localStorage.setItem(k, String(m))
      } catch {}
      playMin.current = m
      const lim = settings.get().dailyLimit
      if (!lim || pinOk.current) return
      if (m === lim - 5) toast("Faltam 5 minutos do tempo de jogo de hoje", "#ffb84d")
      if (m >= lim && !limitShown.current) {
        limitShown.current = true
        sfx.no()
        if (playingRef.current) window.pilotboxNative?.showBox?.()
        if (u.screen === "game") go("home")
        openMenu("Acabou o tempo de jogo de hoje", `Já jogaste ${m} minutos hoje. Para continuar, um adulto tem de pôr o PIN.`, [{ id: "pin", label: "Pôr o PIN para continuar" }], () =>
          withPin(true, () => {
            limitShown.current = false
            toast("Tempo de jogo desbloqueado para hoje", "#19e3b1")
          }),
        )
      }
    }, 60_000)
    return () => clearInterval(t)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- perfil
  const PF_OPTS = ["Editar nome e avatar", "Troféus", "Amigos", "Capturas", "Conta Pilotbox", "Mudar de utilizador"]
  function openProfile() {
    ui.current.pf = { f: 0 }
    sfx.select()
    go("profile")
  }
  function navProfile(ps: Press[]) {
    const u = ui.current
    for (const p of ps) {
      if (p.up || p.down || p.left || p.right) {
        u.pf.f = clamp(u.pf.f + (p.down || p.right ? 1 : -1), 0, PF_OPTS.length - 1)
        sfx.tick()
        bump()
      }
      if (p.a) {
        const w = me()
        if (u.pf.f === 0 && w) startNewUser(w.id)
        if (u.pf.f === 1) openTrophies()
        if (u.pf.f === 2) openFriends()
        if (u.pf.f === 3) openCaptures()
        if (u.pf.f === 4) accountMenu()
        if (u.pf.f === 5) switchUser()
      }
      if (p.b) {
        sfx.back()
        go("home")
      }
    }
  }

  // ---- troféus
  useStore(trophyData)
  function trophy(ev: { stat?: string; add?: number; unlock?: string }) {
    const pid = current.get()
    if (!pid) return
    const fresh = track(pid, ev)
    for (const t of fresh) {
      sfx.join()
      toast(`Troféu desbloqueado · ${t.title}`, TIER_COLOR[t.tier], <span className="text-[2.2vh]">{t.icon}</span>)
      notify({ icon: t.icon, text: `Troféu desbloqueado: ${t.title}`, go: "trophies" })
    }
    if (fresh.length) {
      const p = profiles.get().find((x) => x.id === pid)
      if (p?.uid) account.saveCloud(pid, { trophies: trophiesOf(pid) as unknown as Record<string, unknown> })
    }
  }
  function openTrophies() {
    ui.current.tro = { f: 0 }
    sfx.select()
    go("trophies")
  }
  function navTrophies(ps: Press[]) {
    const u = ui.current
    for (const p of ps) {
      const COLS = gridCols(3)
      const mv = p.left ? -1 : p.right ? 1 : p.up ? -COLS : p.down ? COLS : 0
      if (mv) {
        u.tro.f = clamp(u.tro.f + mv, 0, TROPHIES.length - 1)
        sfx.tick()
        bump()
      }
      if (p.b) {
        sfx.back()
        go("home")
      }
    }
  }

  // ---- capturas de ecrã (botão SELECT/SHARE do comando ou Ctrl+F12, também durante os jogos)
  const [caps, setCaps] = useState<Capture[]>([])
  useEffect(() => {
    window.pilotboxNative?.onCaptured?.((c) => {
      sfx.select()
      toast(`Captura guardada${c.game ? ` · ${c.game}` : ""}`, "#19e3b1", <Camera className="size-[2.2vh]" />)
      notify({ icon: "📸", text: `Captura guardada${c.game ? ` · ${c.game}` : ""}`, go: "captures" })
      if (ui.current.screen === "captures") loadCaptures()
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  async function takeCapture() {
    const n = window.pilotboxNative
    if (!n?.capture) return toast("As capturas de ecrã funcionam na Pilotbox para computador", "#ffb84d")
    const c = await n.capture()
    if (!c) toast("Não consegui tirar a captura", "#ff5d5d")
  }
  async function loadCaptures() {
    setCaps((await window.pilotboxNative?.captures?.()) ?? [])
  }
  function openCaptures() {
    if (!window.pilotboxNative?.captures) {
      sfx.no()
      return toast("As capturas de ecrã funcionam na Pilotbox para computador (atualiza a app)", "#ffb84d")
    }
    ui.current.cap = { f: 0, big: "", bigImg: "" }
    sfx.select()
    go("captures")
    loadCaptures()
  }
  async function capOpenBig(c: Capture) {
    const u = ui.current
    u.cap.big = c.name
    u.cap.bigImg = c.thumb
    bump()
    const img = await window.pilotboxNative?.captureBig?.(c.name)
    if (img && u.cap.big === c.name) {
      u.cap.bigImg = img
      bump()
    }
  }
  function navCaptures(ps: Press[]) {
    const u = ui.current
    const cap = u.cap
    for (const p of ps) {
      if (cap.big) {
        const c = caps.find((x) => x.name === cap.big)
        if (p.b || p.a) {
          cap.big = ""
          sfx.back()
          bump()
        }
        if (p.left || p.right) {
          const i = clamp(caps.findIndex((x) => x.name === cap.big) + (p.right ? 1 : -1), 0, caps.length - 1)
          cap.f = i
          if (caps[i]) capOpenBig(caps[i])
        }
        if (p.d && c && who) {
          shrinkImage(cap.bigImg).then((img) => {
            if (setCustom(who.id, img)) {
              toast("Imagem de fundo atualizada", "#19e3b1")
              if (who.uid) account.saveWallpaper(who.id, img)
            }
          })
        }
        if (p.c && c) {
          window.pilotboxNative?.captureDelete?.(c.name).then((ok) => {
            toast(ok ? "Captura apagada" : "Não consegui apagar", ok ? undefined : "#ff5d5d")
            cap.big = ""
            loadCaptures()
          })
        }
        continue
      }
      const COLS = gridCols(4)
      const mv = p.left ? -1 : p.right ? 1 : p.up ? -COLS : p.down ? COLS : 0
      if (mv) {
        cap.f = clamp(cap.f + mv, 0, Math.max(0, caps.length - 1))
        sfx.tick()
        bump()
      }
      if (p.a && caps[cap.f]) capOpenBig(caps[cap.f])
      if (p.d) window.pilotboxNative?.captureFolder?.()
      if (p.b) {
        sfx.back()
        go("home")
      }
    }
  }

  const isLauncher = (it: Item) => it.id === "steam" || it.id === "epic"
  // ✕ = abre a loja DENTRO da box
  function activateLauncher(it: Item) {
    if (!library.get().includes(it.id)) addToLibrary(it.id)
    touch(it.id)
    if (it.id === "epic" && epicBridge()) return openEpic()
    if (!isNativeApp()) {
      sfx.no()
      return toast(`A loja ${it.title} abre dentro da box na app da Pilotbox (computador ou Android)`, "#ffb84d")
    }
    sfx.select()
    toast(`A abrir a loja ${it.title}… para voltar, carrega no botão do meio`, "#19e3b1")
    openFullApp(it.id)
  }
  // ---- "O meu PC": este PC transmite os jogos para outra Pilotbox (browser da escola, etc.)
  const pcHost = useRef<PcHost | null>(null)
  const hostInfo = useRef({ on: false, n: 0, err: "" })
  async function startHost() {
    if (pcHost.current) return
    const h = new PcHost()
    pcHost.current = h
    h.onChange = (n) => {
      if (n > hostInfo.current.n) toast("Alguém entrou no teu PC (O meu PC)", "#4dabff", <Monitor className="size-[2.2vh]" />)
      hostInfo.current.n = n
      bump()
    }
    try {
      await h.start()
      hostInfo.current = { on: true, n: 0, err: "" }
      saveHostCfg({ ...h.cfg, on: true })
    } catch (e) {
      pcHost.current = null
      hostInfo.current = { on: false, n: 0, err: String(e) }
    }
    bump()
  }
  function stopHost() {
    pcHost.current?.stop()
    pcHost.current = null
    hostInfo.current = { on: false, n: 0, err: "" }
    saveHostCfg({ ...hostCfg(), on: false })
    bump()
  }
  useEffect(() => {
    if (hostBridge() && hostCfg().on) void startHost()
    return () => pcHost.current?.stop()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  async function toggleHost() {
    if (!hostBridge()) return toast("Isto liga-se no PC de casa, na app da Pilotbox para Windows. Para jogar a partir daqui usa \"Jogar no meu PC de casa\".", "#ffb84d")
    if (pcHost.current) return stopHost()
    await startHost()
    if (pcHost.current) {
      const c = hostCfg()
      toast(`O meu PC ligado · código ${c.code} · PIN ${c.pin}`, "#19e3b1", <Monitor className="size-[2.2vh]" />)
      if (!settings.get().autostart) {
        setSetting("autostart", true)
        window.pilotboxNative?.setAutostart?.(true)
      }
    } else toast("Não consegui ligar o O meu PC: " + hostInfo.current.err, "#ff5d5d")
  }
  function pcHostHint() {
    if (!hostBridge()) return "Só no PC de casa, na app da Pilotbox para Windows"
    const c = hostCfg()
    if (!hostInfo.current.on) return "Desligado · liga para jogares os jogos deste PC a partir de outro sítio"
    return `Ligado · código ${c.code} · PIN ${c.pin}${hostInfo.current.n ? ` · ${hostInfo.current.n} a jogar agora` : ""} · noutro sítio abre pilotbox.pages.dev/pc`
  }
  function newHostPin() {
    if (!hostBridge()) return toast("Isto é no PC de casa (app de Windows)", "#ffb84d")
    const pin = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => String(b % 10)).join("")
    const c = { ...hostCfg(), pin }
    saveHostCfg(c)
    if (pcHost.current) pcHost.current.cfg = c
    toast(`Novo PIN: ${pin}`, "#19e3b1")
    bump()
  }
  async function setupHostPad() {
    const b = hostBridge()
    if (!b) return toast("Isto é no PC de casa (app de Windows)", "#ffb84d")
    toast("A preparar o comando virtual…", "#4dabff")
    const r = await b.setupPad()
    if (r === "installer") toast("Abri o instalador do comando virtual (ViGEmBus): segue os passos no ecrã. No fim, volta aqui e carrega outra vez.", "#4dabff")
    else if (r === "ok") {
      if (pcHost.current) {
        stopHost()
        await startHost()
      }
      toast("Comando virtual pronto: o comando de longe já chega aos jogos", "#19e3b1", <Check className="size-[2.2vh]" />)
    } else toast("Não consegui instalar o comando virtual", "#ff5d5d")
  }

  /** PC sem administrador (ex.: escola): não dá para instalar o Steam/Epic, mostra o que dá para fazer */
  function noAdmin(title: string) {
    sfx.no()
    toast(`Este PC não deixa instalar programas (PC da escola?), por isso ${title} não dá para jogar aqui. Usa "O meu PC" para jogar o que tens no PC de casa, ou os jogos na nuvem e da Pilotbox.`, "#ffb84d", <Lock className="size-[2.2vh]" />)
  }
  // opção do menu: instalar o programa no PC (só é preciso para descarregar os jogos para este computador)
  async function installLauncherOnPc(it: Item) {
    if (nativePlatform() !== "desktop") return toast("Isto só existe na Pilotbox para computador (Windows)", "#ffb84d")
    if (!window.pilotboxNative?.installLauncher) {
      sfx.no()
      return toast("Atualiza a app da Pilotbox para usar isto: descarrega outra vez em pilotbox.pages.dev e instala por cima", "#ffb84d", <Download className="size-[2.2vh]" />)
    }
    if ((await getLaunchers())[it.id]) return toast(`${it.title} já está instalado neste PC · os jogos instalados aparecem no início da box`, "#19e3b1")
    if (launchDl.current[it.id] !== undefined) return toast(`${it.title} já está a descarregar…`)
    launchDl.current[it.id] = 0
    sfx.select()
    toast(`A descarregar ${it.title}…`, "#4dabff", <Download className="size-[2.2vh]" />)
    bump()
    const r = await installLauncher(it.id)
    if (r !== "ok") delete launchDl.current[it.id]
    if (r === "noadmin") noAdmin(it.title)
    if (r === "page") toast(`Abri a página oficial de ${it.title} para descarregares`, "#ffb84d")
    if (r === "error") toast(`Não consegui abrir o instalador de ${it.title}`, "#ff5d5d")
    bump()
  }

  function activate(it: Item) {
    const have = library.get().includes(it.id)
    if (!it.ready) return sfx.no()
    if (isLauncher(it)) return activateLauncher(it)
    if (it.kind === "pc" && it.pc) return void activatePc(it)
    if (it.kind === "game") {
      if (have) {
        touch(it.id)
        if (GAMES[it.id]) ui.current.gameId = it.id
        sfx.select()
        go("lobby")
      } else startDownload(it)
      return
    }
    if (!have) {
      addToLibrary(it.id)
      sfx.join()
      toast(`${it.title} adicionado ao início`, "#19e3b1", <Check className="size-[2.2vh]" />)
      return
    }
    touch(it.id)
    // jogo na nuvem: se a box o instalou neste PC (Epic da Pilotbox), abre essa versão — sem limites;
    // senão corre na nuvem dentro da box (a versão do programa da Epic/Steam fica nas opções ☰)
    if (it.kind === "cloud") {
      const mine = pcVersion(it.id)
      if (mine?.id.startsWith("epicbox:")) return playPc(mine)
      if (isNativeApp()) {
        sfx.select()
        toast(`A abrir ${it.title} na nuvem… para voltar, mantém o botão do meio 1 segundo`, "#19e3b1", <Cloud className="size-[2.2vh]" />)
        openCloudGame(it.url!).then((ok) => ok || openUrl(it))
        return
      }
    }
    // na app instalada, abre a app completa (YouTube TV, Spotify, Twitch)
    if (isNativeApp() && FULL_APPS[it.id]) {
      sfx.select()
      toast(`A abrir ${it.title}… para voltar, carrega no botão do meio ou em ○`, "#19e3b1")
      openFullApp(it.id).then((ok) => {
        if (ok) return
        if (it.id === "youtube") openYouTube()
        else if (IN_BOX[it.id]) openApp(it.id)
      })
      return
    }
    if (it.id === "youtube") return openYouTube()
    if (IN_BOX[it.id]) return openApp(it.id)
    openUrl(it)
  }

  // ================================================================ YouTube (pesquisa livre)
  function openYouTube() {
    const u = ui.current
    u.yt = { ...u.yt, tab: 1, zone: "grid", f: 0, items: [], next: "", error: "", playing: null, full: false }
    sfx.select()
    go("youtube")
    ytFetch(false)
  }
  function ytUrl(page = "") {
    const y = ui.current.yt
    const t = YT_TABS[y.tab]
    if (y.title.startsWith("Canal: ")) return `/api/yt/channel?id=${encodeURIComponent(y.query)}&page=${page}`
    if (t.kind === "search") return `/api/yt/search?q=${encodeURIComponent(y.query)}&page=${page}`
    return `/api/yt/trending?cat=${t.cat}&region=PT&page=${page}`
  }
  async function ytFetch(more: boolean) {
    const y = ui.current.yt
    if (y.loading) return
    if (YT_TABS[y.tab].kind === "search" && !y.query && !y.title.startsWith("Canal: ")) return
    y.loading = true
    y.error = ""
    bump()
    try {
      const r = await fetch(ytUrl(more ? y.next : ""))
      const d = await r.json()
      if (d.error === "nokey") {
        // sem chave no servidor: usa a app de canais
        y.loading = false
        toast("Pesquisa do YouTube ainda não configurada", "#ffb84d")
        return openApp("youtube")
      }
      if (!r.ok) throw new Error(d.error || "erro")
      y.items = more ? [...y.items, ...d.items] : d.items
      y.next = d.next || ""
      if (!more) y.f = 0
    } catch (e) {
      y.error = String(e).includes("quota") ? "Chegámos ao limite de pesquisas de hoje. Amanhã volta a dar." : "Não consegui falar com o YouTube. Tenta outra vez."
    }
    y.loading = false
    bump()
  }
  function ytPlay(v: Video) {
    const y = ui.current.yt
    y.playing = v
    y.zone = "player"
    y.time = 0
    y.paused = false
    sfx.select()
    bump()
  }
  function ytCmd2(func: string, args: unknown[] = []) {
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "*")
  }
  const kbNext = useRef<((v: string) => void) | null>(null)
  /** pede um texto (e-mail, palavra-passe…) e continua com ele */
  function ask(purpose: KbPurpose, then: (v: string) => void, opts: { title?: string; text?: string } = {}) {
    kbNext.current = then
    openKeyboard(purpose)
    ui.current.kb.title = opts.title ?? ""
    ui.current.kb.text = opts.text ?? ""
    if (purpose === "field") ui.current.kb.caps = !opts.text
    syncTyping()
    bump()
  }
  function openKeyboard(purpose: KbPurpose = "yt") {
    const u = ui.current
    u.kb = { text: purpose === "yt" ? u.yt.query : "", key: purpose === "join" ? 0 : 11, caps: purpose === "join", purpose, title: "" }
    u.overlay = "keyboard"
    sfx.select()
    syncTyping()
    bump()
  }
  function syncTyping() {
    const on = ui.current.overlay === "keyboard"
    const label = ui.current.kb.title || KB_TITLE[ui.current.kb.purpose]
    const shown = ui.current.kb.purpose === "password" ? "•".repeat(ui.current.kb.text.length) : ui.current.kb.text
    for (const [id, r] of remotes.current) if (!boxes.current.has(id)) r.send({ t: "typing", on, text: shown, label })
  }
  function kbDone() {
    clearKeys()
    const u = ui.current
    const raw = u.kb.text
    const q = raw.trim()
    u.overlay = null
    syncTyping()
    if (u.kb.purpose === "email" || u.kb.purpose === "password" || u.kb.purpose === "field") {
      const next = kbNext.current
      kbNext.current = null
      bump()
      if (next && (q || u.kb.purpose === "field")) next(u.kb.purpose === "password" ? raw : q)
      return
    }
    if (!q) return bump()
    if (u.kb.purpose === "join") return joinOnline(q)
    if (u.kb.purpose === "handle") return createHandle(q)
    if (u.kb.purpose === "add") return sendFriendRequest(q)
    u.yt = { ...u.yt, tab: 0, query: q, title: `Resultados: ${q}`, zone: "grid", f: 0, items: [], next: "" }
    sfx.select()
    bump()
    ytFetch(false)
  }
  function kbCancel() {
    kbNext.current = null
    clearKeys()
    ui.current.overlay = null
    syncTyping()
    sfx.back()
    bump()
  }
  function navKeyboard(ps: Press[]) {
    const kb = ui.current.kb
    const type = (k: number) => {
      if (k >= 40) {
        const sp = k - 40
        if (sp === 0) kb.caps = !kb.caps
        if (sp === 1 && kb.text.length < 60) kb.text += " "
        if (sp === 2) kb.text = kb.text.slice(0, -1)
        if (sp === 3) return kbDone()
      } else if (kb.text.length < 60) {
        const ch = kbRows(kb.purpose)[Math.floor(k / 10)][k % 10]
        kb.text += kb.caps ? ch.toUpperCase() : ch
      }
      sfx.tick()
      syncTyping()
      bump()
    }
    for (const p of ps) {
      const row = Math.floor(kb.key / 10)
      const col = kb.key % 10
      if (p.left || p.right) {
        const d = p.right ? 1 : -1
        kb.key = row === 4 ? 40 + ((kb.key - 40 + d + 4) % 4) : row * 10 + ((col + d + 10) % 10)
        sfx.tick()
        bump()
      }
      if (p.up && row > 0) {
        kb.key = row === 4 ? 30 + Math.min(9, (kb.key - 40) * 3) : kb.key - 10
        sfx.tick()
        bump()
      }
      if (p.down && row < 4) {
        kb.key = row === 3 ? 40 + Math.min(3, Math.floor(col / 2.5)) : kb.key + 10
        sfx.tick()
        bump()
      }
      if (p.a) type(kb.key)
      if (p.c) type(42)
      if (p.d) type(41)
      if (p.start) return kbDone()
      if (p.b) return kbCancel()
    }
  }
  function navYouTube(ps: Press[]) {
    const u = ui.current
    const y = u.yt
    const COLS = gridCols(4)
    for (const p of ps) {
      if (y.zone === "player") {
        if (p.b) {
          if (y.full) y.full = false
          else y.zone = "grid"
          sfx.back()
          bump()
        }
        if (p.a) {
          ytCmd2(y.paused ? "playVideo" : "pauseVideo")
          y.paused = !y.paused
          bump()
        }
        if (p.left || p.right) {
          ytCmd2("seekTo", [Math.max(0, y.time + (p.right ? 10 : -10)), true])
          y.time = Math.max(0, y.time + (p.right ? 10 : -10))
        }
        if (p.d) {
          y.full = !y.full
          bump()
        }
        if (p.c && y.playing) {
          // mais vídeos deste canal
          y.title = `Canal: ${y.playing.channel}`
          y.query = y.playing.channelId
          y.zone = "grid"
          y.items = []
          y.next = ""
          sfx.select()
          ytFetch(false)
        }
        continue
      }
      if (y.zone === "tabs") {
        if (p.left || p.right) {
          y.tab = clamp(y.tab + (p.right ? 1 : -1), 0, YT_TABS.length - 1)
          sfx.tick()
          bump()
        }
        if (p.a || p.down) {
          if (YT_TABS[y.tab].kind === "search") {
            if (p.a) openKeyboard()
            else if (y.items.length) y.zone = "grid"
          } else {
            const changed = y.title !== YT_TABS[y.tab].label
            y.title = YT_TABS[y.tab].label
            y.zone = "grid"
            if (changed || !y.items.length) {
              y.items = []
              ytFetch(false)
            }
          }
          sfx.tick()
          bump()
        }
        if (p.b) {
          sfx.back()
          go("home")
        }
        continue
      }
      // grelha
      const n = y.items.length
      if (p.left || p.right) {
        y.f = clamp(y.f + (p.right ? 1 : -1), 0, Math.max(0, n - 1))
        sfx.tick()
        bump()
      }
      if (p.down && y.f + COLS < n) {
        y.f += COLS
        sfx.tick()
        bump()
      }
      if (p.up) {
        if (y.f < COLS) y.zone = "tabs"
        else y.f -= COLS
        sfx.tick()
        bump()
      }
      if (y.next && y.f >= n - COLS * 2 && !y.loading) ytFetch(true)
      if (p.a && y.items[y.f]) ytPlay(y.items[y.f])
      if (p.c || p.d) openKeyboard()
      if (p.l1 || p.r1) {
        y.tab = clamp(y.tab + (p.r1 ? 1 : -1), 1, YT_TABS.length - 1)
        y.title = YT_TABS[y.tab].label
        y.items = []
        ytFetch(false)
        sfx.tick()
      }
      if (p.b) {
        sfx.back()
        go("home")
      }
    }
  }

  // ================================================================ apps dentro da box
  function openApp(id: string) {
    ui.current.ap = { id, f: 0, playing: -1, full: false }
    sfx.select()
    go("app")
  }
  function ytCmd(func: string) {
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args: [] }), "*")
  }
  function navApp(ps: Press[]) {
    const u = ui.current
    const ap = u.ap
    const app = IN_BOX[ap.id]
    if (!app) return go("home")
    for (const p of ps) {
      if (ap.full) {
        if (p.b || p.d) {
          ap.full = false
          sfx.back()
          bump()
        }
        if (ap.id === "youtube") {
          if (p.a) ytCmd(ytPaused.current ? "playVideo" : "pauseVideo"), (ytPaused.current = !ytPaused.current)
          if (p.r1) ytCmd("nextVideo")
          if (p.l1) ytCmd("previousVideo")
        }
        continue
      }
      if (p.up || p.down) {
        ap.f = clamp(ap.f + (p.down ? 1 : -1), 0, app.list.length - 1)
        sfx.tick()
        bump()
      }
      if (p.a) {
        if (ap.playing === ap.f && ap.id === "youtube") {
          ytCmd(ytPaused.current ? "playVideo" : "pauseVideo")
          ytPaused.current = !ytPaused.current
        } else {
          ap.playing = ap.f
          ytPaused.current = false
          sfx.select()
          bump()
        }
      }
      if (ap.id === "youtube" && ap.playing >= 0) {
        if (p.r1) ytCmd("nextVideo")
        if (p.l1) ytCmd("previousVideo")
      }
      if (p.d && ap.playing >= 0) {
        ap.full = true
        sfx.select()
        bump()
      }
      if (p.b) {
        sfx.back()
        go("home")
      }
    }
  }

  function playPc(g: PcGame) {
    sfx.select()
    toast(`A abrir ${g.title}… quando saíres do jogo, voltas à Pilotbox`, "#19e3b1", <Gamepad2 className="size-[2.2vh]" />)
    launchPcGame(g).then((ok) => {
      if (ok) return
      toast("Não consegui abrir o jogo", "#ff5d5d")
      report("jogo-nao-abriu", g.title, { source: g.source, launch: g.launch.slice(0, 120) })
    })
  }

  function startDownload(it: Item) {
    if (ui.current.busy) return
    ui.current.busy = true
    sfx.select()
    toast(`A descarregar ${it.title}…`, "#19e3b1", <Download className="size-[2.2vh]" />)
    download(it.id, (p) => setDl({ id: it.id, p }))
      .then(() => {
        toast(`${it.title} está pronto a jogar`, "#19e3b1", <Check className="size-[2.2vh]" />)
        sfx.join()
      })
      .catch(() => toast("Não foi possível descarregar", "#ff5d5d"))
      .finally(() => {
        ui.current.busy = false
        setDl(null)
      })
  }

  function openUrl(it: Item) {
    if (!it.url) return
    if (it.needsPad && !playersRef.current.some((p) => p.kind === "pad")) toast("Este jogo precisa de um comando PS4/PS5/Xbox ligado à TV", "#ffb84d", <Gamepad2 className="size-[2.2vh]" />)
    sfx.select()
    setTimeout(() => location.assign(it.url!), 700)
  }

  // ================================================================ loja
  function navStore(ps: Press[]) {
    const u = ui.current
    const st = u.st
    const list = storeList(st.cat)
    const COLS = gridCols(4)
    for (const p of ps) {
      if (st.zone === "detail") {
        if (p.b) {
          st.zone = "grid"
          st.detail = null
          sfx.back()
          bump()
        }
        if (p.a && st.detail) {
          const it = byId(st.detail)!
          activate(it)
        }
        continue
      }
      if (st.zone === "cats") {
        if (p.left || p.right) {
          st.cat = clamp(st.cat + (p.right ? 1 : -1), 0, STORE_CATS.length - 1)
          st.f = 0
          sfx.tick()
          bump()
        }
        if (p.down || p.a) {
          st.zone = "grid"
          sfx.tick()
          bump()
        }
        if (p.b) {
          sfx.back()
          go("home")
        }
        continue
      }
      if (p.left || p.right) {
        st.f = clamp(st.f + (p.right ? 1 : -1), 0, list.length - 1)
        sfx.tick()
        bump()
      }
      if (p.down && st.f + COLS < list.length) {
        st.f += COLS
        sfx.tick()
        bump()
      }
      if (p.up) {
        if (st.f < COLS) st.zone = "cats"
        else st.f -= COLS
        sfx.tick()
        bump()
      }
      if (p.l1 || p.r1) {
        st.cat = clamp(st.cat + (p.r1 ? 1 : -1), 0, STORE_CATS.length - 1)
        st.f = 0
        sfx.tick()
        bump()
      }
      if (p.a && list[st.f]) {
        st.zone = "detail"
        st.detail = list[st.f].id
        sfx.select()
        bump()
      }
      if (p.b) {
        sfx.back()
        go("home")
      }
    }
  }

  /** quantas colunas a grelha tem de facto (depende do tamanho do ecrã) */
  function gridCols(fallback: number) {
    const g = document.querySelector("main .grid")
    if (!g) return fallback
    const n = getComputedStyle(g).gridTemplateColumns.split(" ").filter(Boolean).length
    return n || fallback
  }

  // ================================================================ biblioteca
  function navLibrary(ps: Press[]) {
    const u = ui.current
    const list = library
      .get()
      .map(byId)
      .filter((x): x is Item => !!x)
    const COLS = gridCols(5)
    for (const p of ps) {
      if (p.left || p.right) {
        u.libF = clamp(u.libF + (p.right ? 1 : -1), 0, Math.max(0, list.length - 1))
        sfx.tick()
        bump()
      }
      if (p.down && u.libF + COLS < list.length) {
        u.libF += COLS
        sfx.tick()
        bump()
      }
      if (p.up && u.libF >= COLS) {
        u.libF -= COLS
        sfx.tick()
        bump()
      }
      if (p.a && list[u.libF]) activate(list[u.libF])
      if (p.start && list[u.libF]) openItemMenu({ kind: "item", item: list[u.libF] })
      if (p.d) openStore(0)
      if (p.b) {
        sfx.back()
        go("home")
      }
    }
  }

  // ================================================================ definições
  function wallpaperChoices() {
    const who = me()
    const hasCustom = who ? !!getCustom(who.id) : false
    return WALLPAPERS.filter((w) => w.id !== "custom" || hasCustom)
  }
  function navSettings(ps: Press[]) {
    const u = ui.current
    const se = u.se
    for (const p of ps) {
      if (se.zone === "secs") {
        if (p.up || p.down) {
          se.sec = clamp(se.sec + (p.down ? 1 : -1), 0, SECTIONS.length - 1)
          se.row = 0
          sfx.tick()
          bump()
        }
        if (p.right || p.a) {
          se.zone = "rows"
          sfx.tick()
          bump()
        }
        if (p.b) {
          sfx.back()
          go("home")
        }
        continue
      }
      const rows = SECTIONS[se.sec].rows
      const row = rows[se.row]
      if (p.up || p.down) {
        se.row = clamp(se.row + (p.down ? 1 : -1), 0, rows.length - 1)
        sfx.tick()
        bump()
        continue
      }
      if (p.b || (p.left && (row.kind === "action" || row.kind === "info" || row.kind === "bool"))) {
        se.zone = "secs"
        sfx.back()
        bump()
        continue
      }
      changeRow(row, p.right ? 1 : p.left ? -1 : 0, p.a, p.id)
    }
  }

  function changeRow(row: Row, d: number, a: boolean, by: string) {
    // as opções do controlo parental só mudam com o PIN
    if ((row.id === "pinSettings" || row.id === "pinStore" || row.id === "dailyLimit") && (d || a) && settings.get().pinHash && !pinOk.current)
      return withPin(true, () => bump())
    const u = ui.current
    const cur = settings.get()
    const who = me()
    if (row.kind === "range" && d) {
      setSetting(row.id, clamp((cur[row.id] as number) + d * row.step, row.min, row.max) as never)
      sfx.tick()
    }
    if (row.kind === "bool" && (d || a)) {
      setSetting(row.id, !cur[row.id] as never)
      sfx.tick()
    }
    if (row.kind === "choice" && who && (d || a)) {
      const list = wallpaperChoices()
      const i = Math.max(0, list.findIndex((w) => w.id === who.wallpaper))
      const next = list[(i + (d || 1) + list.length) % list.length]
      updateProfile(who.id, { wallpaper: next.id })
      sfx.tick()
    }
    if (row.kind === "cycle" && d) {
      const n = playersRef.current.length || 1
      u.se.kick = (u.se.kick + d + n) % n
      sfx.tick()
      bump()
    }
    if (row.kind === "cycle" && a) {
      const target = playersRef.current[u.se.kick]
      if (target && target.id !== by) {
        toast(`${target.name} foi desligado`, target.color)
        removePlayer(target.id)
        u.se.kick = 0
        sfx.select()
      } else {
        sfx.no()
        if (target) toast("Não podes desligar o comando que estás a usar", "#ffb84d")
      }
    }
    if (row.kind !== "action" || !a) return
    sfx.select()
    switch (row.id) {
      case "account":
        accountMenu()
        break
      case "storageWhere":
        storageMenu()
        break
      case "importGames":
        importEpicGames()
        break
      case "setPin":
        setParentPin()
        break
      case "editUser":
        if (who) startNewUser(who.id)
        break
      case "switchUser":
        switchUser()
        break
      case "newUser":
        startNewUser(null)
        break
      case "deleteUser":
        u.confirmF = 1
        open("confirm")
        break
      case "pickImage":
        fileInput.current?.click()
        break
      case "pair":
        open("pair")
        break
      case "fullscreen":
        fullscreen()
        break
      case "bluetooth":
        openBluetooth()
        break
      case "pcPlay":
        nav("/pc")
        break
      case "pcHost":
        toggleHost()
        break
      case "pcNewPin":
        newHostPin()
        break
      case "pcPad":
        setupHostPad()
        break
      case "clearCache":
        clearCache()
        break
      case "manageGames":
        u.libF = 0
        go("library")
        break
      case "install":
        doInstall()
        break
      case "reset":
        resetSettings()
        toast("Definições repostas")
        break
      case "off":
        if (isNativeApp()) quitApp()
        else nav("/")
        break
    }
  }

  async function openBluetooth() {
    if (await openBluetoothSettings()) return toast("Emparelha o comando e depois volta à Pilotbox", "#4dabff", <Bluetooth className="size-[2.2vh]" />)
    if (isWindows()) {
      location.href = "ms-settings:bluetooth"
      toast("A abrir o Bluetooth do Windows…", "#4dabff", <Bluetooth className="size-[2.2vh]" />)
    } else if (isAndroid()) toast("No Android: Definições → Dispositivos ligados → Sincronizar novo dispositivo", "#4dabff", <Bluetooth className="size-[2.2vh]" />)
    else if (isIOS()) toast("No iPhone/iPad: Definições → Bluetooth", "#4dabff", <Bluetooth className="size-[2.2vh]" />)
    else toast("Abre as definições de Bluetooth deste aparelho e emparelha o comando", "#4dabff", <Bluetooth className="size-[2.2vh]" />)
  }
  async function doInstall() {
    if (isNativeApp()) return toast("Já estás na app da Pilotbox", "#19e3b1")
    if (installed.get()) return toast("A Pilotbox já está instalada neste aparelho", "#19e3b1")
    if (canInstall.get()) {
      if (await install()) toast("Pilotbox instalada! Abre-a pelo ícone.", "#19e3b1")
      return
    }
    toast(isIOS() ? "No Safari: Partilhar → Adicionar ao ecrã principal" : "No Chrome/Edge: menu ⋮ → Instalar a Pilotbox", "#ffb84d", <Download className="size-[2.2vh]" />)
  }

  // ---------------------------------------------------------------- armazenamento
  const [storeInfo, setStoreInfo] = useState<StorageInfo | null>(null)
  // ---- versão, erros e Modo Consola
  const [appVer, setAppVer] = useState("")
  const [playingGame, setPlayingGame] = useState<string | null>(null)
  const playingRef = useRef<string | null>(null)
  playingRef.current = playingGame
  useEffect(() => {
    watchErrors()
    const n = window.pilotboxNative
    n?.appVersion?.().then((v) => {
      setAppVer(v)
      setAppVersion(v)
    })
    n?.onGame?.((d) => {
      setPlayingGame(d.playing ? (d.title ?? "um jogo") : null)
      if (!d.playing) {
        ui.current.overlay = ui.current.overlay === "playing" ? null : ui.current.overlay
        loadPcGames()
        bump()
      }
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    window.pilotboxNative?.setConsoleMode?.(cfg.consoleMode)
  }, [cfg.consoleMode])
  const autostartOnce = useRef(true)
  useEffect(() => {
    if (autostartOnce.current) return void (autostartOnce.current = false)
    window.pilotboxNative?.setAutostart?.(cfg.autostart)
  }, [cfg.autostart])
  async function storageMenu() {
    const b = storageBridge()
    if (!b) {
      sfx.no()
      return toast("Escolher o disco dos jogos só existe na Pilotbox para Windows (atualiza a app)", "#ffb84d")
    }
    const info = await b.info()
    setStoreInfo(info)
    const opts = info.drives.map((d) => ({ id: d.root, label: `${d.label} · ${fmtBytes(d.free)} livres${d.hasPilotbox ? " · tem jogos da Pilotbox" : ""}${info.path.startsWith(d.root) ? " ✓" : ""}` }))
    openMenu("Onde guardar os jogos", `Agora: ${info.path}`, [...opts, { id: "pick", label: "Escolher outra pasta…" }], async (id) => {
      let where = id
      if (id === "pick") {
        const p = await b.pick()
        if (!p) return
        where = p
      }
      toast("A preparar o armazenamento…", "#4dabff", <HardDrive className="size-[2.2vh]" />)
      const res = await b.set(where)
      if (!res.ok) return toast(res.error ?? "Não consegui usar esse disco", "#ff5d5d")
      sfx.join()
      toast(res.found ? `Armazenamento: ${res.path} · encontrei ${res.found} jogo(s) da Pilotbox!` : `Os jogos novos vão para ${res.path}`, "#19e3b1", <Check className="size-[2.2vh]" />)
      loadPcGames()
      loadEpic()
      setStoreInfo(await b.info())
      // jogos que ficaram no sítio antigo
      const outside = epicRef.current.games.filter((g) => g.installed).length
      if (outside)
        openMenu("Mover os jogos?", "Queres passar os jogos que já instalaste para o armazenamento novo? Pode demorar.", [{ id: "move", label: "Mover os jogos agora" }], async () => {
          toast("A mover os jogos… não desligues a Pilotbox", "#4dabff")
          const n = await b.move()
          toast(`${n} jogo(s) movido(s)`, "#19e3b1")
          loadPcGames()
          loadEpic()
          setStoreInfo(await b.info())
        })
    })
  }
  async function loadStorage() {
    storageBridge()
      ?.info()
      .then(setStoreInfo)
      .catch(() => {})
    const est = (await navigator.storage?.estimate?.().catch(() => null)) as (StorageEstimate & { usageDetails?: Record<string, number> }) | null
    let local = 0
    let wp = 0
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)!
        const n = (k.length + (localStorage.getItem(k)?.length ?? 0)) * 2
        if (k.startsWith("playbox:wp:")) wp += n
        else local += n
      }
    } catch {}
    const games = library
      .get()
      .map(byId)
      .filter((x): x is Item => !!x && x.kind === "game")
      .reduce((t, it) => t + parseSize(it.size), 0)
    const cache = est?.usageDetails?.caches ?? Math.max(0, (est?.usage ?? 0) - local - wp)
    const disk = await window.pilotboxNative?.disk?.().catch(() => undefined)
    const pc = pcRef.current.reduce((t, g) => t + (g.size ?? 0), 0)
    setStorage({
      used: games + cache + local + wp + pc,
      quota: est?.quota ?? 0,
      disk,
      parts: [
        { label: "Jogos", bytes: games + pc, color: "#19e3b1" },
        { label: "Imagens de fundo", bytes: wp, color: "#c77dff" },
        { label: "Utilizadores e definições", bytes: local, color: "#4dabff" },
        { label: "Ficheiros temporários", bytes: cache, color: "#ffb84d" },
      ],
    })
  }
  async function clearCache() {
    try {
      for (const k of await caches.keys()) await caches.delete(k)
      toast("Ficheiros temporários apagados", "#19e3b1")
    } catch {
      toast("Não foi possível limpar", "#ff5d5d")
    }
    loadStorage()
  }
  useEffect(() => {
    if (ui.current.screen === "settings" && SECTIONS[ui.current.se.sec].name === "Armazenamento") loadStorage()
  }, [ui.current.screen, ui.current.se.sec]) // eslint-disable-line react-hooks/exhaustive-deps

  async function onPickFile(f: File | undefined) {
    const who = me()
    if (!f || !who) return
    try {
      const data = await shrinkImage(f)
      if (setCustom(who.id, data)) {
        toast("Imagem de fundo atualizada", "#19e3b1")
        if (who.uid) account.saveWallpaper(who.id, data)
      }
      else toast("A imagem é grande demais para guardar", "#ff5d5d")
    } catch {
      toast("Não consegui abrir essa imagem", "#ff5d5d")
    }
  }

  // ================================================================ sobreposições
  function navQuick(ps: Press[]) {
    const u = ui.current
    for (const p of ps) {
      if (p.left || p.right) {
        u.quickF = clamp(u.quickF + (p.right ? 1 : -1), 0, QUICK.length - 1)
        sfx.tick()
        bump()
      }
      if (p.b) {
        u.overlay = null
        sfx.back()
        bump()
      }
      if (p.a) quickAction(QUICK[u.quickF].id)
    }
  }
  function quickAction(id: (typeof QUICK)[number]["id"]) {
    const u = ui.current
    u.overlay = null
    sfx.select()
    if (id === "home") go("home")
    if (id === "library") {
      u.libF = 0
      go("library")
    }
    if (id === "store") openStore(0)
    if (id === "pair") open("pair")
    if (id === "users") switchUser()
    if (id === "friends") openFriends()
    if (id === "captures") openCaptures()
    if (id === "trophies") openTrophies()
    if (id === "voice") openVoice()
    if (id === "mypc") nav("/pc")
    if (id === "settings") openSettings()
    if (id === "off") (isNativeApp() ? quitApp() : nav("/"))
    bump()
  }
  function navPair(ps: Press[]) {
    for (const p of ps) {
      if (p.b || p.a) {
        ui.current.overlay = ui.current.screen === "game" ? "pause" : null
        sfx.back()
        bump()
      }
    }
  }
  const itemOpts = (it: Item) => [
    it.kind === "game" ? "Jogar" : it.kind === "cloud" ? "Jogar na nuvem (dentro da box)" : "Abrir",
    "Ver na loja",
    it.kind === "game" ? "Desinstalar" : "Remover do início",
    ...(isLauncher(it) ? [`Instalar ${it.title} no PC (para descarregar jogos)`] : []),
    ...(it.kind === "cloud" && pcVersion(it.id) ? ["Jogar a versão instalada no PC"] : []),
    "Cancelar",
  ]
  function navItemMenu(ps: Press[]) {
    const u = ui.current
    const m = u.itemMenu
    const it = byId(m.id)
    if (!it) return open(null)
    const opts = itemOpts(it)
    for (const p of ps) {
      if (p.up || p.down) {
        m.f = (m.f + (p.down ? 1 : opts.length - 1)) % opts.length
        sfx.tick()
        bump()
      }
      if (p.b || p.start) {
        u.overlay = null
        sfx.back()
        bump()
      }
      if (p.a) itemChoose(m.f)
    }
  }
  function itemChoose(f: number) {
    const u = ui.current
    const it = byId(u.itemMenu.id)
    u.overlay = null
    if (!it) return
    if (f === 0) activate(it)
    if (f === 3 && isLauncher(it)) installLauncherOnPc(it)
    if (f === 3 && it.kind === "cloud" && pcVersion(it.id)) playPc(pcVersion(it.id)!)
    if (f === 1) {
      openStore(0)
      u.st.zone = "detail"
      u.st.detail = it.id
    }
    if (f === 2) {
      removeFromLibrary(it.id)
      u.rowF = [clamp(u.rowF[0], 0, homeTiles(0).length - 1), clamp(u.rowF[1], 0, homeTiles(1).length - 1)]
      u.libF = 0
      sfx.select()
      toast(`${it.title} ${it.kind === "game" ? "desinstalado" : "removido"}`)
    }
    bump()
  }
  function navConfirm(ps: Press[]) {
    const u = ui.current
    for (const p of ps) {
      if (p.left || p.right || p.up || p.down) {
        u.confirmF = 1 - u.confirmF
        sfx.tick()
        bump()
      }
      if (p.b) {
        u.overlay = null
        bump()
      }
      if (p.a) confirmChoose(u.confirmF)
    }
  }
  function confirmChoose(f: number) {
    const u = ui.current
    u.overlay = null
    if (f === 0) {
      const who = me()
      if (who) {
        deleteProfile(who.id)
        toast(`${who.name} foi eliminado`)
        u.userF = 0
        go("users")
      }
    }
    bump()
  }

  // ================================================================ jogo
  function navLobby(ps: Press[]) {
    const teams = (GAMES[ui.current.gameId] ?? GAMES.futebol).teams
    for (const p of ps) {
      if (teams && (p.left || p.right)) {
        sfx.tick()
        setPlayers((l) => l.map((x) => (x.id === p.id ? { ...x, team: p.left ? 0 : 1 } : x)))
      }
      if (p.c) open("pair")
      if (p.d) {
        sfx.select()
        open("online")
      }
      if (p.b) {
        if (mm.current.state !== "idle") {
          stopMatchmaking()
          toast("Procura cancelada")
          continue
        }
        sfx.back()
        go("home")
      }
      if (p.a || p.start) startGame()
    }
  }
  // ---- partida rápida online: encontra um adversário sozinho (como no GOALS)
  const mm = useRef<{ state: "idle" | "searching" | "waiting"; unsub?: () => void; timer?: ReturnType<typeof setTimeout> }>({ state: "idle" })
  async function quickMatch() {
    if (mm.current.state !== "idle") return
    const { fbReady } = await import("@/lib/fb")
    const fbx = await fbReady()
    if (!fbx) return toast("Sem ligação ao servidor", "#ff5d5d")
    const { db, f } = fbx
    const gid = ui.current.gameId
    mm.current.state = "searching"
    ui.current.overlay = null
    toast("À procura de um adversário…", "#4dabff", <Globe className="size-[2.2vh]" />)
    bump()
    try {
      const qs = await f.getDocs(f.query(f.collection(db, "queue"), f.where("game", "==", gid), f.limit(15)))
      const now = Date.now()
      const open = qs.docs.filter((d) => !d.data().taken && now - (d.data().at ?? 0) < 60_000 && d.id !== host.code)
      for (const d of open) {
        const got = await f
          .runTransaction(db, async (t) => {
            const fresh = await t.get(d.ref)
            if (!fresh.exists() || fresh.data().taken) return false
            t.update(d.ref, { taken: true, by: host.code })
            return true
          })
          .catch(() => false)
        if (got) {
          mm.current.state = "idle"
          toast(`Adversário encontrado: ${d.data().name}!`, "#19e3b1")
          return joinOnline(d.id)
        }
      }
      // ninguém à espera: fico eu na fila e espero que alguém entre na minha box
      const ref = f.doc(db, "queue", host.code)
      await f.setDoc(ref, { game: gid, name: me()?.name ?? "Jogador", at: Date.now(), taken: false })
      mm.current.state = "waiting"
      mm.current.unsub = f.onSnapshot(ref, (snap) => {
        if (snap.data()?.taken) toast("Adversário a entrar na tua box…", "#4dabff")
      })
      mm.current.timer = setTimeout(() => {
        if (mm.current.state === "waiting") {
          stopMatchmaking()
          toast("Ninguém apareceu desta vez · tenta outra vez daqui a pouco", "#ffb84d")
        }
      }, 60_000)
      bump()
    } catch {
      mm.current.state = "idle"
      toast("Não consegui procurar adversário", "#ff5d5d")
      report("matchmaking", "falhou")
    }
  }
  async function stopMatchmaking() {
    const m = mm.current
    m.unsub?.()
    if (m.timer) clearTimeout(m.timer)
    const was = m.state
    mm.current = { state: "idle" }
    if (was === "waiting") {
      const { fbReady } = await import("@/lib/fb")
      const fbx = await fbReady()
      fbx?.f.deleteDoc(fbx.f.doc(fbx.db, "queue", host.code)).catch(() => {})
    }
    bump()
  }
  function navOnlineMenu(ps: Press[]) {
    for (const p of ps) {
      if (p.c) quickMatch()
      if (p.a) openKeyboard("join")
      if (p.b || p.d) {
        ui.current.overlay = null
        sfx.back()
        bump()
      }
    }
  }
  function navEnd(ps: Press[]) {
    for (const p of ps) {
      if (p.a || p.start) startGame()
      if (p.b) {
        sfx.back()
        go("home")
      }
    }
  }
  function navPause(ps: Press[]) {
    const u = ui.current
    for (const p of ps) {
      if (p.up || p.down) {
        u.pauseF = (u.pauseF + (p.down ? 1 : PAUSE.length - 1)) % PAUSE.length
        sfx.tick()
        bump()
      }
      if (p.b || p.start || p.home) {
        u.overlay = null
        bump()
      }
      if (p.a) pauseChoose(u.pauseF)
    }
  }
  function pauseChoose(f: number) {
    const u = ui.current
    sfx.select()
    if (f === 0) u.overlay = null
    else if (f === 1) startGame()
    else if (f === 2) u.overlay = "pair"
    else go("home")
    bump()
  }

  async function startGame() {
    const list = playersRef.current
    if (!list.length) {
      toast("Liga pelo menos um comando para jogar", "#ffb84d", <Gamepad2 className="size-[2.2vh]" />)
      sfx.no()
      return
    }
    if (ui.current.busy) return
    ui.current.busy = true
    const info = GAMES[ui.current.gameId] ?? GAMES.futebol
    const mod = await info.load().finally(() => (ui.current.busy = false))
    gidRef.current++
    game.current = mod.create(
      list.map((p) => ({ id: p.id, name: p.name, team: p.team, color: p.color })),
      settings.get().minutes,
    )
    sfx.select()
    go("game")
  }

  function runGame(dt: number) {
    const g = game.current
    if (!g) return
    const framePads = new Map<string, Pad>()
    for (const [id, p] of pads.current) framePads.set(id, dz(p))
    // toques rápidos não se perdem entre frames (cada botão por si: ✕ remate, □ passe, △ carrinho)
    for (const [id, l] of latch.current) {
      const cur = framePads.get(id) ?? EMPTY_PAD
      framePads.set(id, { ...cur, a: cur.a || l.has("a"), c: cur.c || l.has("c"), d: cur.d || l.has("d") })
    }
    latch.current.clear()
    const ev = g.update(dt, framePads)
    if (ev.sound) playSound(ev.sound)
    // troféus (para o utilizador da box)
    const gid = ui.current.gameId
    if (ev.sound === "goal" && gid === "futebol") trophy({ stat: "goals" })
    if (ev.sound === "boom" && gid === "tanques") trophy({ stat: "booms" })
    if (ev.sound === "lap" && gid === "corrida") trophy({ stat: "laps" })
    if (ev.end) {
      trophy({ stat: "games" })
      trophy({ stat: `played-${gid}` })
      if (playersRef.current.length >= 4) trophy({ unlock: "party-4" })
      if (playersRef.current.some((p) => p.kind === "online")) trophy({ unlock: "online" })
    }
    if (ev.buzz && settings.get().vibrate)
      for (const b of ev.buzz) {
        remotes.current.get(b.id)?.send({ t: "buzz", ms: b.ms })
        // comandos PS/Xbox ligados à box também tremem
        const gi = /^gp(\d+)$/.exec(b.id)
        if (gi) {
          const gp = navigator.getGamepads?.()[+gi[1]] as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, o: object) => Promise<unknown> } }) | null
          const strong = b.ms >= 250 ? 1 : b.ms >= 60 ? 0.6 : 0.25
          gp?.vibrationActuator?.playEffect?.("dual-rumble", { duration: Math.min(b.ms, 800), strongMagnitude: strong, weakMagnitude: Math.min(1, strong + 0.3) }).catch(() => {})
        }
      }
    if (ev.end) setTimeout(() => go("end"), 900)
  }
  function playSound(snd: NonNullable<BoxGame["lastSound"]>) {
    ;({ kick: sfx.kick, goal: sfx.goal, whistle: sfx.whistle, hit: sfx.hit, boom: sfx.boom, shoot: sfx.shoot, lap: sfx.lap })[snd]?.()
  }

  function drawGame(now: number, which?: BoxGame | null) {
    const g = which ?? game.current
    const c = canvas.current
    if (!g || !c) return
    const dpr = window.devicePixelRatio || 1
    const w = c.clientWidth
    const h = c.clientHeight
    if (c.width !== Math.round(w * dpr)) {
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
    }
    const ctx = c.getContext("2d")!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.draw(ctx, w, h, now / 1000)
  }

  // a grelha anda sozinha para mostrar o que está escolhido
  const focusKey = `${ui.current.screen}-${ui.current.st.f}-${ui.current.st.cat}-${ui.current.libF}-${ui.current.se.row}-${ui.current.se.sec}-${ui.current.ap.f}-${ui.current.yt.f}-${ui.current.yt.zone}`
  useEffect(() => {
    document.querySelector('[data-focus="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" })
  }, [focusKey])

  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {}))

  // ================================================================ desenho
  const u = ui.current
  const who = users.find((p) => p.id === meId) ?? null
  const time = new Date().toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })
  const libItems = lib.map(byId).filter((x): x is Item => !!x)

  const toastsEl = (
    <div className="pointer-events-none fixed right-[3vw] top-[11vh] z-50 flex flex-col items-end gap-[1vh]">
      {vstate.code && u.screen !== "voice" && (
        <div className="flex items-center gap-[1vh] rounded-full bg-[#1b1c26]/95 px-[1.6vh] py-[0.8vh] text-[1.7vh] font-bold shadow-2xl ring-1 ring-white/10">
          {vstate.muted ? <MicOff className="size-[2vh] text-[#ff5d5d]" /> : <Mic className="size-[2vh] text-mint" />}
          {vstate.members.map((m) => (
            <span key={m.id} className={`rounded-full transition-all ${m.speaking ? "ring-[0.3vh] ring-mint" : ""}`}>
              <Avatar i={m.avatar} size={2.6} />
            </span>
          ))}
        </div>
      )}
      {toasts.map((t) => (
        <div key={t.id} className="console-toast flex items-center gap-[1.4vh] rounded-[1.6vh] bg-[#1b1c26]/95 px-[2vh] py-[1.4vh] text-[2vh] font-semibold shadow-2xl ring-1 ring-white/10 backdrop-blur">
          <span className="grid size-[3.6vh] place-items-center rounded-full text-black" style={{ background: t.color }}>
            {t.icon ?? <Check className="size-[2.2vh]" />}
          </span>
          {t.text}
        </div>
      ))}
    </div>
  )

  const fileEl = (
    <input
      ref={fileInput}
      type="file"
      accept="image/*"
      className="hidden"
      onChange={(e) => {
        onPickFile(e.target.files?.[0])
        e.target.value = ""
      }}
    />
  )

  // ---- imagem de fundo
  const focusedTile = u.screen === "home" ? homeTiles()[clamp(u.rowF[u.tab], 0, homeTiles().length - 1)] : undefined
  const wpId = who?.wallpaper ?? "aurora"
  const customUrl = who && wpId === "custom" ? customs[who.id] ?? getCustom(who.id) : ""
  const gameArt = wpId === "game" && focusedTile?.kind === "item" ? focusedTile.item : null
  const wpUrl = wpId === "custom" ? customUrl : WALLPAPERS.find((w) => w.id === wpId)?.url || "/wallpapers/aurora.svg"
  const background = (
    <div className="pointer-events-none absolute inset-0">
      {wpId === "game" && focusedTile?.kind === "pc" ? (
        <div key={focusedTile.game.id} className="console-fade absolute inset-0">
          <PcArt g={focusedTile.game} big />
        </div>
      ) : gameArt ? (
        <div key={gameArt.id} className="console-fade absolute inset-0">
          <ItemArt it={gameArt} big />
        </div>
      ) : (
        <div key={wpUrl} className="console-fade absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url("${wpUrl || "/wallpapers/aurora.svg"}")` }} />
      )}
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(5,6,10,.85)_0%,rgba(5,6,10,.35)_55%,rgba(5,6,10,.15)_100%)]" />
      <div className="absolute inset-0 bg-[linear-gradient(0deg,rgba(5,6,10,.9)_0%,transparent_45%)]" />
    </div>
  )

  const status = (
    <div className="ml-auto flex items-center gap-[1.6vh] text-[2vh]">
      {dl && (
        <span className="flex items-center gap-[0.8vh] rounded-full bg-white/10 px-[1.4vh] py-[0.6vh] text-[1.7vh] font-semibold">
          <Download className="size-[2vh] text-mint" /> {byId(dl.id)?.title} {Math.round(dl.p * 100)}%
        </span>
      )}
      <span className="flex items-center gap-[0.6vh]" title="Comandos ligados">
        {players.map((p) => (
          <span key={p.id} className="grid size-[3.4vh] place-items-center rounded-full text-black" style={{ background: p.color }} title={`${p.name} · ${p.label}`}>
            {p.kind === "phone" ? <Smartphone className="size-[1.9vh]" /> : p.kind === "pad" ? <Gamepad2 className="size-[1.9vh]" /> : p.kind === "online" ? <Globe className="size-[1.9vh]" /> : <Keyboard className="size-[1.9vh]" />}
          </span>
        ))}
      </span>
      <button onClick={() => open("pair")} className="flex items-center gap-[0.6vh] rounded-full bg-white/10 px-[1.4vh] py-[0.6vh] font-logo text-[1.7vh] tracking-[.12em] text-mint">
        <Smartphone className="size-[1.9vh]" /> {host.code}
      </button>
      {net === "error" ? <WifiOff className="size-[2.4vh] text-red-300" /> : <Wifi className={`size-[2.4vh] ${net === "ready" ? "text-white/80" : "animate-pulse text-white/40"}`} />}
      {who && <Avatar i={who.avatar} size={4} />}
      <span className="font-semibold tabular-nums">{time}</span>
    </div>
  )

  const overlays = (
    <>
      {u.overlay === "pair" && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-black/75 backdrop-blur-md" onClick={() => open(u.screen === "game" ? "pause" : null)}>
          <div className="grid w-[min(92vw,150vh)] grid-cols-[auto_1fr] gap-[5vh] rounded-[3vh] bg-[#14151d] p-[5vh]" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-col items-center text-center">
              <p className="mb-[2vh] flex items-center gap-[1vh] text-[2.6vh] font-extrabold">
                <Smartphone className="size-[3vh]" /> Telemóvel
              </p>
              <div className="rounded-[2vh] bg-white p-[1.4vh]">{qr ? <img src={qr} alt="QR" className="size-[32vh]" /> : <div className="size-[32vh]" />}</div>
              <p className="mt-[2vh] text-[1.9vh] text-white/60">Lê o QR, ou abre {location.host}/c</p>
              <p className="font-logo text-[6vh] tracking-[.18em] text-mint">{host.code}</p>
            </div>
            <div className="flex min-w-0 flex-col">
              <p className="mb-[2vh] flex items-center gap-[1vh] text-[2.6vh] font-extrabold">
                <Gamepad2 className="size-[3vh]" /> Comando PS4, PS5 ou Xbox
              </p>
              <div className="space-y-[1.6vh] text-[1.9vh] leading-relaxed text-white/75">
                <p className="flex gap-[1.4vh]">
                  <Cable className="mt-[0.3vh] size-[2.6vh] shrink-0 text-mint" />
                  <span>
                    <b className="text-white">Por cabo:</b> liga o comando por USB a este aparelho e carrega em qualquer botão. Fica logo ligado.
                  </span>
                </p>
                <p className="flex gap-[1.4vh]">
                  <Bluetooth className="mt-[0.3vh] size-[2.6vh] shrink-0 text-mint" />
                  <span>
                    <b className="text-white">Por Bluetooth:</b> põe o comando em modo de emparelhar e liga-o nas definições de Bluetooth deste aparelho (TV, PC ou portátil). Depois carrega num botão e a Pilotbox apanha-o sozinha.
                  </span>
                </p>
                <div className="grid grid-cols-3 gap-[1vh] text-[1.6vh]">
                  <span className="rounded-[1.2vh] bg-white/5 p-[1.2vh]">
                    <b className="block text-white">PS4</b>SHARE + PS até a luz piscar
                  </span>
                  <span className="rounded-[1.2vh] bg-white/5 p-[1.2vh]">
                    <b className="block text-white">PS5</b>CREATE + PS até a luz piscar
                  </span>
                  <span className="rounded-[1.2vh] bg-white/5 p-[1.2vh]">
                    <b className="block text-white">Xbox</b>botão de emparelhar até o X piscar
                  </span>
                </div>
              </div>
              <button onClick={openBluetooth} className="mt-[2vh] flex w-fit items-center gap-[1vh] rounded-full bg-white/10 px-[2vh] py-[1vh] text-[1.8vh] font-bold">
                <Bluetooth className="size-[2.2vh]" /> Abrir as definições de Bluetooth
              </button>
              <p className="mb-[1vh] mt-[3vh] text-[2vh] font-bold">Ligados agora ({players.length}/8)</p>
              <div className="flex flex-wrap gap-[1vh]">
                {players.length === 0 && <span className="animate-pulse text-[1.8vh] text-white/50">À espera de um comando…</span>}
                {players.map((p) => (
                  <span key={p.id} className="flex items-center gap-[1vh] rounded-full bg-white/10 py-[0.5vh] pl-[0.5vh] pr-[1.6vh] text-[1.8vh] font-semibold">
                    <span className="grid size-[3.2vh] place-items-center rounded-full text-[1.6vh] font-black text-black" style={{ background: p.color }}>
                      {p.slot + 1}
                    </span>
                    {p.name}
                    <span className="text-white/50">· {p.label}</span>
                  </span>
                ))}
              </div>
              <div className="mt-auto pt-[3vh]">
                <Hints items={[["a", "Fechar"]]} />
              </div>
            </div>
          </div>
        </div>
      )}

      {u.overlay === "quick" && (
        <div className="fixed inset-0 z-40 flex flex-col justify-end bg-black/50" onClick={() => open(null)}>
          <div className="console-toast bg-[#14151d]/95 px-[4vw] pb-[4vh] pt-[3vh] backdrop-blur-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-[2vh] flex items-center gap-[1.6vh]">
              {who && <Avatar i={who.avatar} size={5} />}
              <div>
                <p className="text-[2.4vh] font-extrabold">{who?.name}</p>
                <p className="text-[1.6vh] text-white/55">
                  {players.length} comando{players.length === 1 ? "" : "s"} ligado{players.length === 1 ? "" : "s"} · {time}
                </p>
              </div>
            </div>
            <div className="flex gap-[1.4vh]">
              {QUICK.map((q, i) => (
                <button key={q.id} onClick={() => quickAction(q.id)} className={`flex w-[13vh] flex-col items-center gap-[1vh] rounded-[2vh] py-[2vh] text-[1.7vh] font-semibold transition-all ${u.quickF === i ? "scale-105 bg-white text-black" : "bg-white/[.07] text-white/80"}`}>
                  <span className="[&>svg]:size-[3.6vh]">{q.icon}</span>
                  {q.label}
                </button>
              ))}
            </div>
            <div className="mt-[2.4vh]">
              <Hints items={[["a", "Escolher"], ["b", "Fechar"]]} />
            </div>
          </div>
        </div>
      )}

      {u.overlay === "item" &&
        (() => {
          const it = byId(u.itemMenu.id)
          if (!it) return null
          return (
            <div className="fixed inset-0 z-40 grid place-items-center bg-black/70 backdrop-blur-sm" onClick={() => open(null)}>
              <div className="w-[44vh] rounded-[2.4vh] bg-[#16171f] p-[3vh]" onClick={(e) => e.stopPropagation()}>
                <p className="mb-[2vh] text-center text-[2.8vh] font-extrabold">
                  {it.icon} {it.title}
                </p>
                {itemOpts(it).map((label, i) => (
                  <button key={label} onClick={() => itemChoose(i)} className={`mb-[1vh] block w-full rounded-[1.4vh] px-[2vh] py-[1.5vh] text-left text-[2.1vh] font-bold ${u.itemMenu.f === i ? "bg-white text-black" : "bg-white/5"}`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )
        })()}

      {u.overlay === "confirm" && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-black/70 backdrop-blur-sm">
          <div className="w-[60vh] rounded-[2.4vh] bg-[#16171f] p-[3.4vh] text-center">
            <p className="text-[3vh] font-extrabold">Eliminar {who?.name}?</p>
            <p className="mt-[1vh] text-[1.9vh] text-white/60">O utilizador e a imagem de fundo dele saem desta consola. Os jogos instalados ficam.</p>
            <div className="mt-[3vh] grid grid-cols-2 gap-[1.4vh]">
              {["Eliminar", "Cancelar"].map((l, i) => (
                <button key={l} onClick={() => confirmChoose(i)} className={`rounded-[1.4vh] py-[1.6vh] text-[2.2vh] font-bold ${u.confirmF === i ? (i === 0 ? "bg-red-400 text-black" : "bg-white text-black") : "bg-white/5"}`}>
                  {l}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {u.overlay === "menu" && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-black/75 backdrop-blur-md" onClick={() => menuPick()}>
          <div className="w-[min(90vw,64vh)] rounded-[2.4vh] bg-[#16171f] p-[3.2vh]" onClick={(e) => e.stopPropagation()}>
            <p className="text-[2.8vh] font-extrabold">{u.menu.title}</p>
            {u.menu.sub && <p className="mb-[2.4vh] mt-[0.8vh] text-[1.8vh] text-white/60">{u.menu.sub}</p>}
            {u.menu.opts.map((o, i) => (
              <button key={o.id} onClick={() => menuPick(o.id)} className={`mb-[1vh] block w-full rounded-[1.4vh] px-[2vh] py-[1.5vh] text-left text-[2.1vh] font-bold ${u.menu.f === i ? "bg-white text-black" : "bg-white/5"}`}>
                {o.label}
              </button>
            ))}
            <div className="mt-[1.6vh]">
              <Hints items={[["a", "Escolher"], ["b", "Voltar"]]} />
            </div>
          </div>
        </div>
      )}

      {u.overlay === "playing" && (
        <div className="fixed inset-0 z-40 flex items-end bg-black/60 backdrop-blur-md">
          <div className="console-toast w-full bg-[#14151d]/95 px-[5vw] pb-[5vh] pt-[3.4vh]">
            <p className="flex items-center gap-[1.2vh] text-[1.8vh] font-bold uppercase tracking-[.18em] text-mint">
              <Gamepad2 className="size-[2.4vh]" /> A jogar agora
            </p>
            <p className="mt-[0.6vh] text-[4vh] font-black">{playingGame}</p>
            <div className="mt-[2.4vh] flex flex-wrap gap-[1.4vh]">
              {PLAY_OPTS.map((l, i) => (
                <button key={l} onClick={() => playChoose(i)} className={`rounded-full px-[3vh] py-[1.5vh] text-[2.1vh] font-bold ${u.playF === i ? "bg-white text-black" : "bg-white/10"}`}>
                  {l}
                </button>
              ))}
            </div>
            <div className="mt-[2.2vh]">
              <Hints items={[["a", "Escolher"], ["b", "Voltar ao jogo"]]} />
            </div>
          </div>
        </div>
      )}

      {u.overlay === "fmenu" &&
        (() => {
          const f = fl.find((x) => x.id === u.fmenu.id)
          if (!f) return null
          return (
            <div className="fixed inset-0 z-40 grid place-items-center bg-black/70 backdrop-blur-sm" onClick={() => open(null)}>
              <div className="w-[50vh] rounded-[2.4vh] bg-[#16171f] p-[3vh]" onClick={(e) => e.stopPropagation()}>
                <div className="mb-[2vh] flex items-center gap-[1.6vh]">
                  <Avatar i={f.avatar} size={6} />
                  <div>
                    <p className="text-[2.6vh] font-extrabold">{f.name}</p>
                    <p className={`text-[1.7vh] ${social.isOnline(f.presence) ? "text-[#19e3b1]" : "text-white/50"}`}>{social.lastSeen(f.presence)}</p>
                  </div>
                </div>
                {friendOpts(f.id).map((o, i) => (
                  <button
                    key={o.id}
                    onClick={() => friendChoose(o.id)}
                    className={`mb-[1vh] block w-full rounded-[1.4vh] px-[2vh] py-[1.5vh] text-left text-[2.1vh] font-bold ${u.fmenu.f === i ? (o.id === "remove" ? "bg-red-400 text-black" : "bg-white text-black") : "bg-white/5"}`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          )
        })()}

      {u.overlay === "invite" && u.invite && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-black/75 backdrop-blur-md">
          <div className="console-toast w-[60vh] rounded-[3vh] bg-[#16171f] p-[3.4vh] text-center">
            <div className="mx-auto w-fit">
              <Avatar i={u.invite.avatar} size={9} ring />
            </div>
            <p className="mt-[2vh] text-[3vh] font-extrabold">{u.invite.name} convidou-te</p>
            <p className="mt-[0.6vh] text-[2vh] text-white/60">
              {u.invite.game === "voice" ? (
                <>para uma <b className="text-white">conversa de voz</b></>
              ) : (
                <>
                  para jogar <b className="text-white">{u.invite.gameTitle}</b> na box dele
                </>
              )}
            </p>
            <div className="mt-[3vh] grid grid-cols-2 gap-[1.4vh]">
              {["Entrar", "Agora não"].map((l, i) => (
                <button
                  key={l}
                  onClick={() => {
                    if (i === 0) acceptInvite(u.invite!)
                    else {
                      u.overlay = null
                      bump()
                    }
                  }}
                  className={`rounded-[1.4vh] py-[1.6vh] text-[2.2vh] font-bold ${u.inviteF === i ? (i === 0 ? "bg-mint text-black" : "bg-white text-black") : "bg-white/5"}`}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {u.overlay === "online" && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-black/75 backdrop-blur-md" onClick={() => open(null)}>
          <div className="grid w-[min(92vw,140vh)] grid-cols-2 gap-[3vh] rounded-[3vh] bg-[#14151d] p-[4vh]" onClick={(e) => e.stopPropagation()}>
            <p className="col-span-2 flex items-center gap-[1.2vh] text-[3.2vh] font-extrabold">
              <Globe className="size-[3.6vh] text-[#4dabff]" /> Jogar online
            </p>
            <div className="rounded-[2vh] bg-white/[.05] p-[3vh]">
              <p className="text-[2.2vh] font-bold">Convidar um amigo</p>
              <p className="mt-[1vh] text-[1.8vh] text-white/60">Diz-lhe este código. Na box dele, ele abre um jogo, carrega em △ e escreve-o.</p>
              <p className="mt-[2vh] font-logo text-[7vh] tracking-[.18em] text-mint">{host.code}</p>
              <p className="text-[1.6vh] text-white/45">{boxes.current.size ? `Ligado: ${[...boxes.current.values()].join(", ")}` : "Ainda ninguém se ligou"}</p>
            </div>
            <button onClick={() => openKeyboard("join")} className="rounded-[2vh] bg-white p-[3vh] text-left text-black ring-[0.5vh] ring-white/30">
              <p className="text-[2.2vh] font-extrabold">Entrar na box de um amigo</p>
              <p className="mt-[1vh] text-[1.8vh] text-black/60">Escreve o código que aparece na TV dele. Os teus comandos passam a jogar no jogo dele.</p>
              <p className="mt-[2vh] inline-flex items-center gap-[1vh] rounded-full bg-black px-[2.4vh] py-[1.2vh] text-[2vh] font-bold text-white">
                <G k="a" /> Escrever código
              </p>
            </button>
            <button onClick={() => quickMatch()} className="col-span-2 flex items-center justify-between rounded-[2vh] bg-mint p-[2.6vh] text-left text-black">
              <span>
                <span className="block text-[2.4vh] font-extrabold">Partida rápida online</span>
                <span className="block text-[1.8vh] text-black/60">A Pilotbox encontra um adversário de qualquer lado e o jogo começa sozinho.</span>
              </span>
              <span className="inline-flex items-center gap-[1vh] rounded-full bg-black px-[2.4vh] py-[1.2vh] text-[2vh] font-bold text-white">
                <G k="c" /> Procurar
              </span>
            </button>
            <div className="col-span-2">
              <Hints items={[["c", "Partida rápida"], ["a", "Entrar na box de um amigo"], ["b", "Fechar"]]} />
            </div>
          </div>
        </div>
      )}
      {u.overlay === "keyboard" && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-black/80 backdrop-blur-md">
          <div className="flex flex-col items-center">
            <p className="mb-[2vh] text-[3vh] font-extrabold">{u.kb.title || KB_TITLE[u.kb.purpose]}</p>
            {(u.kb.purpose === "handle" || u.kb.purpose === "add") && <p className="-mt-[1vh] mb-[2vh] text-[1.8vh] text-white/55">3 a 16 letras, números ou _ · é assim que os amigos te encontram</p>}
            <div className="mb-[2.4vh] flex h-[8vh] w-[80vh] items-center rounded-[1.6vh] bg-white/10 px-[2.4vh] text-[3.4vh] font-bold">
              {u.kb.purpose === "join" ? <Globe className="mr-[1vh] size-[3.4vh]" /> : u.kb.purpose === "yt" ? "🔍\u00a0" : <Users className="mr-[1vh] size-[3.4vh]" />}
              {u.kb.text ? (u.kb.purpose === "join" ? u.kb.text.toUpperCase() : u.kb.purpose === "password" ? "•".repeat(u.kb.text.length) : u.kb.text) : <span className="text-white/35">{u.kb.purpose === "join" ? "Ex.: AB12C" : u.kb.purpose === "yt" ? "Escreve aqui…" : u.kb.purpose === "email" ? "o.teu@email.com" : u.kb.purpose === "password" ? "pelo menos 6 caracteres" : "ex.: helder_gaia"}</span>}
              <span className="ml-[0.3vh] h-[4.6vh] w-[0.4vh] animate-pulse bg-mint" />
            </div>
            <div className="rounded-[2vh] bg-white/[.06] p-[1.6vh]">
              {kbRows(u.kb.purpose).map((r, ri) => (
                <div key={r} className="mb-[0.8vh] flex gap-[0.8vh]">
                  {[...r].map((ch, ci) => {
                    const k = ri * 10 + ci
                    return (
                      <button
                        key={ch}
                        onClick={() => {
                          u.kb.key = k
                          u.kb.text += u.kb.caps ? ch.toUpperCase() : ch
                          syncTyping()
                          bump()
                        }}
                        className={`grid size-[7vh] place-items-center rounded-[1.2vh] text-[2.8vh] font-bold ${u.kb.key === k ? "bg-white text-black" : "bg-white/10"}`}
                      >
                        {u.kb.caps ? ch.toUpperCase() : ch}
                      </button>
                    )
                  })}
                </div>
              ))}
              <div className="flex gap-[0.8vh]">
                {["Aa", "Espaço", "Apagar", u.kb.purpose === "join" ? "Entrar" : u.kb.purpose === "handle" ? "Criar" : u.kb.purpose === "add" ? "Enviar" : u.kb.purpose === "email" || u.kb.purpose === "password" ? "Seguinte" : "Pesquisar"].map((s2, i) => (
                  <button
                    key={s2}
                    onClick={() => {
                      if (i === 0) u.kb.caps = !u.kb.caps
                      if (i === 1) u.kb.text += " "
                      if (i === 2) u.kb.text = u.kb.text.slice(0, -1)
                      if (i === 3) return kbDone()
                      syncTyping()
                      bump()
                    }}
                    className={`h-[7vh] rounded-[1.2vh] text-[2.2vh] font-bold ${i === 1 ? "flex-[2]" : "flex-1"} ${u.kb.key === 40 + i ? "bg-white text-black" : i === 3 ? "bg-mint/80 text-black" : "bg-white/10"}`}
                  >
                    {s2}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-[2.4vh]">
              <Hints items={[["a", "Escrever"], ["c", "Apagar"], ["d", "Espaço"], ["start", u.kb.purpose === "email" || u.kb.purpose === "password" ? "Seguinte" : "Pesquisar"], ["b", "Cancelar"]]} />
            </div>
            <p className="mt-[1.2vh] flex items-center gap-[1vh] text-[1.7vh] text-white/55">
              <Smartphone className="size-[2vh]" /> Mais rápido: escreve no telemóvel que está ligado como comando.
            </p>
          </div>
        </div>
      )}
      {u.saver && (
        <div className="fixed inset-0 z-50 bg-black">
          <div className="console-saver absolute flex flex-col items-center">
            <img src="/logo.svg" alt="" className="size-[10vh] opacity-80" />
            <p className="mt-2 text-[6vh] font-light tabular-nums text-white/70">{time}</p>
          </div>
        </div>
      )}
      {toastsEl}
      {fileEl}
    </>
  )

  // ------------------------------------------------------------------ arranque
  if (u.screen === "boot")
    return (
      <div className="fixed inset-0 grid place-items-center bg-black text-white">
        <div className="console-boot flex flex-col items-center">
          <img src="/logo.svg" alt="" className="mb-[3vh] size-[16vh]" />
          <p className="font-logo text-[5vh] uppercase leading-none">
            Pilot<span className="text-mint">box</span>
          </p>
        </div>
      </div>
    )

  // ------------------------------------------------------------------ jogo
  if (u.screen === "game")
    return (
      <div className="fixed inset-0 bg-black text-white">
        <canvas ref={canvas} className="h-full w-full" />
        {u.overlay === "pause" && (
          <div className="absolute inset-0 grid place-items-center bg-black/70 backdrop-blur-sm">
            <div className="w-[52vh] rounded-[2.4vh] bg-[#16171f] p-[3vh]">
              <p className="mb-[2vh] text-center text-[3.4vh] font-extrabold">Pausa</p>
              {PAUSE.map((label, i) => (
                <button key={label} onClick={() => pauseChoose(i)} className={`mb-[1vh] block w-full rounded-[1.4vh] px-[2vh] py-[1.6vh] text-left text-[2.4vh] font-bold ${u.pauseF === i ? "bg-white text-black" : "bg-white/5"}`}>
                  {label}
                </button>
              ))}
              <div className="mt-[1.6vh] flex justify-center">
                <Hints items={[["a", "Escolher"], ["b", "Continuar"]]} />
              </div>
            </div>
          </div>
        )}
        {overlays}
      </div>
    )

  // ------------------------------------------------------------------ quem está a jogar?
  if (u.screen === "users") {
    const list = users
    return (
      <div className="fixed inset-0 overflow-hidden bg-[#07080c] text-white">
        <div className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-50" style={{ backgroundImage: "url(/wallpapers/aurora.svg)" }} />
        <div className="pointer-events-none absolute inset-0 bg-black/50" />
        <div className="relative flex h-full flex-col items-center justify-center">
          <p className="mb-[1vh] font-logo text-[2.4vh] uppercase tracking-[.2em] text-white/60">
            Pilot<span className="text-mint">box</span>
          </p>
          <p className="mb-[7vh] text-[4.6vh] font-extrabold">{list.length ? "Quem está a jogar?" : "Bem-vindo! Cria o teu utilizador."}</p>
          <div className="flex items-end gap-[4vh]">
            {[...list, null].map((p, i) => {
              const on = u.userF === i
              return (
                <button
                  key={p?.id ?? "add"}
                  onClick={() => {
                    u.userF = i
                    pickUser(i)
                  }}
                  className={`flex w-[20vh] flex-col items-center gap-[2vh] transition-all duration-200 ${on ? "" : "opacity-55"}`}
                >
                  {p ? (
                    <span className={`transition-transform duration-200 ${on ? "scale-110" : ""}`}>
                      <Avatar i={p.avatar} size={17} ring={on} />
                    </span>
                  ) : (
                    <span className={`grid size-[17vh] place-items-center rounded-full border-[0.4vh] border-dashed border-white/40 text-[7vh] font-light transition-transform duration-200 ${on ? "scale-110 border-solid border-white bg-white/10" : ""}`}>+</span>
                  )}
                  <span className={`text-[2.4vh] font-bold ${on ? "" : "text-white/70"}`}>{p ? p.name : "Adicionar utilizador"}</span>
                </button>
              )
            })}
          </div>
          <div className="absolute bottom-[5vh] left-[4vw] right-[4vw] flex items-end justify-between">
            <Hints items={[["a", "Entrar"], ["c", "Ligar comandos"], ...(who ? ([["b", "Voltar"]] as [keyof typeof GLYPH, string][]) : [])]} />
            <button onClick={() => open("pair")} className="flex items-center gap-[2vh] rounded-[2vh] bg-white/[.07] p-[1.4vh] pr-[2.4vh] text-left backdrop-blur">
              {qr && <img src={qr} alt="" className="size-[10vh] rounded-[1vh]" />}
              <span>
                <span className="block text-[1.7vh] text-white/60">Usa o telemóvel como comando</span>
                <span className="font-logo text-[3.6vh] tracking-[.16em] text-mint">{host.code}</span>
                <span className="block text-[1.5vh] text-white/50">
                  {players.length ? `${players.length} comando${players.length > 1 ? "s" : ""} ligado${players.length > 1 ? "s" : ""}` : "ou liga um comando PS4/PS5/Xbox"}
                </span>
              </span>
            </button>
          </div>
        </div>
        {overlays}
      </div>
    )
  }

  // ------------------------------------------------------------------ novo utilizador / editar
  if (u.screen === "signup") {
    const su = u.su
    const fields = SU_FIELDS[su.mode]
    const on = (k: string) => fields[su.f] === k
    const row = (k: string, label: string, value: ReactNode, placeholder: string) => (
      <button
        key={k}
        onClick={() => {
          su.f = fields.indexOf(k as never)
          suEdit(k)
          bump()
        }}
        className={`flex w-full items-center gap-[2vh] rounded-[1.6vh] px-[2.4vh] py-[1.5vh] text-left transition-all ${on(k) ? "bg-white text-black" : "bg-white/[.07]"}`}
      >
        <span className={`w-[24vh] shrink-0 text-[1.8vh] font-semibold ${on(k) ? "text-black/60" : "text-white/55"}`}>{label}</span>
        <span className="truncate text-[2.2vh] font-bold">{value || <span className={on(k) ? "text-black/35" : "text-white/30"}>{placeholder}</span>}</span>
      </button>
    )
    const check = (k: string, label: ReactNode, v: boolean) => (
      <button
        key={k}
        onClick={() => {
          su.f = fields.indexOf(k as never)
          if (k === "terms") su.terms = !su.terms
          else su.remember = !su.remember
          bump()
        }}
        className={`flex w-full items-center gap-[1.6vh] rounded-[1.6vh] px-[2.4vh] py-[1.3vh] text-left text-[1.9vh] ${on(k) ? "bg-white text-black" : "bg-white/[.04]"}`}
      >
        <span className={`grid size-[3vh] shrink-0 place-items-center rounded-[0.7vh] border-[0.3vh] ${v ? "border-mint bg-mint text-black" : on(k) ? "border-black/40" : "border-white/40"}`}>{v && <Check className="size-[2.2vh]" />}</span>
        {label}
      </button>
    )
    return (
      <div className="fixed inset-0 overflow-hidden bg-[#07080c] text-white">
        <div className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-30" style={{ backgroundImage: "url(/wallpapers/aurora.svg)" }} />
        <div className="relative mx-auto flex h-full max-w-[96vh] flex-col justify-center px-[3vh]">
          <p className="flex items-center gap-[1.4vh] text-[1.9vh] font-bold uppercase tracking-[.2em] text-mint">
            <img src="/logo.svg" alt="" className="size-[3.4vh]" /> Conta Pilotbox
          </p>
          <p className="mt-[1vh] text-[4.4vh] font-black leading-tight">{su.mode === "up" ? "Criar a tua conta" : "Entrar na tua conta"}</p>
          <p className="mb-[2.6vh] mt-[0.6vh] text-[1.9vh] text-white/60">{su.mode === "up" ? "Uma conta para todas as boxes: o mesmo nome, avatar, ID online e amigos em qualquer aparelho." : "Entra com o e-mail e a palavra-passe da tua conta Pilotbox."}</p>
          <div className="flex flex-col gap-[1vh]">
            {su.mode === "up" && (
              <div className={`flex items-center gap-[2vh] rounded-[1.6vh] px-[2.4vh] py-[1vh] ${on("avatar") ? "bg-white/15 ring-[0.4vh] ring-white" : "bg-white/[.07]"}`}>
                <span className="w-[24vh] text-[1.8vh] font-semibold text-white/55">Avatar</span>
                <span className="text-[2.4vh] text-white/50">◀</span>
                <Avatar i={su.avatar} size={6} />
                <span className="text-[2.4vh] text-white/50">▶</span>
              </div>
            )}
            {su.mode === "up" && row("name", "Nome", su.name, "Como te chamas")}
            {row("email", "E-mail", su.email, "o.teu@email.com")}
            {row("pw", "Palavra-passe", su.pw && "•".repeat(su.pw.length), su.mode === "up" ? "8+ caracteres, letras e números" : "A tua palavra-passe")}
            {su.mode === "up" && row("pw2", "Confirmar palavra-passe", su.pw2 && "•".repeat(su.pw2.length), "Escreve outra vez")}
            {su.mode === "up" && row("handle", "ID online (opcional)", su.handle, "ex.: helder_gaia")}
            {su.mode === "up" &&
              check(
                "terms",
                <span>
                  Li e aceito os <b>Termos</b> e a <b>Política de Privacidade</b> da Pilotbox <span className="opacity-60">(pilotbox.pages.dev/termos)</span>
                </span>,
                su.terms,
              )}
            {check("remember", "Manter sessão iniciada neste aparelho", su.remember)}
            <button
              onClick={() => suSubmit()}
              className={`mt-[1vh] rounded-full py-[1.8vh] text-[2.4vh] font-extrabold transition-all ${on("submit") ? "scale-[1.02] bg-mint text-black" : "bg-white/15"} ${su.busy ? "animate-pulse" : ""}`}
            >
              {su.busy ? "Um momento…" : su.mode === "up" ? "Criar conta" : "Entrar"}
            </button>
            {su.mode === "in" && (
              <button onClick={() => accountReset(su.email)} className={`rounded-full py-[1.2vh] text-[1.9vh] font-semibold ${on("forgot") ? "bg-white text-black" : "text-white/60"}`}>
                Esqueci-me da palavra-passe
              </button>
            )}
            {su.err && <p className="mt-[0.6vh] rounded-[1.2vh] bg-[#ff5d5d]/15 px-[2vh] py-[1.2vh] text-[1.9vh] font-semibold text-[#ff8a8a]">{su.err}</p>}
          </div>
          <div className="mt-[2.4vh]">
            <Hints items={[["a", "Escrever / escolher"], ["start", su.mode === "up" ? "Criar conta" : "Entrar"], ["b", "Voltar"]]} />
          </div>
        </div>
        {overlays}
      </div>
    )
  }

  if (u.screen === "verify") {
    const su = u.su
    return (
      <div className="fixed inset-0 overflow-hidden bg-[#07080c] text-white">
        <div className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-30" style={{ backgroundImage: "url(/wallpapers/aurora.svg)" }} />
        <div className="relative mx-auto flex h-full max-w-[90vh] flex-col items-center justify-center px-[3vh] text-center">
          <div className="grid size-[14vh] place-items-center rounded-full bg-mint/15 text-[7vh]">✉️</div>
          <p className="mt-[3vh] text-[4.4vh] font-black">Confirma o teu e-mail</p>
          <p className="mt-[1.2vh] text-[2.1vh] text-white/70">
            Enviámos um e-mail para <b className="text-white">{su.email}</b>. Abre-o e carrega no link para ativar a conta. Se não o vires, procura no Spam.
          </p>
          <div className="mt-[4vh] flex flex-wrap justify-center gap-[1.4vh]">
            {["Já confirmei", "Reenviar e-mail", "Fazer isto mais tarde"].map((l, i) => (
              <button
                key={l}
                onClick={() => {
                  su.f = i
                  navVerify([{ a: true } as Press])
                }}
                className={`rounded-full px-[3.4vh] py-[1.6vh] text-[2.1vh] font-bold ${su.f === i ? (i === 0 ? "bg-mint text-black" : "bg-white text-black") : "bg-white/10"}`}
              >
                {l}
              </button>
            ))}
          </div>
          <div className="mt-[3vh]">
            <Hints items={[["a", "Escolher"]]} />
          </div>
        </div>
        {overlays}
      </div>
    )
  }

  if (u.screen === "newuser") {
    const nu = u.nu
    const shown = (ch: string) => (nu.caps || nu.name === "" || nu.name.endsWith(" ") ? ch.toUpperCase() : ch)
    return (
      <div className="fixed inset-0 overflow-hidden bg-[#07080c] text-white">
        <div className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-40" style={{ backgroundImage: "url(/wallpapers/aurora.svg)" }} />
        <div className="relative flex h-full flex-col items-center justify-center">
          <p className="mb-[3vh] text-[3.6vh] font-extrabold">{nu.editId ? "Editar utilizador" : nu.makeAccount ? "Criar conta Pilotbox · nome e avatar" : "Novo utilizador"}</p>
          <div className={`mb-[3vh] flex items-center gap-[2vh] rounded-full p-[1vh] ${nu.zone === 0 ? "bg-white/10 ring-[0.4vh] ring-white" : ""}`}>
            <span className="px-[1vh] text-[3vh] text-white/50">◀</span>
            {[-2, -1, 0, 1, 2].map((d) => {
              const i = (nu.avatar + d + AVATARS.length) % AVATARS.length
              return (
                <button
                  key={d}
                  onClick={() => {
                    nu.avatar = i
                    nu.zone = 0
                    bump()
                  }}
                  className={`transition-all ${d === 0 ? "" : "opacity-40"}`}
                >
                  <Avatar i={i} size={d === 0 ? 13 : 8} />
                </button>
              )
            })}
            <span className="px-[1vh] text-[3vh] text-white/50">▶</span>
          </div>
          <div className="mb-[3vh] flex h-[8vh] w-[70vh] items-center rounded-[1.6vh] bg-white/10 px-[2.4vh] text-[4vh] font-bold">
            {nu.name || <span className="text-white/35">Escreve o teu nome</span>}
            <span className="ml-[0.3vh] h-[5vh] w-[0.4vh] animate-pulse bg-mint" />
          </div>
          <div className={`rounded-[2vh] p-[1.6vh] ${nu.zone === 1 ? "bg-white/[.06]" : "opacity-60"}`}>
            {KB_ROWS.map((r, ri) => (
              <div key={r} className="mb-[0.8vh] flex gap-[0.8vh]">
                {[...r].map((ch, ci) => {
                  const k = ri * 10 + ci
                  return (
                    <button
                      key={ch}
                      onClick={() => {
                        nu.zone = 1
                        nu.key = k
                        typeKey(k)
                      }}
                      className={`grid size-[7vh] place-items-center rounded-[1.2vh] text-[2.8vh] font-bold ${nu.zone === 1 && nu.key === k ? "bg-white text-black" : "bg-white/10"}`}
                    >
                      {shown(ch)}
                    </button>
                  )
                })}
              </div>
            ))}
            <div className="flex gap-[0.8vh]">
              {KB_SPECIAL.map((s, i) => {
                const k = 40 + i
                return (
                  <button
                    key={s}
                    onClick={() => {
                      nu.zone = 1
                      nu.key = k
                      typeKey(k)
                    }}
                    className={`h-[7vh] rounded-[1.2vh] text-[2.2vh] font-bold ${i === 1 ? "flex-[2]" : "flex-1"} ${nu.zone === 1 && nu.key === k ? "bg-white text-black" : i === 3 ? "bg-mint/80 text-black" : "bg-white/10"} ${i === 0 && nu.caps ? "ring-[0.3vh] ring-mint" : ""}`}
                  >
                    {s}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="mt-[3vh]">
            <Hints items={[["a", "Escrever"], ["c", "Apagar"], ["d", "Espaço"], ["start", "Concluir"], ["b", "Voltar"]]} />
          </div>
          <p className="mt-[1.4vh] text-[1.6vh] text-white/45">Também podes escrever com um teclado ligado à TV.</p>
        </div>
        {overlays}
      </div>
    )
  }

  // ------------------------------------------------------------------ ecrãs com barra de topo
  const scale = cfg.scale / 100
  let content: ReactNode = null
  let hints: [keyof typeof GLYPH, string][] = []
  let header: ReactNode = null

  if (u.screen === "home") {
    const tiles = homeTiles(0)
    const f = clamp(u.rowF[0], 0, tiles.length - 1)
    const t = tiles[f]
    const apps = homeTiles(1)
    const af = clamp(u.rowF[1], 0, apps.length - 1)
    const inApps = u.zone === "apps"
    header = (
      <div className="flex items-center gap-[3vh]">
        {TOP.slice(0, 1).map((name, i) => (
          <button
            key={name}
            onClick={() => {
              u.tab = i
              u.topF = i
              u.zone = "row"
              bump()
            }}
            className={`rounded-full px-[2vh] py-[0.8vh] text-[2.6vh] font-bold transition-colors ${u.zone === "top" && u.topF === i ? "bg-white text-black" : u.tab === i ? "text-white" : "text-white/50"}`}
          >
            {name}
          </button>
        ))}
        <button onClick={openFriends} className={`relative grid size-[5vh] place-items-center rounded-full ${u.zone === "top" && u.topF === 2 ? "bg-white text-black" : "text-white/70"}`} title="Amigos">
          <Users className="size-[3vh]" />
          {onlineCount > 0 && <span className="absolute -right-[0.4vh] -top-[0.4vh] grid size-[2.4vh] place-items-center rounded-full bg-mint text-[1.4vh] font-black text-black">{onlineCount}</span>}
          {pendingIn > 0 && <span className="absolute -bottom-[0.4vh] -right-[0.4vh] size-[1.6vh] rounded-full bg-[#ff5d5d] ring-[0.3vh] ring-[#07080c]" />}
        </button>
        <button onClick={openNotifs} className={`relative grid size-[5vh] place-items-center rounded-full ${u.zone === "top" && u.topF === 3 ? "bg-white text-black" : "text-white/70"}`} title="Notificações">
          <Bell className="size-[3vh]" />
          {notifNew > 0 && <span className="absolute -right-[0.4vh] -top-[0.4vh] grid size-[2.4vh] place-items-center rounded-full bg-[#ff5d5d] text-[1.4vh] font-black text-white">{notifNew}</span>}
        </button>
        <button onClick={openSettings} className={`grid size-[5vh] place-items-center rounded-full ${u.zone === "top" && u.topF === 4 ? "bg-white text-black" : "text-white/70"}`} title="Definições">
          <Settings2 className="size-[3vh]" />
        </button>
        <button onClick={openProfile} className={`rounded-full ${u.zone === "top" && u.topF === 5 ? "ring-[0.4vh] ring-white" : ""}`} title="O meu perfil">
          <span className="flex items-center gap-[1vh] rounded-full bg-white/10 py-[0.4vh] pl-[0.4vh] pr-[1.6vh] text-[1.9vh] font-semibold">
            {who && <Avatar i={who.avatar} size={3.6} />}
            {who?.name}
          </span>
        </button>
      </div>
    )
    const tileLabel = (x: Tile) => (x.kind === "item" ? x.item.title : x.kind === "pc" ? x.game.title : x.kind === "store" ? "Pilotbox Store" : x.kind === "library" ? "Biblioteca de jogos" : "Todas as apps")
    const step = 13.5 // vh por cartão
    content = (
      <>
        <div className="relative h-[20vh]">
          <div className="absolute left-0 top-[2vh] flex items-center gap-[2vh] transition-transform duration-300 ease-out" style={{ transform: `translateX(-${Math.max(0, f - 1) * step}vh)` }}>
            {tiles.map((x, i) => {
              const on = i === f
              const lit = on && u.zone !== "top"
              return (
                <div key={x.kind === "item" ? x.item.id : x.kind === "pc" ? x.game.id : x.kind} className="flex items-center gap-[2.4vh]">
                  <button
                    onClick={() => {
                      if (u.rowF[0] === i && u.zone === "row") activateTile(x)
                      u.rowF[0] = i
                      u.zone = "row"
                      bump()
                    }}
                    className={`relative shrink-0 overflow-hidden rounded-[2vh] shadow-2xl transition-all duration-200 ${on ? "size-[16vh]" : "size-[11.5vh] opacity-85"} ${lit && u.zone === "row" ? "ring-[0.5vh] ring-white ring-offset-[0.5vh] ring-offset-transparent" : ""}`}
                  >
                    {x.kind === "item" ? <ItemArt it={x.item} /> : x.kind === "pc" ? <PcArt g={x.game} /> : <SpecialArt t={x.kind} />}
                    {x.kind === "item" && dl?.id === x.item.id && (
                      <span className="absolute inset-x-0 bottom-0 h-[0.8vh] bg-black/50">
                        <span className="block h-full bg-mint" style={{ width: `${dl.p * 100}%` }} />
                      </span>
                    )}
                  </button>
                  {on && <span className="max-w-[30vh] whitespace-nowrap text-[2.8vh] font-bold drop-shadow-lg">{tileLabel(x)}</span>}
                </div>
              )
            })}
          </div>
        </div>

        {t && (
          <div key={tileLabel(t)} className="console-fade mt-[8vh] max-w-[80vh]" style={{ filter: inApps ? "brightness(.35)" : "none", transition: "filter .3s" }}>
            {t.kind === "item" ? (
              <>
                <p className="flex items-center gap-[1vh] text-[1.8vh] font-semibold uppercase tracking-wider text-white/60">
                  {t.item.kind === "game" ? "Jogo Pilotbox" : t.item.kind === "cloud" ? (
                    <>
                      <Cloud className="size-[2vh]" /> Na nuvem
                    </>
                  ) : (
                    "Aplicação"
                  )}
                  <span>· {t.item.players}</span>
                </p>
                <p className="mt-[1vh] text-[8vh] font-black leading-[0.95] drop-shadow-2xl">{t.item.title}</p>
                <p className="mt-[2vh] max-w-[70vh] text-[2.1vh] leading-relaxed text-white/80">{t.item.desc}</p>
              </>
            ) : t.kind === "pc" ? (
              <>
                <p className="flex items-center gap-[1vh] text-[1.8vh] font-semibold uppercase tracking-wider text-white/60">
                  <Gamepad2 className="size-[2vh]" /> Instalado neste PC
                </p>
                <p className="mt-[1vh] text-[8vh] font-black leading-[0.95] drop-shadow-2xl">{t.game.title}</p>
                <p className="mt-[2vh] max-w-[70vh] text-[2.1vh] leading-relaxed text-white/80">Quando saíres do jogo, voltas à Pilotbox.</p>
              </>
            ) : (
              <>
                <p className="text-[8vh] font-black leading-[0.95]">{tileLabel(t)}</p>
                <p className="mt-[2vh] text-[2.1vh] text-white/80">
                  {t.kind === "store" ? "Descobre e descarrega jogos, jogos na nuvem como o Fortnite, e apps." : t.kind === "library" ? `Tens ${libItems.length} jogo${libItems.length === 1 ? "" : "s"} e app${libItems.length === 1 ? "" : "s"} instalados.` : "Encontra mais apps de vídeo e música na loja."}
                </p>
              </>
            )}
            <div className="mt-[4vh] flex items-center gap-[1.6vh]">
              <button onClick={() => activateTile(t)} className={`rounded-full px-[5vh] py-[1.8vh] text-[2.6vh] font-extrabold transition-all ${u.zone === "hero" && u.heroF === 0 ? "scale-105 bg-white text-black ring-[0.4vh] ring-white/40 ring-offset-[0.4vh] ring-offset-transparent" : "bg-white/15"}`}>
                {t.kind === "item" ? actionLabel(t.item, true, dl?.id === t.item.id) : t.kind === "pc" ? "Jogar" : "Abrir"}
              </button>
              {t.kind === "item" && (
                <button onClick={() => openItemMenu(t)} className={`grid size-[7vh] place-items-center rounded-full text-[3vh] font-black transition-all ${u.zone === "hero" && u.heroF === 1 ? "bg-white text-black" : "bg-white/15"}`}>
                  ⋯
                </button>
              )}
            </div>
            {t.kind === "item" && t.item.needsPad && (
              <p className="mt-[2vh] flex items-center gap-[1vh] text-[1.8vh] text-white/60">
                <Gamepad2 className="size-[2.2vh]" /> Precisa de um comando PS4/PS5/Xbox ligado à TV
              </p>
            )}
          </div>
        )}

        {playingGame && (
          <button onClick={() => window.pilotboxNative?.backToGame?.()} className="fixed right-[6vh] top-[11vh] z-10 flex items-center gap-[1.2vh] rounded-full bg-mint px-[2.4vh] py-[1.2vh] text-[1.9vh] font-extrabold text-black shadow-2xl">
            <Gamepad2 className="size-[2.4vh]" /> A jogar {playingGame} · voltar ao jogo
          </button>
        )}
        {/* prateleira das apps: puxa para baixo e aparecem */}
        <div className={`fixed inset-x-0 bottom-0 z-10 px-[6vh] pb-[9vh] pt-[5vh] transition-all duration-300 ease-out ${inApps ? "translate-y-0 bg-gradient-to-t from-black/90 via-black/70 to-transparent" : "translate-y-[16vh]"}`}>
          <p className={`mb-[1.6vh] text-[2.2vh] font-bold ${inApps ? "text-white" : "text-white/60"}`}>{inApps ? "Aplicações" : "▾ Aplicações"}</p>
          <div className={`flex items-end gap-[2vh] transition-opacity duration-300 ${inApps ? "opacity-100" : "opacity-0"}`}>
            {apps.map((x, i) => {
              const on = inApps && i === af
              return (
                <button
                  key={x.kind === "item" ? x.item.id : x.kind}
                  onClick={() => {
                    if (inApps && u.rowF[1] === i) activateTile(x)
                    u.rowF[1] = i
                    u.zone = "apps"
                    bump()
                  }}
                  className="flex flex-col items-center gap-[1vh]"
                >
                  <span className={`relative block overflow-hidden rounded-[1.8vh] shadow-xl transition-all duration-200 ${on ? "h-[12vh] w-[21vh] ring-[0.5vh] ring-white" : "h-[9vh] w-[16vh] opacity-80"}`}>
                    {x.kind === "item" ? <ItemArt it={x.item} /> : x.kind === "pc" ? null : <SpecialArt t={x.kind} />}
                  </span>
                  <span className={`text-[1.8vh] font-semibold ${on ? "text-white" : "text-white/55"}`}>{x.kind === "item" ? x.item.title : "Mais apps"}</span>
                </button>
              )
            })}
          </div>
        </div>
      </>
    )
    hints =
      u.zone === "top"
        ? [
            ["a", "Escolher"],
            ["c", "Ligar comandos"],
          ]
        : inApps
          ? [
              ["a", "Abrir"],
              ["start", "Opções"],
              ["b", "Voltar aos jogos"],
            ]
          : [
            ["a", t?.kind === "item" ? actionLabel(t.item, true, false) : t?.kind === "pc" ? "Jogar" : "Abrir"],
            ["start", "Opções"],
            ["c", "Ligar comandos"],
            ["home", "Centro de controlo"],
          ]
  }

  if (u.screen === "store") {
    const st = u.st
    const list = storeList(st.cat)
    header = (
      <div className="flex min-w-0 items-center gap-[2vh]">
        <span className="flex shrink-0 items-center gap-[1.2vh] whitespace-nowrap text-[2.8vh] font-extrabold">
          <span className="grid size-[5vh] place-items-center rounded-[1.2vh] bg-gradient-to-br from-mint to-[#0c6d8f]">
            <ShoppingBag className="size-[3vh]" />
          </span>
          Pilotbox Store
        </span>
        <div className="flex min-w-0 max-w-[62vw] items-center gap-[0.6vh] overflow-x-auto [scrollbar-width:none]">
        {st.zone !== "detail" &&
          STORE_CATS.map((c, i) => (
            <button
              key={c}
              ref={st.cat === i ? (el) => el?.scrollIntoView({ inline: "nearest", block: "nearest" }) : undefined}
              onClick={() => {
                st.cat = i
                st.f = 0
                bump()
              }}
              className={`shrink-0 whitespace-nowrap rounded-full px-[1.8vh] py-[0.7vh] text-[2vh] font-bold ${st.cat === i ? (st.zone === "cats" ? "bg-white text-black" : "bg-white/15") : "text-white/55"}`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
    )
    if (st.zone === "detail" && st.detail) {
      const it = byId(st.detail)!
      const have = lib.includes(it.id)
      const downloading = dl?.id === it.id
      content = (
        <div className="console-fade grid h-full grid-cols-[1fr_auto] gap-[5vh] pt-[2vh]">
          <div className="flex min-w-0 flex-col">
            <p className="text-[1.9vh] font-semibold uppercase tracking-wider text-white/60">{it.sub}</p>
            <p className="mt-[1vh] text-[8vh] font-black leading-[0.95]">{it.title}</p>
            <p className="mt-[2.4vh] max-w-[75vh] text-[2.2vh] leading-relaxed text-white/80">{it.desc}</p>
            <div className="mt-[3vh] flex flex-wrap gap-[1.4vh] text-[1.8vh] text-white/70">
              <span className="rounded-full bg-white/10 px-[1.6vh] py-[0.6vh]">
                <Users className="mr-[0.6vh] inline size-[2vh]" />
                {it.players}
              </span>
              <span className="rounded-full bg-white/10 px-[1.6vh] py-[0.6vh]">{it.kind === "game" ? `Tamanho: ${it.size}` : it.kind === "cloud" ? "Joga sem instalar" : it.kind === "pc" ? "Descarrega e joga" : "Aplicação"}</span>
              <span className="rounded-full bg-white/10 px-[1.6vh] py-[0.6vh]">Grátis</span>
              {it.needsPad && (
                <span className="rounded-full bg-white/10 px-[1.6vh] py-[0.6vh]">
                  <Gamepad2 className="mr-[0.6vh] inline size-[2vh]" />
                  Precisa de comando PS/Xbox
                </span>
              )}
            </div>
            <div className="mt-[5vh] flex items-center gap-[2vh]">
              <button onClick={() => activate(it)} className={`relative overflow-hidden rounded-full px-[6vh] py-[2vh] text-[2.8vh] font-extrabold ${!it.ready ? "bg-white/10 text-white/50" : "bg-white text-black"}`}>
                {downloading && <span className="absolute inset-y-0 left-0 bg-mint/60" style={{ width: `${dl!.p * 100}%` }} />}
                <span className="relative">
                  {it.pc ? pcLabel(it) : downloading ? `A descarregar ${Math.round(dl!.p * 100)}%` : have && it.kind === "game" ? "Jogar" : actionLabel(it, have, false)}
                </span>
              </button>
              {have && <span className="flex items-center gap-[0.8vh] text-[2vh] text-mint">
                <Check className="size-[2.4vh]" /> {it.kind === "game" ? "Instalado" : "No teu início"}
              </span>}
            </div>
          </div>
          <div className="relative aspect-[3/4] h-[60vh] overflow-hidden rounded-[3vh] shadow-2xl">
            <ItemArt it={it} />
          </div>
        </div>
      )
      hints = [
        ["a", it.pc ? pcLabel(it) : it.ready ? (have && it.kind === "game" ? "Jogar" : actionLabel(it, have, downloading)) : "Brevemente"],
        ["b", "Voltar"],
      ]
    } else {
      content = (
        <div className="grid h-full grid-cols-[repeat(auto-fill,minmax(min(30vh,40vw),1fr))] content-start gap-[2.4vh] overflow-y-auto px-[1.4vh] pb-[4vh] pt-[1.4vh] [scrollbar-width:none]">
          {list.map((it, i) => {
            const on = st.zone === "grid" && st.f === i
            const have = lib.includes(it.id)
            return (
              <button
                key={it.id}
                data-focus={on ? "true" : undefined}
                onClick={() => {
                  st.f = i
                  st.zone = "detail"
                  st.detail = it.id
                  bump()
                }}
                className={`text-left transition-all duration-150 ${on ? "scale-[1.04]" : "opacity-85"}`}
              >
                <span className={`relative block aspect-[16/10] overflow-hidden rounded-[2vh] ${on ? "ring-[0.5vh] ring-white" : ""}`}>
                  <ItemArt it={it} />
                  <span className="absolute left-[1.2vh] top-[1.2vh] flex gap-[0.6vh]">
                    {isAppItem(it) && <span className="rounded-full bg-black/45 px-[1vh] py-[0.3vh] text-[1.4vh] font-bold">App</span>}
                    {it.pc && (pcState(it).installed || it.pc.owned) && <span className="rounded-full bg-black/45 px-[1vh] py-[0.3vh] text-[1.4vh] font-bold">{pcState(it).installed ? "✓ Instalado" : "Teu"}</span>}
                    {have && <span className="rounded-full bg-black/45 px-[1vh] py-[0.3vh] text-[1.4vh] font-bold">✓ {it.kind === "game" ? "Instalado" : "Adicionado"}</span>}
                    {!it.ready && <span className="rounded-full bg-black/45 px-[1vh] py-[0.3vh] text-[1.4vh] font-bold">Brevemente</span>}
                  </span>
                  {dl?.id === it.id && (
                    <span className="absolute inset-x-0 bottom-0 h-[0.8vh] bg-black/50">
                      <span className="block h-full bg-mint" style={{ width: `${dl.p * 100}%` }} />
                    </span>
                  )}
                </span>
                <span className="mt-[1vh] block text-[2.2vh] font-bold">{it.title}</span>
                <span className="block text-[1.6vh] text-white/55">{it.pc ? (pcState(it).p !== undefined ? pcLabel(it) : it.pc.owned ? "Na tua conta" : "Grátis") : it.ready ? (it.kind === "game" ? `Grátis · ${it.size}` : "Grátis") : "Brevemente"}</span>
              </button>
            )
          })}
        </div>
      )
      hints = [
        ["a", "Ver"],
        ["b", "Sair da loja"],
      ]
    }
  }

  if (u.screen === "library") {
    header = (
      <span className="flex items-center gap-[1.2vh] text-[2.8vh] font-extrabold">
        <Library className="size-[3.4vh]" /> Biblioteca de jogos
      </span>
    )
    content = libItems.length ? (
      <div className="grid h-full grid-cols-[repeat(auto-fill,minmax(min(22vh,30vw),1fr))] content-start gap-[2.4vh] overflow-y-auto px-[1.4vh] pb-[4vh] pt-[1.4vh] [scrollbar-width:none]">
        {libItems.map((it, i) => {
          const on = u.libF === i
          return (
            <button
              key={it.id}
              data-focus={on ? "true" : undefined}
              onClick={() => {
                u.libF = i
                activate(it)
              }}
              className={`text-left transition-all ${on ? "scale-[1.05]" : "opacity-80"}`}
            >
              <span className={`relative block aspect-square overflow-hidden rounded-[2vh] ${on ? "ring-[0.5vh] ring-white" : ""}`}>
                <ItemArt it={it} />
              </span>
              <span className="mt-[1vh] block text-[2vh] font-bold">{it.title}</span>
              <span className="block text-[1.5vh] text-white/55">{it.kind === "game" ? "Instalado" : it.kind === "cloud" ? "Na nuvem" : "App"}</span>
            </button>
          )
        })}
      </div>
    ) : (
      <div className="grid h-[50vh] place-items-center text-center text-[2.4vh] text-white/60">A biblioteca está vazia. Carrega em △ para ir à loja.</div>
    )
    hints = [
      ["a", "Jogar / abrir"],
      ["start", "Opções"],
      ["d", "Loja"],
      ["b", "Voltar"],
    ]
  }

  if (u.screen === "settings") {
    const se = u.se
    const sec = SECTIONS[se.sec]
    header = (
      <span className="flex items-center gap-[1.2vh] text-[2.8vh] font-extrabold">
        <Settings2 className="size-[3.4vh]" /> Definições
      </span>
    )
    const value = (r: Row): ReactNode => {
      if (r.kind === "range") return `${cfg[r.id]}${r.unit}`
      if (r.kind === "bool") return cfg[r.id] ? "Ligado" : "Desligado"
      if (r.kind === "choice") return `◀ ${WALLPAPERS.find((w) => w.id === who?.wallpaper)?.name ?? "Aurora"} ▶`
      if (r.kind === "cycle") return players[se.kick] ? `◀ ${players[se.kick].name} ▶` : "Nenhum ligado"
      return null
    }
    content = (
      <div className="grid h-full grid-cols-[38vh_1fr] gap-[4vh] pt-[1vh]">
        <div className="space-y-[0.8vh]">
          {SECTIONS.map((s, i) => (
            <button
              key={s.name}
              onClick={() => {
                se.sec = i
                se.row = 0
                se.zone = "rows"
                bump()
              }}
              className={`flex w-full items-center gap-[1.6vh] rounded-[1.6vh] px-[2vh] py-[1.6vh] text-left text-[2.2vh] font-bold [&_svg]:size-[2.8vh] ${se.sec === i ? (se.zone === "secs" ? "bg-white text-black" : "bg-white/15") : "text-white/70"}`}
            >
              {s.icon}
              {s.name}
            </button>
          ))}
        </div>
        <div className="min-w-0">
          <p className="mb-[2vh] text-[3.4vh] font-extrabold">{sec.name}</p>
          {sec.name === "Utilizadores" && who && (
            <div className="mb-[2vh] flex items-center gap-[2vh] rounded-[2vh] bg-white/[.06] p-[2vh]">
              <Avatar i={who.avatar} size={8} />
              <div>
                <p className="text-[2.8vh] font-extrabold">{who.name}</p>
                <p className="text-[1.7vh] text-white/55">Utilizador desde {new Date(who.createdAt).toLocaleDateString("pt-PT")}</p>
              </div>
            </div>
          )}
          <div className="space-y-[0.8vh]">
            {sec.rows.map((r, i) => {
              const on = se.zone === "rows" && se.row === i
              return (
                <button
                  key={r.id}
                  onClick={() => {
                    se.zone = "rows"
                    se.row = i
                    changeRow(r, r.kind === "range" ? 1 : 0, r.kind !== "range", "mouse")
                    bump()
                  }}
                  className={`flex w-full items-center justify-between gap-[2vh] rounded-[1.4vh] px-[2.4vh] py-[1.6vh] text-left text-[2.1vh] ${on ? "bg-white text-black" : "bg-white/[.06]"}`}
                >
                  <span>
                    <span className="block font-semibold">{r.label}</span>
                    {(r.id === "version" || r.id === "pcHost" || r.id === "consoleMode" || r.id === "autostart" || ("hint" in r && r.hint)) && (
                      <span className={`block text-[1.6vh] ${on ? "text-black/60" : "text-white/50"}`}>
                        {r.id === "version"
                          ? `App ${appVer || "(site)"} · ecrã ${BUILD}`
                          : r.id === "pcHost"
                            ? pcHostHint()
                          : r.id === "consoleMode"
                            ? "Só se vê a Pilotbox; os jogos abrem por cima e o botão do meio volta à box (só na app de PC)"
                            : r.id === "autostart"
                              ? "O PC arranca diretamente na Pilotbox, como uma consola (só na app de PC)"
                              : "hint" in r && r.hint}
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-[1.4vh] font-bold">
                    {r.kind === "range" && (
                      <span className={`h-[0.8vh] w-[22vh] overflow-hidden rounded-full ${on ? "bg-black/15" : "bg-white/10"}`}>
                        <span className="block h-full rounded-full bg-mint" style={{ width: `${(((cfg[r.id] as number) - r.min) / (r.max - r.min)) * 100}%` }} />
                      </span>
                    )}
                    {value(r)}
                  </span>
                </button>
              )
            })}
          </div>
          {sec.name === "Tema e fundo" && (
            <div className="mt-[2.4vh] flex gap-[1.4vh] overflow-hidden">
              {wallpaperChoices().map((w) => (
                <button
                  key={w.id}
                  onClick={() => who && updateProfile(who.id, { wallpaper: w.id })}
                  className={`relative h-[11vh] w-[18vh] shrink-0 overflow-hidden rounded-[1.4vh] bg-cover bg-center ${who?.wallpaper === w.id ? "ring-[0.4vh] ring-mint" : "opacity-70"}`}
                  style={{ backgroundImage: w.id === "custom" ? `url("${who ? getCustom(who.id) : ""}")` : w.url ? `url(${w.url})` : "linear-gradient(135deg,#1f8a43,#7b2ff7)" }}
                >
                  <span className="absolute inset-x-0 bottom-0 bg-black/55 px-[1vh] py-[0.4vh] text-[1.4vh] font-semibold">{w.id === "game" ? "Arte do jogo" : w.name}</span>
                </button>
              ))}
            </div>
          )}
          {sec.name === "Armazenamento" && (
            <div className="mb-[2.4vh] rounded-[2vh] bg-white/[.06] p-[2.4vh]">
              {!storage ? (
                <p className="animate-pulse text-[2vh] text-white/55">A calcular…</p>
              ) : (
                <>
                  {storage.disk ? (
                    <>
                      <p className="text-[2.2vh] font-bold">
                        Disco deste aparelho: <span className="text-mint">{fmtBytes(storage.disk.free)} livres</span> de {fmtBytes(storage.disk.total)}
                      </p>
                      <div className="mt-[1.4vh] h-[1.6vh] overflow-hidden rounded-full bg-white/10">
                        <div className="h-full rounded-full bg-white/50" style={{ width: `${((storage.disk.total - storage.disk.free) / storage.disk.total) * 100}%` }} />
                      </div>
                    </>
                  ) : (
                    <p className="text-[2.2vh] font-bold">
                      A Pilotbox está a usar <span className="text-mint">{fmtBytes(storage.used)}</span>
                      {storage.quota > 0 && <span className="font-normal text-white/60"> · pode usar até {fmtBytes(storage.quota)} neste aparelho</span>}
                    </p>
                  )}
                  <div className="mt-[1.6vh] flex h-[1.6vh] overflow-hidden rounded-full bg-white/10">
                    {storage.parts.map((p) => (
                      <div key={p.label} style={{ width: `${(p.bytes / Math.max(1, storage.used)) * 100}%`, background: p.color }} />
                    ))}
                  </div>
                  <div className="mt-[1.6vh] grid grid-cols-2 gap-[1vh] text-[1.8vh]">
                    {storage.parts.map((p) => (
                      <span key={p.label} className="flex items-center gap-[1vh]">
                        <span className="size-[1.4vh] rounded-full" style={{ background: p.color }} />
                        {p.label}
                        <span className="ml-auto pr-[2vh] font-semibold tabular-nums text-white/70">{fmtBytes(p.bytes)}</span>
                      </span>
                    ))}
                  </div>
                  {storage.disk && <p className="mt-[1.4vh] text-[1.6vh] text-white/50">A Pilotbox ocupa {fmtBytes(storage.used)} deste espaço.</p>}
                  {storeInfo && (
                    <p className="mt-[1.2vh] text-[1.7vh] text-white/70">
                      <HardDrive className="mr-[0.8vh] inline size-[2vh]" />
                      Armazenamento da Pilotbox: <b className="text-white">{storeInfo.path}</b>
                      {storeInfo.disk && <span className="text-white/55"> · {fmtBytes(storeInfo.disk.free)} livres</span>}
                    </p>
                  )}
                  {pcGames.some((g) => g.size) && (
                    <div className="mt-[1.8vh] border-t border-white/10 pt-[1.4vh]">
                      <p className="mb-[0.8vh] text-[1.8vh] font-bold text-white/80">Jogos instalados</p>
                      {[...pcGames]
                        .filter((g) => g.size)
                        .sort((a, b) => (b.size ?? 0) - (a.size ?? 0))
                        .slice(0, 8)
                        .map((g) => (
                          <div key={g.id} className="flex items-center gap-[1vh] py-[0.4vh] text-[1.8vh]">
                            <span className="truncate">{g.title}</span>
                            <span className="ml-auto font-semibold tabular-nums text-white/60">{fmtBytes(g.size ?? 0)}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          {sec.name === "Comandos" && (
            <div className="mt-[2.4vh] rounded-[2vh] bg-white/[.05] p-[2vh]">
              <p className="mb-[1.2vh] text-[2vh] font-bold">Ligados ({players.length}/8)</p>
              {players.length === 0 && <p className="text-[1.8vh] text-white/50">Nenhum comando ligado.</p>}
              {players.map((p) => (
                <div key={p.id} className="flex items-center gap-[1.4vh] py-[0.7vh] text-[1.9vh]">
                  <span className="grid size-[3.4vh] place-items-center rounded-full text-[1.6vh] font-black text-black" style={{ background: p.color }}>
                    {p.slot + 1}
                  </span>
                  <span className="flex-1 truncate">
                    {p.name} <span className="text-white/45">· {p.label}</span>
                  </span>
                  <span className={`tabular-nums ${p.kind !== "phone" ? "text-white/50" : p.ms === undefined ? "text-white/40" : p.ms < 60 ? "text-emerald-300" : p.ms < 150 ? "text-amber-300" : "text-red-300"}`}>
                    {p.kind === "phone" ? (p.ms === undefined ? "…" : `${p.ms} ms`) : p.kind === "pad" ? "USB/Bluetooth" : "teclado"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    )
    hints =
      se.zone === "secs"
        ? [
            ["a", "Entrar"],
            ["b", "Voltar ao início"],
          ]
        : [
            ["a", "Escolher"],
            ["b", "Voltar"],
          ]
  }

  if (u.screen === "app") {
    const ap = u.ap
    const app = IN_BOX[ap.id]
    const playing = app?.list[ap.playing]
    header = app && (
      <span className="flex items-center gap-[1.2vh] text-[2.8vh] font-extrabold">
        <span className="grid size-[5vh] place-items-center rounded-[1.2vh] text-[2.8vh]" style={{ background: app.color }}>
          {app.icon}
        </span>
        {app.title}
      </span>
    )
    content = app && (
      <div className="grid h-full grid-cols-[minmax(26vh,38vh)_1fr] gap-[3vh] pt-[1vh]">
        <div className="min-h-0 space-y-[0.8vh] overflow-y-auto pr-[0.6vh] [scrollbar-width:none]">
          {app.list.map((e, i) => (
            <button
              key={e.id}
              data-focus={ap.f === i ? "true" : undefined}
              onClick={() => {
                ap.f = i
                ap.playing = i
                bump()
              }}
              className={`flex w-full items-center gap-[1.4vh] rounded-[1.6vh] px-[1.8vh] py-[1.4vh] text-left ${ap.f === i ? "bg-white text-black" : "bg-white/[.07]"}`}
            >
              <span className="grid size-[5vh] shrink-0 place-items-center rounded-full text-[2.4vh]" style={{ background: app.color }}>
                {ap.playing === i ? "♪" : app.icon}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[2.1vh] font-bold">{e.title}</span>
                <span className={`block truncate text-[1.6vh] ${ap.f === i ? "text-black/60" : "text-white/55"}`}>{e.sub}</span>
              </span>
            </button>
          ))}
          <p className="px-[0.6vh] pt-[1.4vh] text-[1.6vh] leading-relaxed text-white/50">{app.note}</p>
        </div>
        <div className={ap.full ? "fixed inset-0 z-30 bg-black" : "relative min-h-0 overflow-hidden rounded-[2.4vh] bg-black/60 ring-1 ring-white/10"}>
          {playing ? (
            <iframe
              ref={frame}
              key={playing.id}
              src={playing.src()}
              title={playing.title}
              className="absolute inset-0 h-full w-full border-0"
              allow="autoplay; encrypted-media; fullscreen; picture-in-picture; clipboard-write"
              allowFullScreen
            />
          ) : (
            <div className="grid h-full place-items-center p-[4vh] text-center">
              <div>
                <p className="text-[8vh]">{app.icon}</p>
                <p className="mt-[1vh] text-[2.6vh] font-bold">Escolhe à esquerda e carrega em ✕</p>
                <p className="mt-[1vh] text-[1.8vh] text-white/55">Abre aqui dentro da Pilotbox</p>
              </div>
            </div>
          )}
          {ap.full && (
            <div className="pointer-events-none absolute bottom-[3vh] left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-[2vh] py-[1vh]">
              <Hints items={[["b", "Sair do ecrã inteiro"]]} />
            </div>
          )}
        </div>
      </div>
    )
    hints = [
      ["a", playing && ap.playing === ap.f ? (ap.id === "youtube" ? "Tocar / pausar" : "A tocar") : "Abrir"],
      ["d", "Ecrã inteiro"],
      ["b", "Sair da app"],
      ["home", "Centro de controlo"],
    ]
  }

  if (u.screen === "youtube") {
    const y = u.yt
    header = (
      <div className="flex min-w-0 items-center gap-[1.6vh]">
        <span className="flex items-center gap-[1.2vh] whitespace-nowrap text-[2.8vh] font-extrabold">
          <span className="grid h-[4.4vh] w-[6.2vh] place-items-center rounded-[1.2vh] bg-[#ff0033] text-[2.2vh]">▶</span>
          YouTube
        </span>
        <div className="flex min-w-0 gap-[0.8vh] overflow-hidden">
          {YT_TABS.map((t, i) => (
            <button
              key={t.label}
              onClick={() => {
                y.tab = i
                if (t.kind === "search") openKeyboard()
                else {
                  y.title = t.label
                  y.zone = "grid"
                  y.items = []
                  ytFetch(false)
                }
              }}
              className={`whitespace-nowrap rounded-full px-[1.8vh] py-[0.7vh] text-[1.9vh] font-bold ${y.tab === i ? (y.zone === "tabs" ? "bg-white text-black" : "bg-white/15") : "text-white/55"}`}
            >
              {t.kind === "search" ? `🔍 ${y.query && !y.title.startsWith("Canal") ? y.query : "Pesquisar"}` : t.label}
            </button>
          ))}
        </div>
      </div>
    )
    if (y.zone === "player" && y.playing) {
      const v = y.playing
      content = (
        <div className={y.full ? "fixed inset-0 z-30 bg-black" : "flex h-full flex-col"}>
          <div className={y.full ? "absolute inset-0" : "relative min-h-0 flex-1 overflow-hidden rounded-[2.4vh] bg-black"}>
            <iframe
              ref={frame}
              key={v.id}
              src={`https://www.youtube-nocookie.com/embed/${v.id}?autoplay=1&enablejsapi=1&rel=0&playsinline=1&origin=${encodeURIComponent(location.origin)}`}
              title={v.title}
              className="absolute inset-0 h-full w-full border-0"
              allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
              allowFullScreen
            />
          </div>
          {!y.full && (
            <div className="mt-[1.6vh]">
              <p className="line-clamp-1 text-[2.6vh] font-extrabold">{v.title}</p>
              <p className="text-[1.8vh] text-white/60">
                {v.channel} · {fmtViews(v.views)} visualizações · {ago(v.published)}
              </p>
            </div>
          )}
        </div>
      )
      hints = [
        ["a", y.paused ? "Tocar" : "Pausar"],
        ["d", y.full ? "Sair do ecrã inteiro" : "Ecrã inteiro"],
        ["c", "Mais deste canal"],
        ["b", "Voltar"],
      ]
    } else {
      content = (
        <div className="flex h-full flex-col">
          <p className="mb-[1.4vh] text-[2.6vh] font-extrabold">{y.title || YT_TABS[y.tab].label}</p>
          {y.error && <p className="rounded-[1.4vh] bg-red-500/15 p-[1.6vh] text-[2vh] text-red-200">{y.error}</p>}
          {!y.error && !y.loading && y.items.length === 0 && (
            <div className="grid flex-1 place-items-center text-center">
              <div>
                <p className="text-[7vh]">🔍</p>
                <p className="text-[2.4vh] font-bold">Pesquisa o que quiseres</p>
                <p className="mt-[1vh] text-[1.8vh] text-white/55">Carrega em □ ou △, ou escreve no telemóvel.</p>
              </div>
            </div>
          )}
          <div className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(min(34vh,45vw),1fr))] content-start gap-[2.4vh] overflow-y-auto px-[1vh] pb-[4vh] pt-[1vh] [scrollbar-width:none]">
            {y.items.map((v, i) => {
              const on = y.zone === "grid" && y.f === i
              return (
                <button
                  key={v.id + i}
                  data-focus={on ? "true" : undefined}
                  onClick={() => {
                    y.f = i
                    ytPlay(v)
                  }}
                  className={`text-left transition-transform duration-150 ${on ? "scale-[1.04]" : ""}`}
                >
                  <span className={`relative block aspect-video overflow-hidden rounded-[1.6vh] bg-white/5 ${on ? "ring-[0.5vh] ring-white" : ""}`}>
                    {v.thumb && <img src={v.thumb} alt="" loading="lazy" className="h-full w-full object-cover" />}
                    {(v.duration || v.live) && <span className={`absolute bottom-[1vh] right-[1vh] rounded-[0.6vh] px-[0.8vh] py-[0.2vh] text-[1.5vh] font-bold ${v.live ? "bg-red-600" : "bg-black/80"}`}>{v.live ? "AO VIVO" : v.duration}</span>}
                  </span>
                  <span className="mt-[1vh] line-clamp-2 text-[1.9vh] font-bold leading-snug">{v.title}</span>
                  <span className="mt-[0.4vh] block truncate text-[1.6vh] text-white/55">
                    {v.channel}
                    {v.views !== undefined && ` · ${fmtViews(v.views)}`} · {ago(v.published)}
                  </span>
                </button>
              )
            })}
            {y.loading && Array.from({ length: 8 }).map((_, i) => <span key={"l" + i} className="aspect-video animate-pulse rounded-[1.6vh] bg-white/[.06]" />)}
          </div>
        </div>
      )
      hints = [
        ["a", "Ver"],
        ["c", "Pesquisar"],
        ["b", "Sair do YouTube"],
        ["home", "Centro de controlo"],
      ]
    }
  }

  function resultView(g: BoxGame, label: string, foot?: ReactNode) {
    const r = g.result()
    return (
      <div className="grid h-[70vh] place-items-center text-center">
        <div>
          <p className="text-[3vh] text-white/60">{label}</p>
          {r.big && (
            <p className="my-[2vh] text-[14vh] font-black leading-none">
              <span style={{ color: TEAM_COLORS[0] }}>{r.big[0]}</span> <span className="text-white/40">–</span> <span style={{ color: TEAM_COLORS[1] }}>{r.big[1]}</span>
            </p>
          )}
          <p className={`text-[4vh] font-extrabold ${r.big ? "" : "my-[2vh]"}`}>{r.title}</p>
          {r.lines && (
            <div className="mx-auto mt-[2.4vh] w-[60vh] space-y-[0.8vh]">
              {r.lines.map((l, i) => (
                <div key={i} className="flex items-center gap-[1.4vh] rounded-[1.4vh] bg-white/[.07] px-[2vh] py-[1vh] text-left text-[2.1vh]">
                  <span className="size-[2vh] rounded-full" style={{ background: l.color }} />
                  <span className="font-bold">{l.name}</span>
                  <span className="ml-auto tabular-nums text-white/65">{l.value}</span>
                </div>
              ))}
            </div>
          )}
          {foot}
        </div>
      </div>
    )
  }

  function playersView(list: { id: string; name: string; color: string; slot: number; label: string }[], mine?: (id: string) => boolean) {
    return (
      <div className="grid grid-cols-2 gap-[1.2vh] rounded-[2.4vh] bg-white/[.05] p-[2.4vh] backdrop-blur">
        {list.length === 0 && <p className="text-[2vh] text-white/50">Ainda ninguém…</p>}
        {list.map((p) => (
          <div key={p.id} className={`flex items-center gap-[1.4vh] rounded-[1.4vh] px-[1.4vh] py-[1vh] text-[2.2vh] font-semibold ${mine?.(p.id) ? "bg-white/15 ring-[0.3vh] ring-white/40" : "bg-black/35"}`}>
            <span className="h-[3vh] w-[5vh] rounded-[0.8vh]" style={{ background: p.color }} />
            {p.name}
            {mine?.(p.id) && <span className="text-[1.6vh] text-mint">(daqui)</span>}
            <span className="ml-auto flex items-center gap-[0.6vh] text-[1.6vh] text-white/45">
              {p.label.startsWith("Online") && <Globe className="size-[1.8vh]" />}
              {p.label}
            </span>
          </div>
        ))}
      </div>
    )
  }

  function teamsView(list: { id: string; name: string; team: 0 | 1; color: string; slot: number; label: string }[], mine?: (id: string) => boolean) {
    return (
      <div className="grid grid-cols-2 gap-[3vh]">
        {([0, 1] as const).map((tm) => (
          <div key={tm} className="min-h-[36vh] rounded-[2.4vh] p-[2.4vh] backdrop-blur" style={{ background: `${TEAM_COLORS[tm]}22`, border: `0.3vh solid ${TEAM_COLORS[tm]}` }}>
            <p className="mb-[2vh] text-[3vh] font-extrabold" style={{ color: TEAM_COLORS[tm] }}>
              {TEAM_NAMES[tm]}
            </p>
            <div className="space-y-[1.2vh]">
              {list
                .filter((p) => p.team === tm)
                .map((p) => (
                  <div key={p.id} className={`flex items-center gap-[1.4vh] rounded-[1.4vh] px-[1.4vh] py-[1vh] text-[2.2vh] font-semibold ${mine?.(p.id) ? "bg-white/15 ring-[0.3vh] ring-white/40" : "bg-black/35"}`}>
                    <span className="grid size-[4vh] place-items-center rounded-full font-black text-black" style={{ background: p.color }}>
                      {p.slot + 1}
                    </span>
                    {p.name}
                    {mine?.(p.id) && <span className="text-[1.6vh] text-mint">(daqui)</span>}
                    <span className="ml-auto flex items-center gap-[0.6vh] text-[1.6vh] text-white/45">
                      {p.label.startsWith("Online") && <Globe className="size-[1.8vh]" />}
                      {p.label}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        ))}
      </div>
    )
  }

  if (u.screen === "lobby") {
    const gi = GAMES[u.gameId] ?? GAMES.futebol
    header = (
      <span className="text-[2.8vh] font-extrabold">
        {gi.icon} {gi.title}
      </span>
    )
    content = (
      <>
        <p className="mb-[0.6vh] text-[4vh] font-extrabold">{gi.teams ? "Escolham as equipas" : "Jogadores"}</p>
        <p className="mb-[2.4vh] text-[1.9vh] text-white/55">🎮 {gi.help}</p>
        {gi.teams ? teamsView(players) : playersView(players)}
        {players.length === 0 && <p className="mt-[3vh] text-[2.2vh] text-amber-200">Ainda não há comandos ligados. Carrega em □ ou lê o código no canto.</p>}
        <div className="mt-[2.4vh] flex items-center gap-[1.4vh] rounded-[1.8vh] bg-white/[.06] px-[2vh] py-[1.4vh] text-[1.9vh]">
          <Globe className="size-[2.6vh] text-[#4dabff]" />
          {boxes.current.size ? (
            <span>
              Online com a box de <b>{[...boxes.current.values()].join(", ")}</b>. Os jogadores de lá aparecem nas equipas.
            </span>
          ) : (
            <span>
              {mm.current.state !== "idle" ? (
                <b className="animate-pulse text-mint">🌍 À procura de um adversário online… (○ para cancelar)</b>
              ) : (
                <>
                  Jogar online: carrega em <b>△</b> para uma partida rápida, ou dá ao teu amigo o código <b className="font-logo tracking-[.12em] text-mint">{host.code}</b>
                </>
              )}
            </span>
          )}
        </div>
      </>
    )
    hints = [
      ["a", `Começar (${cfg.minutes} min)`],
      ["c", "Ligar comandos"],
      ["d", "Jogar online"],
      ["b", "Voltar"],
    ]
  }

  if (u.screen === "voice") {
    const opts = VC_OPTS()
    header = (
      <span className="flex items-center gap-[1.2vh] text-[2.8vh] font-extrabold">
        <Mic className="size-[3.4vh] text-mint" /> Conversa de voz
        {vstate.code && <span className="ml-[1vh] rounded-full bg-white/10 px-[1.6vh] py-[0.5vh] text-[1.7vh] font-semibold text-white/70">{vstate.members.length}/6 pessoas</span>}
      </span>
    )
    content = (
      <div className="flex h-full flex-col items-center justify-center">
        {!vstate.code ? (
          <div className="max-w-[80vh] text-center">
            <div className="mx-auto grid size-[16vh] place-items-center rounded-full bg-mint/15">
              <Mic className="size-[8vh] text-mint" />
            </div>
            <p className="mt-[3vh] text-[3.4vh] font-black">Fala com os teus amigos enquanto jogam</p>
            <p className="mt-[1vh] text-[2vh] text-white/60">Liga um headset ou microfone. A conversa continua aberta mesmo durante os jogos. Até 6 pessoas.</p>
          </div>
        ) : (
          <div className="flex flex-wrap justify-center gap-[4vh]">
            {vstate.members.map((m) => (
              <div key={m.id} className="flex w-[18vh] flex-col items-center text-center">
                <span className={`relative rounded-full transition-all duration-100 ${m.speaking ? "ring-[0.7vh] ring-mint ring-offset-[0.6vh] ring-offset-[#07080c]" : ""} ${m.connected ? "" : "opacity-40"}`}>
                  <Avatar i={m.avatar} size={13} />
                  {m.muted && (
                    <span className="absolute -bottom-[0.6vh] -right-[0.6vh] grid size-[5vh] place-items-center rounded-full bg-[#ff5d5d]">
                      <MicOff className="size-[2.8vh]" />
                    </span>
                  )}
                </span>
                <span className="mt-[1.6vh] text-[2.2vh] font-extrabold">{m.me ? `${m.name} (tu)` : m.name}</span>
                <span className="text-[1.6vh] text-white/50">{m.connected ? (m.speaking ? "a falar" : "ligado") : "a ligar…"}</span>
              </div>
            ))}
          </div>
        )}
        <div className="mt-[6vh] flex flex-wrap justify-center gap-[1.4vh]">
          {opts.map((o, i) => (
            <button
              key={o}
              onClick={() => {
                u.vc.f = i
                navVoice([{ a: true } as Press])
              }}
              className={`rounded-full px-[3.4vh] py-[1.6vh] text-[2.1vh] font-bold ${u.vc.f === i ? (o === "Sair da conversa" ? "bg-[#ff5d5d] text-black" : "bg-white text-black") : "bg-white/10"}`}
            >
              {o}
            </button>
          ))}
        </div>
      </div>
    )
    hints = vstate.code
      ? [
          ["a", "Escolher"],
          ["c", vstate.muted ? "Ligar microfone" : "Silenciar"],
          ["b", "Voltar (a conversa continua)"],
        ]
      : [
          ["a", "Começar"],
          ["b", "Voltar"],
        ]
  }

  if (u.screen === "chat") {
    const f = fl.find((x) => x.id === u.chat.with)
    const list = msgs.filter((m) => m.with === u.chat.with)
    header = (
      <span className="flex items-center gap-[1.4vh] text-[2.8vh] font-extrabold">
        {f && <Avatar i={f.avatar} size={4.4} />} {f?.name ?? "Mensagens"}
        {f && <span className={`text-[1.7vh] font-semibold ${social.isOnline(f.presence) ? "text-[#19e3b1]" : "text-white/50"}`}>{social.lastSeen(f.presence)}</span>}
      </span>
    )
    content = (
      <div className="flex h-full flex-col">
        <div ref={(el) => {
          if (el) el.scrollTop = el.scrollHeight
        }} className="flex flex-1 flex-col gap-[1vh] overflow-y-auto px-[1vh] pb-[2vh] [scrollbar-width:none]">
          {list.length === 0 && <p className="m-auto text-[2vh] text-white/50">Ainda não há mensagens. Diz olá!</p>}
          {list.map((m) => (
            <div key={m.id} className={`max-w-[70%] rounded-[2vh] px-[2vh] py-[1.2vh] text-[2.1vh] ${m.mine ? "self-end rounded-br-[0.6vh] bg-mint text-black" : "self-start rounded-bl-[0.6vh] bg-white/10"}`}>
              {m.text}
              <span className={`ml-[1.2vh] text-[1.4vh] ${m.mine ? "text-black/50" : "text-white/40"}`}>{new Date(m.at).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-[1vh] border-t border-white/10 pt-[2vh]">
          {CHAT_QUICK.map((q, i) => (
            <button
              key={q}
              onClick={() => {
                u.chat.f = i
                navChat([{ a: true } as Press])
              }}
              className={`rounded-full px-[2.4vh] py-[1.2vh] text-[1.9vh] font-bold ${u.chat.f === i ? "bg-white text-black" : "bg-white/10"}`}
            >
              {q}
            </button>
          ))}
        </div>
      </div>
    )
    hints = [
      ["a", "Enviar"],
      ["d", "Convidar para a minha box"],
      ["b", "Voltar"],
    ]
  }

  if (u.screen === "notifs") {
    header = (
      <span className="flex items-center gap-[1.2vh] text-[2.8vh] font-extrabold">
        <Bell className="size-[3.4vh]" /> Notificações
      </span>
    )
    content = notifs.length ? (
      <div className="flex h-full flex-col gap-[1vh] overflow-y-auto pb-[4vh] [scrollbar-width:none]">
        {notifs.map((n, i) => {
          const on = u.nf.f === i
          return (
            <button key={n.id} data-focus={on ? "true" : undefined} onClick={() => notifGo(n)} className={`flex items-center gap-[2vh] rounded-[1.8vh] px-[2.4vh] py-[1.6vh] text-left ${on ? "bg-white text-black" : "bg-white/[.06]"}`}>
              <span className="text-[3vh]">{n.icon}</span>
              <span className="flex-1 text-[2vh] font-semibold">{n.text}</span>
              <span className={`text-[1.5vh] ${on ? "text-black/50" : "text-white/40"}`}>{new Date(n.at).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
            </button>
          )
        })}
      </div>
    ) : (
      <div className="grid h-[50vh] place-items-center text-[2.2vh] text-white/55">Não tens notificações.</div>
    )
    hints = [
      ["a", "Abrir"],
      ["c", "Limpar tudo"],
      ["b", "Voltar"],
    ]
  }

  if (u.screen === "profile" && who) {
    const td = trophiesOf(who.id)
    const st = td.stats
    const got = TROPHIES.filter((t) => td.got[t.id]).sort((a, b) => td.got[b.id] - td.got[a.id])
    const friendsN = fl.filter((x) => x.s === "ok").length
    header = (
      <span className="flex items-center gap-[1.2vh] text-[2.8vh] font-extrabold">
        <UserPlus className="size-[3.4vh]" /> O meu perfil
      </span>
    )
    const stat = (label: string, v: number | string) => (
      <div className="rounded-[1.6vh] bg-white/[.06] px-[2vh] py-[1.4vh]">
        <p className="text-[3.2vh] font-black tabular-nums">{v}</p>
        <p className="text-[1.6vh] text-white/55">{label}</p>
      </div>
    )
    content = (
      <div className="grid h-full grid-cols-[auto_1fr] gap-[5vh] pt-[1vh]">
        <div className="flex w-[34vh] flex-col items-center text-center">
          <Avatar i={who.avatar} size={18} ring />
          <p className="mt-[2vh] text-[4vh] font-black">{who.name}</p>
          <p className="text-[1.9vh] text-mint">{myAcc ? `ID online: ${myAcc.name}` : "Sem ID online"}</p>
          <p className="mt-[0.6vh] text-[1.6vh] text-white/55">{who.uid ? `Conta Pilotbox · ${who.email}` : "Utilizador só desta box"}</p>
          <div className="mt-[3vh] flex w-full flex-col gap-[0.8vh]">
            {PF_OPTS.map((o, i) => (
              <button
                key={o}
                onClick={() => {
                  u.pf.f = i
                  navProfile([{ a: true } as Press])
                }}
                className={`rounded-[1.4vh] px-[2vh] py-[1.2vh] text-left text-[1.9vh] font-bold ${u.pf.f === i ? "bg-white text-black" : "bg-white/[.06]"}`}
              >
                {o}
              </button>
            ))}
          </div>
        </div>
        <div className="min-w-0">
          <div className="grid grid-cols-4 gap-[1.4vh]">
            {stat("Partidas", st.games ?? 0)}
            {stat("Golos", st.goals ?? 0)}
            {stat("Tanques destruídos", st.booms ?? 0)}
            {stat("Voltas", st.laps ?? 0)}
            {stat("Troféus", `${got.length}/${TROPHIES.length}`)}
            {stat("Amigos", friendsN)}
            {stat("Capturas", caps.length || "—")}
            {stat("Jogos no início", lib.length)}
          </div>
          <p className="mb-[1.2vh] mt-[3vh] text-[2.2vh] font-bold">Troféus recentes</p>
          <div className="flex flex-wrap gap-[1.2vh]">
            {got.length === 0 && <p className="text-[1.9vh] text-white/50">Ainda não tens troféus. Joga os jogos da Pilotbox!</p>}
            {got.slice(0, 6).map((t) => (
              <span key={t.id} className="flex items-center gap-[1vh] rounded-full px-[1.8vh] py-[1vh] text-[1.8vh] font-bold" style={{ background: `${TIER_COLOR[t.tier]}22`, color: TIER_COLOR[t.tier] }}>
                {t.icon} {t.title}
              </span>
            ))}
          </div>
        </div>
      </div>
    )
    hints = [
      ["a", "Escolher"],
      ["b", "Voltar"],
    ]
  }

  if (u.screen === "trophies") {
    const d = who ? trophiesOf(who.id) : { got: {}, stats: {} as Record<string, number> }
    const have = TROPHIES.filter((t) => d.got[t.id]).length
    header = (
      <span className="flex items-center gap-[1.2vh] text-[2.8vh] font-extrabold">
        <TrophyIcon className="size-[3.4vh] text-[#ffcc33]" /> Troféus
        <span className="ml-[1vh] rounded-full bg-white/10 px-[1.6vh] py-[0.5vh] text-[1.7vh] font-semibold text-white/70">
          {have}/{TROPHIES.length} · {Math.round((have / TROPHIES.length) * 100)}%
        </span>
      </span>
    )
    content = (
      <div className="grid h-full grid-cols-[repeat(auto-fill,minmax(min(44vh,90vw),1fr))] content-start gap-[1.6vh] overflow-y-auto px-[1.4vh] pb-[4vh] pt-[1.4vh] [scrollbar-width:none]">
        {TROPHIES.map((t, i) => {
          const at = d.got[t.id]
          const on = u.tro.f === i
          return (
            <div key={t.id} data-focus={on ? "true" : undefined} className={`flex items-center gap-[2vh] rounded-[2vh] px-[2.2vh] py-[1.8vh] transition-all ${on ? "scale-[1.02] bg-white/15 ring-[0.4vh] ring-white" : "bg-white/[.06]"} ${at ? "" : "opacity-55"}`}>
              <span className="grid size-[7vh] shrink-0 place-items-center rounded-full text-[3.6vh]" style={{ background: at ? `${TIER_COLOR[t.tier]}33` : "#ffffff10", boxShadow: at ? `0 0 0 0.4vh ${TIER_COLOR[t.tier]}` : undefined }}>
                {at ? t.icon : "🔒"}
              </span>
              <span className="min-w-0">
                <span className="block text-[2.1vh] font-extrabold">{t.title}</span>
                <span className="block text-[1.6vh] text-white/60">{t.desc}</span>
                <span className="mt-[0.4vh] block text-[1.4vh] font-bold uppercase tracking-wider" style={{ color: TIER_COLOR[t.tier] }}>
                  {t.tier}
                  {at ? ` · ${new Date(at).toLocaleDateString("pt-PT")}` : ""}
                </span>
              </span>
            </div>
          )
        })}
      </div>
    )
    hints = [["b", "Voltar"]]
  }

  if (u.screen === "captures") {
    const cap = u.cap
    header = (
      <span className="flex items-center gap-[1.2vh] text-[2.8vh] font-extrabold">
        <Camera className="size-[3.4vh]" /> Capturas
        <span className="ml-[1vh] text-[1.7vh] font-semibold text-white/55">Botão SELECT/SHARE do comando ou Ctrl+F12 — também durante os jogos</span>
      </span>
    )
    content = caps.length ? (
      <div className="grid h-full grid-cols-[repeat(auto-fill,minmax(min(30vh,44vw),1fr))] content-start gap-[2vh] overflow-y-auto px-[1.4vh] pb-[4vh] pt-[1.4vh] [scrollbar-width:none]">
        {caps.map((c, i) => {
          const on = cap.f === i
          return (
            <button
              key={c.name}
              data-focus={on ? "true" : undefined}
              onClick={() => {
                cap.f = i
                capOpenBig(c)
              }}
              className={`text-left transition-all ${on ? "scale-[1.04]" : "opacity-85"}`}
            >
              <img src={c.thumb} alt="" className={`aspect-video w-full rounded-[1.6vh] object-cover ${on ? "ring-[0.5vh] ring-white" : ""}`} />
              <span className="mt-[0.8vh] block text-[1.6vh] text-white/60">{c.name.replace(/^Pilotbox /, "").replace(/\.png$/, "").replace(/\./g, ":")}</span>
            </button>
          )
        })}
      </div>
    ) : (
      <div className="grid h-[50vh] place-items-center text-center text-[2.2vh] text-white/60">Ainda não tens capturas. Carrega no botão SELECT/SHARE do comando (ou Ctrl+F12) para tirar uma.</div>
    )
    if (cap.big)
      content = (
        <>
          {content}
          <div className="fixed inset-0 z-30 grid place-items-center bg-black/90">
            <img src={cap.bigImg} alt="" className="max-h-[80vh] max-w-[90vw] rounded-[1.6vh] shadow-2xl" />
            <div className="absolute bottom-[4vh]">
              <Hints items={[["d", "Usar como imagem de fundo"], ["c", "Apagar"], ["b", "Fechar"]]} />
            </div>
          </div>
        </>
      )
    hints = cap.big
      ? []
      : [
          ["a", "Ver"],
          ["d", "Abrir a pasta"],
          ["b", "Voltar"],
        ]
  }

  if (u.screen === "epic") {
    const f = clamp(u.ep.f, 0, Math.max(0, epic.games.length - 1))
    header = (
      <span className="flex items-center gap-[1.4vh] text-[2.8vh] font-extrabold">
        <img src={siteLogo("epicgames.com")} alt="" className="size-[4vh] rounded-[1vh] bg-white/90 p-[0.4vh]" /> Epic Games
        {epic.user && <span className="ml-[1vh] rounded-full bg-white/10 px-[1.6vh] py-[0.5vh] text-[1.7vh] font-semibold text-white/70">Conta: <b className="text-white">{epic.user}</b></span>}
      </span>
    )
    const box = (title: string, text: string, btn?: string) => (
      <div className="mx-auto mt-[8vh] max-w-[76vh] rounded-[3vh] bg-white/[.05] p-[4vh] text-center">
        <p className="text-[3vh] font-extrabold">{title}</p>
        <p className="mt-[1.2vh] text-[1.9vh] text-white/60">{text}</p>
        {btn && (
          <button onClick={() => (epic.phase === "login" ? epicLogin() : loadEpic())} className="mt-[3vh] inline-flex items-center gap-[1vh] rounded-full bg-white px-[3vh] py-[1.4vh] text-[2.2vh] font-extrabold text-black">
            <G k="a" /> {btn}
          </button>
        )}
      </div>
    )
    content =
      epic.phase === "login"
        ? box("Entra na tua conta Epic Games", "Abre-se a página oficial da Epic aqui dentro. Entras uma vez e fica guardado nesta Pilotbox. Depois vês os teus jogos (e os grátis que apanhaste), descarregas e jogas sem sair da box.", "Entrar na conta Epic")
        : epic.phase === "error"
          ? box("Ups", epic.msg, "Tentar outra vez")
          : epic.phase !== "list"
            ? box(epic.phase === "setup" ? "A preparar…" : "A carregar os teus jogos…", epic.msg || "Só demora uns segundos.")
            : epic.games.length === 0
              ? box("Ainda não tens jogos na Epic", "Carrega em △ para abrir a loja da Epic e apanhar os jogos grátis da semana. Depois voltam a aparecer aqui.")
              : (
                <div className="grid h-full grid-cols-[repeat(auto-fill,minmax(min(26vh,40vw),1fr))] content-start gap-[2.4vh] overflow-y-auto px-[1.4vh] pb-[4vh] pt-[1.4vh] [scrollbar-width:none]">
                  {epic.games.map((g, i) => {
                    const on = i === f
                    const prog = epicProg.current[g.app]
                    return (
                      <button
                        key={g.app}
                        data-focus={on ? "true" : undefined}
                        onClick={() => {
                          if (u.ep.f === i) epicAction(g)
                          u.ep.f = i
                          bump()
                        }}
                        className={`text-left transition-all ${on ? "scale-[1.05]" : "opacity-85"}`}
                      >
                        <span className={`relative block aspect-video overflow-hidden rounded-[1.8vh] bg-white/10 ${on ? "ring-[0.5vh] ring-white" : ""}`}>
                          <span className="absolute inset-0 grid place-items-center px-[1vh] text-center text-[2vh] font-black">{g.title}</span>
                          {g.image && <img src={g.image} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />}
                          {prog !== undefined && (
                            <span className="absolute inset-x-0 bottom-0 h-[1vh] bg-black/60">
                              <span className="block h-full bg-mint transition-all" style={{ width: `${Math.max(3, prog * 100)}%` }} />
                            </span>
                          )}
                        </span>
                        <span className="mt-[1vh] block truncate text-[2vh] font-bold">{g.title}</span>
                        <span className={`block text-[1.5vh] ${g.installed ? "text-mint" : "text-white/55"}`}>{prog !== undefined ? `A descarregar… ${Math.round(prog * 100)}%` : g.installed ? `Instalado${g.size ? ` · ${fmtBytes(g.size)}` : ""}` : "Na tua conta · Descarregar"}</span>
                      </button>
                    )
                  })}
                </div>
              )
    const g = epic.games[f]
    hints =
      epic.phase === "list" && g
        ? [
            ["a", g.installed ? "Jogar" : epicProg.current[g.app] !== undefined ? "A descarregar…" : "Descarregar"],
            ...(g.installed || epicProg.current[g.app] !== undefined ? ([["c", epicProg.current[g.app] !== undefined ? "Cancelar" : "Desinstalar"]] as [string, string][]) : []),
            ["d", "Loja Epic"],
            ["start", "Trazer jogos já instalados"],
            ["b", "Voltar"],
          ]
        : [
            ...(epic.phase === "login" ? ([["a", "Entrar na conta"]] as [string, string][]) : []),
            ["d", "Loja Epic"],
            ["b", "Voltar"],
          ]
  }

  if (u.screen === "friends") {
    const fr = u.fr
    const rows = frRows()
    header = (
      <span className="flex items-center gap-[1.2vh] text-[2.8vh] font-extrabold">
        <Users className="size-[3.4vh]" /> Amigos
        {myAcc && (
          <span className="ml-[1vh] rounded-full bg-white/10 px-[1.6vh] py-[0.5vh] text-[1.7vh] font-semibold text-white/70">
            O teu ID: <b className="text-mint">{myAcc.name}</b>
          </span>
        )}
      </span>
    )
    const dot = (on: boolean) => <span className={`absolute bottom-0 right-0 size-[1.8vh] rounded-full ring-[0.4vh] ring-[#0d0e14] ${on ? "bg-[#19e3b1]" : "bg-white/30"}`} />
    if (!myAcc) {
      content = (
        <div className="mx-auto mt-[6vh] max-w-[70vh] rounded-[3vh] bg-white/[.05] p-[4vh] text-center">
          <Users className="mx-auto size-[8vh] text-[#4dabff]" />
          <p className="mt-[2vh] text-[3vh] font-extrabold">Cria o teu ID online</p>
          <p className="mt-[1vh] text-[1.9vh] text-white/60">
            {socialSt === "error"
              ? "Não consegui ligar aos amigos. Verifica a internet e tenta outra vez."
              : "Com um ID os teus amigos encontram-te, vês quem está online e podes convidá-los para jogar na tua box."}
          </p>
          <button onClick={() => openKeyboard("handle")} className="mt-[3vh] inline-flex items-center gap-[1vh] rounded-full bg-white px-[3vh] py-[1.4vh] text-[2.2vh] font-extrabold text-black">
            <G k="a" /> Escolher ID
          </button>
        </div>
      )
      hints = [
        ["a", "Escolher ID"],
        ["b", "Voltar"],
      ]
    } else {
      content = (
        <div className="flex h-full flex-col">
          <div className="mb-[2.4vh] flex gap-[1.2vh]">
            {FR_TABS.map((t, i) => (
              <button
                key={t}
                onClick={() => {
                  fr.tab = i
                  fr.f = 0
                  fr.zone = "list"
                  bump()
                }}
                className={`relative rounded-full px-[2.6vh] py-[1.1vh] text-[2vh] font-bold transition-all ${fr.tab === i ? (fr.zone === "tabs" ? "bg-white text-black ring-[0.4vh] ring-mint" : "bg-white text-black") : "bg-white/[.07] text-white/70"}`}
              >
                {t}
                {i === 0 && ` · ${onlineCount} online`}
                {i === 1 && pendingIn > 0 && <span className="ml-[1vh] rounded-full bg-[#ff5d5d] px-[1vh] text-[1.6vh] text-white">{pendingIn}</span>}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto pb-[4vh] [scrollbar-width:none]">
            {rows.length === 0 && (
              <div className="grid h-[40vh] place-items-center text-center text-[2.2vh] text-white/55">
                {fr.tab === 0 ? "Ainda não tens amigos. Vai a Adicionar e escreve o ID de um amigo." : "Não tens pedidos nem convites."}
              </div>
            )}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(52vh,90vw),1fr))] gap-[1.4vh]">
              {rows.map((r, i) => {
                const on = fr.zone === "list" && fr.f === i
                const sub = on ? "text-black/60" : "text-white/55"
                const cls = `flex items-center gap-[1.8vh] rounded-[2vh] px-[2vh] py-[1.6vh] text-left transition-all ${on ? "scale-[1.02] bg-white text-black" : "bg-white/[.06]"}`
                const pick = () => {
                  fr.zone = "list"
                  fr.f = i
                  navFriends([{ a: true } as Press])
                }
                if (r.kind === "add")
                  return (
                    <button key="add" data-focus={on ? "true" : undefined} onClick={pick} className={cls}>
                      <span className="grid size-[6vh] place-items-center rounded-full bg-[#4dabff]/20">
                        <UserPlus className="size-[3vh] text-[#4dabff]" />
                      </span>
                      <span>
                        <span className="block text-[2.2vh] font-extrabold">Adicionar amigo pelo ID</span>
                        <span className={`block text-[1.6vh] ${sub}`}>Pede ao teu amigo o ID dele (aparece no topo dos Amigos dele)</span>
                      </span>
                    </button>
                  )
                if (r.kind === "inv")
                  return (
                    <button key={"inv" + r.i.from} data-focus={on ? "true" : undefined} onClick={pick} className={cls}>
                      <Avatar i={r.i.avatar} size={6} />
                      <span className="flex-1">
                        <span className="block text-[2.2vh] font-extrabold">{r.i.name}</span>
                        <span className={`block text-[1.6vh] ${on ? "text-black/60" : "text-[#4dabff]"}`}>Convidou-te para jogar {r.i.gameTitle}</span>
                      </span>
                      <Bell className="size-[2.6vh]" />
                    </button>
                  )
                const f = r.f
                const onl = social.isOnline(f.presence)
                return (
                  <button key={f.id} data-focus={on ? "true" : undefined} onClick={pick} className={cls}>
                    <span className="relative">
                      <Avatar i={f.avatar} size={6} />
                      {r.kind === "friend" && dot(onl)}
                    </span>
                    <span className="flex-1">
                      <span className="block text-[2.2vh] font-extrabold">
                        {f.name}
                        {r.kind === "friend" && msgs.some((m) => m.with === f.id && !m.mine && m.at > social.lastRead(f.id)) && <span className="ml-[1vh] rounded-full bg-[#4dabff] px-[1vh] text-[1.4vh] text-white">💬 nova</span>}
                      </span>
                      <span className={`block text-[1.6vh] ${on ? "text-black/60" : onl && r.kind === "friend" ? "text-[#19e3b1]" : "text-white/50"}`}>
                        {r.kind === "friend" ? social.lastSeen(f.presence) : r.kind === "in" ? "Quer ser teu amigo" : "Pedido enviado · à espera"}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )
      const r = rows[fr.f]
      const extra: [string, string][] =
        r?.kind === "in"
          ? [["a", "Aceitar"], ["c", "Recusar"]]
          : r?.kind === "out"
            ? [["c", "Cancelar pedido"]]
            : r?.kind === "inv"
              ? [["a", "Entrar"], ["c", "Ignorar"]]
              : r?.kind === "friend"
                ? [["a", "Opções"]]
                : r?.kind === "add"
                  ? [["a", "Escrever ID"]]
                  : []
      hints = [["l1", "Separadores"], ...extra, ["b", "Voltar"]]
    }
  }

  if (u.screen === "guest") {
    const on = online.current
    const m = on.sync
    const ggi = (m && GAMES[m.game]) || GAMES.futebol
    header = (
      <span className="flex items-center gap-[1.2vh] text-[2.8vh] font-extrabold">
        <Globe className="size-[3.2vh] text-[#4dabff]" /> {m ? `${ggi.title} online` : "Jogar online"}
      </span>
    )
    if (m && (m.mode === "game" || m.mode === "end") && on.game && m.mode === "game") {
      // o jogo ocupa o ecrã todo (desenhado no ciclo principal)
      return (
        <div className="fixed inset-0 bg-black text-white">
          <canvas ref={canvas} className="h-full w-full" />
          <div className="pointer-events-none absolute left-[2vh] top-[2vh] flex items-center gap-[0.8vh] rounded-full bg-black/55 px-[1.4vh] py-[0.6vh] text-[1.6vh] font-semibold">
            <Globe className="size-[1.8vh] text-[#4dabff]" /> Online na box de {m.host}
          </div>
          {overlays}
        </div>
      )
    }
    const mine = (id: string) => !!on.link && id.startsWith(`${on.link.id}/`)
    content =
      on.state === "error" ? (
        <div className="grid h-[60vh] place-items-center text-center">
          <div>
            <p className="text-[7vh]">😕</p>
            <p className="mx-auto max-w-[80vh] text-[2.6vh] font-bold">{on.err}</p>
          </div>
        </div>
      ) : !m ? (
        <div className="grid h-[60vh] place-items-center text-center">
          <div>
            <Globe className="mx-auto size-[9vh] animate-pulse text-[#4dabff]" />
            <p className="mt-[2vh] text-[2.8vh] font-bold">A ligar à box {on.code}…</p>
            <p className="mt-[1vh] text-[1.9vh] text-white/55">Pode demorar alguns segundos.</p>
          </div>
        </div>
      ) : m.mode === "end" && on.game ? (
        resultView(on.game, "Fim do jogo", <p className="mt-[2vh] text-[2.2vh] text-white/60">À espera que {m.host} comece outro jogo…</p>)
      ) : (
        <>
          <p className="mb-[1vh] text-[4vh] font-extrabold">{m.mode === "lobby" ? (ggi.teams ? "Escolham as equipas" : "Jogadores") : `${m.host} está no menu`}</p>
          <p className="mb-[2.4vh] text-[2vh] text-white/60">
            {m.mode === "lobby" ? `Estás na box de ${m.host}. ${ggi.teams ? "Muda de equipa com ← →. " : ""}Quem carregar em ✕ começa o jogo. 🎮 ${ggi.help}` : `Espera que ${m.host} abra um jogo.`}
          </p>
          {ggi.teams ? teamsView(m.players, mine) : playersView(m.players, mine)}
          {players.length === 0 && <p className="mt-[2vh] text-[2vh] text-amber-200">Liga um comando a esta box (ou um telemóvel) para jogar.</p>}
        </>
      )
    hints = on.state === "error" || m?.mode !== "game" ? [["b", "Sair do modo online"]] : []
  }

  if (u.screen === "end") {
    const g = game.current
    const gi = GAMES[u.gameId] ?? GAMES.futebol
    header = (
      <span className="text-[2.8vh] font-extrabold">
        {gi.icon} {gi.title}
      </span>
    )
    content = g && resultView(g, "Fim do jogo")
    hints = [
      ["a", "Jogar outra vez"],
      ["b", "Menu"],
    ]
  }

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#07080c] text-white">
      {background}
      <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `scale(${scale})`, width: `${100 / scale}vw`, height: `${100 / scale}vh` }}>
        <div className="flex h-full flex-col px-[5vw] pb-[4vh] pt-[4vh]">
          <header className="relative z-10 flex items-center gap-[3vh]">
            {header}
            {status}
          </header>
          <main className="relative min-h-0 flex-1 pt-[2vh]">{content}</main>
          <footer className="relative">
            <Hints items={hints} />
          </footer>
        </div>
      </div>
      {overlays}
    </div>
  )
}
