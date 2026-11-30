// Instalar a Pilotbox como app (Android, Windows, Mac, ChromeOS; no iPhone é pelo botão Partilhar)
import { createStore } from "@/lib/mini-store"

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> }
let deferred: BIPEvent | null = null
export const canInstall = createStore(false)
export const installed = createStore(false)

export const isStandalone = () => matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
export const isWindows = () => /windows/i.test(navigator.userAgent)
export const isAndroid = () => /android/i.test(navigator.userAgent)

if (typeof window !== "undefined") {
  installed.set(isStandalone())
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault()
    deferred = e as BIPEvent
    canInstall.set(true)
  })
  window.addEventListener("appinstalled", () => {
    deferred = null
    canInstall.set(false)
    installed.set(true)
  })
}

/** mostra a janela de instalação do sistema; devolve false se não for possível neste browser */
export async function install() {
  if (!deferred) return false
  await deferred.prompt()
  const r = await deferred.userChoice
  deferred = null
  canInstall.set(false)
  return r.outcome === "accepted"
}
