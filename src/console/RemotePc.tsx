// "O meu PC": jogar no PC de casa a partir de qualquer browser (escola, portátil, TV).
// O jogo corre no PC de casa; aqui só chega a imagem e o som, e daqui vai o comando, o teclado e o rato.
import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Gamepad2, Maximize, Monitor, X } from "lucide-react"
import { PcClient, savePc, savedPc, validCode, vkOf } from "@/lib/remotepc"

type St = "form" | "connecting" | "auth" | "ok" | "bad" | "notfound" | "failed" | "closed"

export default function RemotePc() {
  const nav = useNavigate()
  const saved = savedPc()
  const [code, setCode] = useState(saved?.code ?? "")
  const [pin, setPin] = useState(saved?.pin ?? "")
  const [st, setSt] = useState<St>("form")
  const [why, setWhy] = useState("")
  const [padOk, setPadOk] = useState(true)
  const [menu, setMenu] = useState(false)
  const [menuSel, setMenuSel] = useState(0)
  const [stats, setStats] = useState("")
  const video = useRef<HTMLVideoElement>(null)
  const cli = useRef<PcClient | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  useEffect(() => {
    const v = video.current
    if (st === "ok" && v && streamRef.current && v.srcObject !== streamRef.current) {
      v.srcObject = streamRef.current
      v.play().catch(() => {})
    }
  }, [st])
  const menuRef = useRef(false)
  menuRef.current = menu

  function connect() {
    const c = code.trim().toUpperCase()
    if (!validCode(c) || !/^\d{6}$/.test(pin)) {
      setWhy("O código tem 5 letras/números e o PIN 6 números")
      return
    }
    savePc({ code: c, pin })
    cli.current?.close()
    const k = new PcClient()
    cli.current = k
    k.onStream = (s) => {
      streamRef.current = s
      const v = video.current
      if (v && v.srcObject !== s) {
        v.srcObject = s
        v.play().catch(() => {})
      }
    }
    k.onState = (s, info) => {
      setSt(s)
      if (info?.why) setWhy(info.why)
      if (s === "ok") setPadOk(!!info?.pad)
    }
    setWhy("")
    void k.connect(c, pin)
  }
  function leave() {
    cli.current?.close()
    cli.current = null
    setSt("form")
    setMenu(false)
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  }
  useEffect(() => () => cli.current?.close(), [])

  // comando: envia sempre; o botão do meio (PS/Xbox) abre o menu desta página
  useEffect(() => {
    if (st !== "ok") return
    let raf = 0
    let prev = { home: false, a: false, b: false, up: false, down: false }
    const loop = () => {
      const p = cli.current?.pumpPad(true) ?? null
      if (p) {
        const now = { home: p.home, a: p.a, b: p.b, up: p.y < -0.6, down: p.y > 0.6 }
        if (now.home && !prev.home) setMenu((m) => !m)
        if (menuRef.current) {
          if (now.down && !prev.down) setMenuSel((i) => Math.min(2, i + 1))
          if (now.up && !prev.up) setMenuSel((i) => Math.max(0, i - 1))
          if (now.b && !prev.b) setMenu(false)
          if (now.a && !prev.a) document.getElementById(`pcmenu-${menuSelRef.current}`)?.click()
        }
        prev = now
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [st])
  const menuSelRef = useRef(0)
  menuSelRef.current = menuSel

  // teclado (F10 abre o menu desta página; o resto vai para o PC)
  useEffect(() => {
    if (st !== "ok") return
    const down = new Set<number>()
    const kd = (e: KeyboardEvent) => {
      if (e.code === "F10") {
        e.preventDefault()
        if (!e.repeat) setMenu((m) => !m)
        return
      }
      if (menuRef.current) return
      const vk = vkOf(e.code)
      if (vk === null) return
      e.preventDefault()
      if (e.repeat) return
      down.add(vk)
      cli.current?.send({ t: "k", c: vk, d: 1 })
    }
    const ku = (e: KeyboardEvent) => {
      const vk = vkOf(e.code)
      if (vk === null || !down.has(vk)) return
      e.preventDefault()
      down.delete(vk)
      cli.current?.send({ t: "k", c: vk, d: 0 })
    }
    const blur = () => {
      for (const vk of down) cli.current?.send({ t: "k", c: vk, d: 0 })
      down.clear()
    }
    window.addEventListener("keydown", kd)
    window.addEventListener("keyup", ku)
    window.addEventListener("blur", blur)
    return () => {
      blur()
      window.removeEventListener("keydown", kd)
      window.removeEventListener("keyup", ku)
      window.removeEventListener("blur", blur)
    }
  }, [st])

  // atraso e imagens por segundo
  useEffect(() => {
    if (st !== "ok") return
    let lastFrames = 0
    let lastAt = performance.now()
    const id = setInterval(async () => {
      const pc = cli.current?.pc
      if (!pc) return
      const r = await pc.getStats()
      let rtt = 0
      let frames = 0
      let h = 0
      r.forEach((s) => {
        if (s.type === "candidate-pair" && s.state === "succeeded" && s.currentRoundTripTime) rtt = s.currentRoundTripTime * 1000
        if (s.type === "inbound-rtp" && s.kind === "video") {
          frames = s.framesDecoded ?? 0
          h = s.frameHeight ?? 0
        }
      })
      const now = performance.now()
      const fps = Math.round(((frames - lastFrames) * 1000) / (now - lastAt))
      lastFrames = frames
      lastAt = now
      setStats(`${Math.round(rtt)} ms · ${fps} fps · ${h}p`)
    }, 2000)
    return () => clearInterval(id)
  }, [st])

  // rato: posição relativa à imagem do PC
  function toPc(e: React.PointerEvent) {
    const v = video.current
    if (!v || !v.videoWidth) return null
    const r = v.getBoundingClientRect()
    const sc = Math.min(r.width / v.videoWidth, r.height / v.videoHeight)
    const w = v.videoWidth * sc
    const h = v.videoHeight * sc
    const x = (e.clientX - r.left - (r.width - w) / 2) / w
    const y = (e.clientY - r.top - (r.height - h) / 2) / h
    if (x < 0 || y < 0 || x > 1 || y > 1) return null
    return { x: Math.round(x * 65535), y: Math.round(y * 65535) }
  }
  const lastMove = useRef(0)
  const mouse = {
    onPointerMove: (e: React.PointerEvent) => {
      if (menu || e.pointerType !== "mouse") return
      const now = performance.now()
      if (now - lastMove.current < 8) return
      lastMove.current = now
      const p = toPc(e)
      if (p) cli.current?.send({ t: "m", ...p })
    },
    onPointerDown: (e: React.PointerEvent) => {
      if (menu) return
      const p = toPc(e)
      if (!p) return
      cli.current?.send({ t: "m", ...p })
      cli.current?.send({ t: "b", b: e.button === 2 ? 1 : e.button === 1 ? 2 : 0, d: 1 })
    },
    onPointerUp: (e: React.PointerEvent) => {
      if (menu) return
      cli.current?.send({ t: "b", b: e.button === 2 ? 1 : e.button === 1 ? 2 : 0, d: 0 })
    },
    onWheel: (e: React.WheelEvent) => {
      if (!menu) cli.current?.send({ t: "w", d: e.deltaY > 0 ? -120 : 120 })
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  }
  const full = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})

  if (st !== "ok")
    return (
      <div className="grid min-h-dvh place-items-center bg-[#0b0c11] p-6 text-white">
        <video ref={video} className="hidden" playsInline />
        <form
          onSubmit={(e) => {
            e.preventDefault()
            connect()
          }}
          className="w-full max-w-md rounded-3xl bg-white/[.04] p-7 ring-1 ring-white/10"
        >
          <Monitor className="mb-3 size-12 text-mint" />
          <h1 className="text-3xl font-extrabold">O meu PC</h1>
          <p className="mt-2 text-white/60">Joga o que tens instalado no teu PC de casa, aqui, sem instalar nada. O jogo corre no PC de casa e a imagem chega a este ecrã.</p>
          <label className="mt-6 block text-sm font-semibold text-white/60">Código do PC</label>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 5))} placeholder="ABCDE" className="mt-1 h-14 w-full rounded-2xl bg-white/10 px-4 text-center font-logo text-2xl tracking-[.3em] outline-none ring-1 ring-white/15 focus:ring-mint" />
          <label className="mt-4 block text-sm font-semibold text-white/60">PIN</label>
          <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" type="password" placeholder="••••••" className="mt-1 h-14 w-full rounded-2xl bg-white/10 px-4 text-center text-2xl tracking-[.4em] outline-none ring-1 ring-white/15 focus:ring-mint" />
          <button disabled={st === "connecting" || st === "auth"} className="mt-6 h-14 w-full rounded-2xl bg-mint text-lg font-bold text-black disabled:opacity-60">
            {st === "connecting" ? "A procurar o teu PC…" : st === "auth" ? "A entrar…" : "Ligar ao meu PC"}
          </button>
          {(why || ["bad", "notfound", "failed", "closed"].includes(st)) && (
            <p className="mt-4 rounded-xl bg-red-500/10 p-3 text-sm text-red-200">
              {st === "bad" ? "PIN errado." : st === "notfound" ? "Não encontrei esse código. Vê o código no teu PC: Definições → Sistema → O meu PC." : st === "closed" ? "A ligação ao PC terminou." : why}
            </p>
          )}
          <p className="mt-5 text-xs leading-relaxed text-white/40">
            No PC de casa: abre a Pilotbox → Definições → Sistema → <b>O meu PC</b> e liga. Aparece lá o código e o PIN. O PC tem de ficar ligado. Usa o comando, o teclado e o rato deste aparelho. Botão do meio do comando ou F10 = menu.
          </p>
          <button type="button" onClick={() => nav("/tv")} className="mt-4 text-sm text-white/50 underline">
            Voltar à Pilotbox
          </button>
        </form>
      </div>
    )

  return (
    <div className="fixed inset-0 bg-black" style={{ cursor: menu ? "default" : "none" }}>
      <video ref={video} autoPlay playsInline className="size-full object-contain" {...mouse} />
      {!padOk && !menu && <p className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-black/70 px-4 py-1.5 text-xs text-white/70">Teclado e rato a funcionar · para o comando, instala o "comando virtual" no PC de casa (Definições → Sistema)</p>}
      {menu && (
        <div className="absolute inset-0 grid place-items-center bg-black/70 text-white">
          <div className="w-80 rounded-3xl bg-[#16171f] p-5">
            <p className="mb-1 flex items-center gap-2 text-lg font-extrabold">
              <Monitor className="size-5 text-mint" /> O meu PC
            </p>
            <p className="mb-4 text-sm text-white/50">{stats || "a medir…"}</p>
            {[
              { l: "Continuar", i: <Gamepad2 className="size-5" />, f: () => setMenu(false) },
              { l: "Ecrã inteiro", i: <Maximize className="size-5" />, f: () => (full(), setMenu(false)) },
              { l: "Sair", i: <X className="size-5" />, f: leave },
            ].map((o, i) => (
              <button key={o.l} id={`pcmenu-${i}`} onClick={o.f} onMouseEnter={() => setMenuSel(i)} className={`mb-2 flex w-full items-center gap-3 rounded-2xl p-4 text-left font-bold ${menuSel === i ? "bg-white text-black" : "bg-white/[.06]"}`}>
                {o.i} {o.l}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
