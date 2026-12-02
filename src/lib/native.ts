// Ponte entre a box (site) e a app instalada (Windows/Mac/Linux com Electron, Android com Capacitor).
// Na app instalada, o YouTube, o Spotify e a Twitch abrem COMPLETOS dentro da box.
import { Capacitor } from "@capacitor/core"

type DesktopBridge = {
  platform: "desktop"
  version: string
  openApp(url: string, kind: string): Promise<void>
  openBluetooth(): Promise<void>
  disk?: () => Promise<{ total: number; free: number }>
  localGames?: () => Promise<PcGame[]>
  launch?: (url: string, title?: string) => Promise<boolean>
  appVersion?: () => Promise<string>
  showBox?: () => Promise<void>
  backToGame?: () => Promise<void>
  setConsoleMode?: (on: boolean) => Promise<void>
  setAutostart?: (on: boolean) => Promise<void>
  onGame?: (cb: (d: { playing: boolean; title?: string }) => void) => void
  capture?: () => Promise<Capture | null>
  captures?: () => Promise<Capture[]>
  captureBig?: (name: string) => Promise<string | null>
  captureDelete?: (name: string) => Promise<boolean>
  captureFolder?: () => Promise<void>
  onCaptured?: (cb: (c: Capture) => void) => void
  launchers?: () => Promise<Record<string, boolean>>
  installLauncher?: (name: string) => Promise<"ok" | "page" | "busy" | "error" | "noadmin">
  host?: HostBridge
  onDownload?: (cb: (d: { name: string; p: number }) => void) => void
  onUpdate?: (cb: (version: string) => void) => void
  installUpdate?: () => void
  onExternal?: (cb: (kind: string) => void) => void
  epic?: EpicBridge
  storage?: StorageBridge
  quit(): void
  onAppClosed(cb: () => void): void
}
export type HostBridge = {
  canInstall(): Promise<boolean>
  source(): Promise<string>
  setHosting(on: boolean): Promise<boolean>
  status(): Promise<{ pad: boolean; bus: boolean; lib: boolean; injector: boolean }>
  setupPad(): Promise<"ok" | "installer" | "error" | "only-windows">
  inject(line: string): void
}
export const hostBridge = () => window.pilotboxNative?.host
export type Capture = { name: string; at?: number; game?: string | null; thumb: string }
export type EpicGame = { app: string; title: string; image?: string; installed: boolean; size: number }
type EpicBridge = {
  status(): Promise<{ ready: boolean; user: string | null; busy: string; platform: string }>
  setup(): Promise<"ok" | "error" | "only-windows">
  login(): Promise<{ ok: boolean; user?: string | null }>
  logout(): Promise<boolean>
  library(): Promise<{ games?: EpicGame[]; error?: string }>
  install(app: string): Promise<"started" | "busy" | "error">
  cancel(): Promise<boolean>
  uninstall(app: string): Promise<boolean>
  importInstalled?: () => Promise<{ ok: boolean; found: number; error?: string }>
  onProgress(cb: (d: { app: string; p: number; msg?: string }) => void): void
}
export type Drive = { root: string; label: string; total: number; free: number; hasPilotbox: boolean }
export type StorageInfo = { path: string; isDefault: boolean; disk: { total: number; free: number } | null; drives: Drive[] }
type StorageBridge = {
  info(): Promise<StorageInfo>
  pick(): Promise<string | null>
  set(p: string): Promise<{ ok: boolean; path?: string; found?: number; error?: string }>
  move(): Promise<number>
  onMoving(cb: (d: { title: string }) => void): void
}
declare global {
  interface Window {
    pilotboxNative?: DesktopBridge
  }
}

/** jogo instalado no PC (Steam ou Epic), encontrado pela app de computador */
export type PcGame = { id: string; title: string; source: "steam" | "epic"; launch: string; image?: string; appid?: number; app?: string; size?: number; progress?: number }

export async function getPcGames(): Promise<PcGame[]> {
  try {
    return (await window.pilotboxNative?.localGames?.()) ?? []
  } catch {
    return []
  }
}
export async function launchPcGame(g: PcGame) {
  return (await window.pilotboxNative?.launch?.(g.launch, g.title).catch(() => false)) ?? false
}
/** jogo na nuvem: na app de PC abre numa janela da box; no Android abre no browser do telemóvel */
export async function openCloudGame(url: string): Promise<boolean> {
  const p = nativePlatform()
  try {
    if (p === "desktop") {
      wire()
      appOpen = true
      await window.pilotboxNative!.openApp(url, "cloud")
      return true
    }
    if (p === "android" || p === "ios") {
      // dentro da box (ecrã inteiro), não no browser do telemóvel
      const { InAppBrowser, DefaultWebViewOptions } = await import("@capacitor/inappbrowser")
      const sub = await InAppBrowser.addListener("browserClosed", () => {
        closedListeners.forEach((f) => f())
        sub.remove()
      })
      await InAppBrowser.openInWebView({
        url,
        options: {
          ...DefaultWebViewOptions,
          showURL: false,
          showToolbar: false,
          customWebViewUserAgent: "Mozilla/5.0 (Linux; Android 14; Pilotbox) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
          android: { ...DefaultWebViewOptions.android, hardwareBack: true, pauseMedia: true },
        },
      })
      return true
    }
  } catch {}
  return false
}

