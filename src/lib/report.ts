// Relatório de erros automático: quando algo falha na box, fica registado (sem dados pessoais)
// para ser corrigido sem a pessoa ter de gravar vídeos.
import { fbReady } from "@/lib/fb"

declare const __BUILD__: string
export const BUILD = typeof __BUILD__ === "string" ? __BUILD__ : "dev"
let appVer = ""
const sent = new Set<string>()
let count = 0

export function setAppVersion(v: string) {
  appVer = v
}
/** regista um erro ou falha (no máximo 30 por sessão, sem repetidos) */
export async function report(kind: string, msg: string, extra: Record<string, string | number | boolean | null> = {}) {
  try {
    const key = kind + msg
    if (sent.has(key) || count >= 30 || /localhost|127\.0\.0\.1/.test(location.hostname)) return
    sent.add(key)
    count++
    const fb = await fbReady()
    if (!fb) return
    const platform = (window as { pilotboxNative?: { platform?: string } }).pilotboxNative ? "desktop" : /Android/i.test(navigator.userAgent) ? "android" : "web"
    await fb.f.addDoc(fb.f.collection(fb.db, "logs"), {
      kind: kind.slice(0, 40),
      msg: String(msg).slice(0, 500),
      extra: JSON.stringify(extra).slice(0, 500),
      screen: String((window as { __pbScreen?: string }).__pbScreen ?? "").slice(0, 30),
      build: BUILD,
      app: appVer.slice(0, 20),
      platform,
      at: fb.f.serverTimestamp(),
    })
  } catch {}
}
/** apanha os erros que ninguém tratou */
export function watchErrors() {
  window.addEventListener("error", (e) => report("erro", `${e.message} @ ${String(e.filename).split("/").pop()}:${e.lineno}`))
  window.addEventListener("unhandledrejection", (e) => report("promessa", String((e.reason as Error)?.message ?? e.reason)))
}