export type NativePlatform = "desktop" | "android" | "ios" | null
export function nativePlatform(): NativePlatform {
  if (typeof window === "undefined") return null
  if (window.pilotboxNative) return "desktop"
  if (Capacitor.isNativePlatform()) return Capacitor.getPlatform() as "android" | "ios"
  return null
}
export const isNativeApp = () => nativePlatform() !== null

/** apps completas que só funcionam dentro da app instalada */
export const FULL_APPS: Record<string, { url: string; ua?: string }> = {
  // a versão "TV" do YouTube, feita para comando (só abre se o aparelho parecer uma consola)
  youtube: { url: "https://www.youtube.com/tv", ua: "Mozilla/5.0 (PS4; Leanback Shell) Cobalt/25.lts.40.1035033; compatible; Pilotbox/1.0" },
  spotify: { url: "https://open.spotify.com" },
  twitch: { url: "https://www.twitch.tv" },
  // as lojas abrem dentro da box (a versão do site), não o programa instalado no PC
  epic: { url: "https://store.epicgames.com/pt-PT/free-games" },
  steam: { url: "https://store.steampowered.com/?l=portuguese" },
}

let appOpen = false
/** há uma app ou jogo na nuvem aberto por cima da box (na app de PC) */
export const fullAppOpen = () => appOpen
const closedListeners = new Set<() => void>()
export function onFullAppClosed(cb: () => void) {
  closedListeners.add(cb)
  return () => {
    closedListeners.delete(cb)
  }
}
let wired = false
function wire() {
  if (wired) return
  wired = true
  window.pilotboxNative?.onAppClosed(() => {
    appOpen = false
    closedListeners.forEach((f) => f())
  })
}

/** abre a app completa; devolve false se não for possível (então usa-se a versão do site) */
export async function openFullApp(id: string): Promise<boolean> {
  const app = FULL_APPS[id]
  const p = nativePlatform()
  if (!app || !p) return false
  try {
    if (p === "desktop") {
      wire()
      appOpen = true
      await window.pilotboxNative!.openApp(app.url, id)
      return true
    }
    const { InAppBrowser, DefaultWebViewOptions } = await import("@capacitor/inappbrowser")
    const sub = await InAppBrowser.addListener("browserClosed", () => {
      closedListeners.forEach((f) => f())
      sub.remove()
    })
    await InAppBrowser.openInWebView({
      url: app.url,
      options: {
        ...DefaultWebViewOptions,
        showURL: false,
        showToolbar: false,
        customWebViewUserAgent: app.ua ?? null,
        android: { ...DefaultWebViewOptions.android, hardwareBack: true, pauseMedia: true },
      },
    })
    return true
  } catch {
    return false
  }
}

/** abre as definições de Bluetooth do aparelho; false se não for possível */
export async function openBluetoothSettings(): Promise<boolean> {
  const p = nativePlatform()
  try {
    if (p === "desktop") {
      await window.pilotboxNative!.openBluetooth()
      return true
    }
    if (p === "android" || p === "ios") {
      const { NativeSettings, AndroidSettings, IOSSettings } = await import("capacitor-native-settings")
      await NativeSettings.open({ optionAndroid: AndroidSettings.Bluetooth, optionIOS: IOSSettings.App })
      return true
    }
  } catch {}
  return false
}

export function quitApp() {
  if (window.pilotboxNative) window.pilotboxNative.quit()
  else if (Capacitor.isNativePlatform()) import("@capacitor/app").then(({ App }) => App.exitApp().catch(() => {}))
}

/** Steam / Epic Games instalados neste PC? (só na app de computador) */
export async function getLaunchers(): Promise<Record<string, boolean>> {
  try {
    return (await window.pilotboxNative?.launchers?.()) ?? {}
  } catch {
    return {}
  }
}
export const LAUNCHER_OPEN: Record<string, string> = { steam: "steam://open/bigpicture", epic: "com.epicgames.launcher://store" }
export async function openLauncher(name: string) {
  return (await window.pilotboxNative?.launch?.(LAUNCHER_OPEN[name]).catch(() => false)) ?? false
}
export async function installLauncher(name: string) {
  return (await window.pilotboxNative?.installLauncher?.(name).catch(() => "error" as const)) ?? "error"
}
export function onLauncherDownload(cb: (d: { name: string; p: number }) => void) {
  window.pilotboxNative?.onDownload?.(cb)
}

/** a app de computador descarregou uma versão nova (instala-se ao fechar) */
export function onAppUpdate(cb: (version: string) => void) {
  window.pilotboxNative?.onUpdate?.(cb)
}

/** a loja (Steam/Epic) dentro da box pediu para instalar/abrir no programa do PC */
export function onExternalLauncher(cb: (kind: string) => void) {
  window.pilotboxNative?.onExternal?.(cb)
}

/** Epic Games integrada (só na app de computador para Windows) */
export const epicBridge = () => window.pilotboxNative?.epic
/** marca que há uma página por cima da box (ex.: login da Epic) — o comando fica só para ela */
export function markAppOpen(open = true) {
  wire()
  appOpen = open
}

/** abre uma página dentro da box (por cima do menu), na app de computador */
export async function openInBox(url: string, kind = "page"): Promise<boolean> {
  if (nativePlatform() !== "desktop") return false
  wire()
  appOpen = true
  await window.pilotboxNative!.openApp(url, kind)
  return true
}

export const storageBridge = () => window.pilotboxNative?.storage
