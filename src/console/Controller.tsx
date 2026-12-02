import { useEffect, useRef, useState, type ReactNode } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { ImageUp, Maximize, RotateCw, Settings, X } from "lucide-react"
import { EMPTY_PAD, PhoneLink, isLocal, type Btn, type Pad, type ToPhone } from "./net"
import { shrinkImage } from "./profiles"

const NAME_KEY = "playbox:name"
const TILT_KEY = "playbox:tilt"
const VIB_KEY = "playbox:vib"

/** vibrações com "forma": toque curto, pancada, golo/explosão em pulsos */
function pattern(ms: number): number | number[] {
  if (ms >= 250) return [Math.round(ms * 0.45), 70, Math.round(ms * 0.3), 60, Math.round(ms * 0.25)]
  if (ms >= 60) return [ms, 40, Math.round(ms / 2)]
  return ms
}

function JoinForm() {
  const nav = useNavigate()
  const [code, setCode] = useState("")
  return (
    <div className="grid min-h-dvh place-items-center bg-[#0b0c11] p-6 text-white">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (code.length === 5) nav(`/c/${code}${isLocal() ? "?local=1" : ""}`)
        }}
        className="w-full max-w-sm text-center"
      >
        <img src="/logo.svg" alt="" className="mx-auto mb-3 size-16" />
        <p className="font-logo text-2xl uppercase">
          Pilot<span className="text-mint">box</span>
        </p>
        <p className="mb-6 mt-2 text-white/60">Escreve o código que aparece na TV</p>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5))}
          autoFocus
          inputMode="text"
          placeholder="ABCDE"
          className="h-16 w-full rounded-2xl border border-white/15 bg-white/5 text-center font-logo text-3xl tracking-[.3em] outline-none focus:border-white/40"
        />
        <button className="mt-4 h-14 w-full rounded-2xl bg-[#19e3b1] text-lg font-bold text-black">Entrar</button>
      </form>
    </div>
  )
}

export default function Controller() {
  const { code } = useParams()
  if (!code) return <JoinForm />
  return <Gamepad code={code.toUpperCase()} />
}

const goFull = () => {
  document.documentElement.requestFullscreen?.().catch(() => {})
  ;(screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.("landscape").catch(() => {})
}

type Stick = { id: number; cx: number; cy: number; dx: number; dy: number } | null

function Gamepad({ code }: { code: string }) {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) || "")
  const [ready, setReady] = useState(!!name)
  const [state, setState] = useState<"connecting" | "open" | "closed" | "error">("connecting")
  const [me, setMe] = useState<{ slot: number; color: string; team: number; name: string } | null>(null)
  const [mode, setMode] = useState<"menu" | "game" | "end">("menu")
  const [full, setFull] = useState(false)
  const [portrait, setPortrait] = useState(false)
  const [portraitOk, setPortraitOk] = useState(false)
  const [kicked, setKicked] = useState(false)
  const [ms, setMs] = useState<number | null>(null)
  const [sheet, setSheet] = useState(false)
  const [typing, setTyping] = useState<{ text: string; label: string } | null>(null)
  const [imgState, setImgState] = useState<"" | "a enviar" | "enviada" | string>("")
  const [down, setDown] = useState<Partial<Record<Btn | "up" | "down" | "left" | "right", boolean>>>({})
  const [sticks, setSticks] = useState<{ l: Stick; r: Stick }>({ l: null, r: null })
  const link = useRef<PhoneLink | null>(null)
  const pad = useRef<Pad>({ ...EMPTY_PAD })
  const dpad = useRef({ up: false, down: false, left: false, right: false })
  const stickRef = useRef<{ l: Stick; r: Stick }>({ l: null, r: null })
  const held = useRef(new Map<number, () => void>())
  useEffect(() => {
    const up = (e: PointerEvent) => {
      const f = held.current.get(e.pointerId)
      if (f) {
        held.current.delete(e.pointerId)
        f()
      }
    }
    const all = () => {
      for (const f of held.current.values()) f()
      held.current.clear()
    }
    const vis = () => document.hidden && all()
    window.addEventListener("pointerup", up, true)
    window.addEventListener("pointercancel", up, true)
    window.addEventListener("blur", all)
    document.addEventListener("visibilitychange", vis)
    return () => {
      window.removeEventListener("pointerup", up, true)
      window.removeEventListener("pointercancel", up, true)
      window.removeEventListener("blur", all)
      document.removeEventListener("visibilitychange", vis)
    }
  }, [])
  const opts = useRef({ vibrate: true, deadzone: 0.12 })
  const [vib, setVib] = useState(() => localStorage.getItem(VIB_KEY) !== "0")
  const vibRef = useRef(vib)
  vibRef.current = vib
  const buzz = (n: number) => opts.current.vibrate && vibRef.current && navigator.vibrate?.(pattern(n))
  // giroscópio: inclinar o telemóvel como um volante mexe o analógico esquerdo
  const [tilt, setTilt] = useState(() => localStorage.getItem(TILT_KEY) === "1")
  const tiltX = useRef(0)
  useEffect(() => {
    if (!tilt) {
      tiltX.current = 0
      return
    }
    const on = (e: DeviceOrientationEvent) => {
      const angle = screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0
      const raw = angle === 90 ? (e.beta ?? 0) : angle === 270 || angle === -90 ? -(e.beta ?? 0) : (e.gamma ?? 0)
      const v = Math.max(-1, Math.min(1, raw / 28))
      tiltX.current = Math.abs(v) < 0.12 ? 0 : v
    }
    window.addEventListener("deviceorientation", on)
    return () => window.removeEventListener("deviceorientation", on)
  }, [tilt])
  async function toggleTilt() {
    if (!tilt) {
      const D = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }
      if (D?.requestPermission) {
        try {
          if ((await D.requestPermission()) !== "granted") return
        } catch {
          return
        }
      }
    }
    localStorage.setItem(TILT_KEY, tilt ? "0" : "1")
    setTilt(!tilt)
    buzz(30)
  }

  useEffect(() => {
    const check = () => setPortrait(window.innerHeight > window.innerWidth)
    check()
    window.addEventListener("resize", check)
    return () => window.removeEventListener("resize", check)
  }, [])

  // ligação à TV
  useEffect(() => {
    if (!ready) return
    const l = new PhoneLink(code, name || "Jogador")
    link.current = l
    l.onState = setState
    l.onMsg = (m: ToPhone) => {
      if (m.t === "welcome") setMe(m)
      if (m.t === "screen") setMode(m.mode)
      if (m.t === "buzz") buzz(m.ms)
      if (m.t === "full") setFull(true)
      if (m.t === "kicked") {
        setKicked(true)
        l.close()
      }
      if (m.t === "cfg") opts.current = { vibrate: m.vibrate, deadzone: Math.max(0.05, m.deadzone) }
      if (m.t === "typing") setTyping(m.on ? { text: m.text ?? "", label: m.label ?? "Escrever" } : null)
      if (m.t === "imgok") setImgState("enviada")
      if (m.t === "imgfail") setImgState(m.why)
      if (m.t === "pong") {
        const rtt = Math.round(performance.now() - m.at)
        setMs(rtt)
        l.send({ t: "lat", ms: rtt })
      }
    }
    l.connect().catch(() => setState("error"))
    let lock: WakeLockSentinel | null = null
    navigator.wakeLock?.request("screen").then((w) => (lock = w)).catch(() => {})
    // envia o estado: logo que muda, e de 100 em 100 ms para não se perder nada
    let lastSent = ""
    let lastAt = 0
    const id = setInterval(() => {
      const p = merged()
      const s = JSON.stringify(p)
      const now = performance.now()
      if (s === lastSent && now - lastAt < 100) return
      lastSent = s
      lastAt = now
      l.send({ t: "pad", p })
    }, 16)
    const pingId = setInterval(() => l.send({ t: "ping", at: performance.now() }), 2000)
    return () => {
      clearInterval(id)
      clearInterval(pingId)
      lock?.release().catch(() => {})
      l.close()
    }
  }, [ready, code]) // eslint-disable-line react-hooks/exhaustive-deps

  /** analógico esquerdo + cruz juntos (a cruz manda quando está carregada) */
  function merged(): Pad {
    const p = { ...pad.current }
    const d = dpad.current
    if (!stickRef.current.l && tiltX.current) p.x = tiltX.current
    if (d.left || d.right) p.x = d.left ? -1 : 1
    if (d.up || d.down) p.y = d.up ? -1 : 1
    return p
  }

  if (!ready)
    return (
      <div className="grid min-h-dvh place-items-center bg-[#0b0c11] p-6 text-white">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const n = name.trim().slice(0, 14) || "Jogador"
            localStorage.setItem(NAME_KEY, n)
            setName(n)
            setReady(true)
            goFull()
          }}
          className="w-full max-w-sm text-center"
        >
          <p className="mb-1 text-white/60">Consola {code}</p>
          <p className="mb-5 text-2xl font-bold">Como te chamas?</p>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={14} autoFocus placeholder="O teu nome" className="h-14 w-full rounded-2xl border border-white/15 bg-white/5 px-4 text-center text-xl outline-none focus:border-white/40" />
          <button className="mt-4 h-14 w-full rounded-2xl bg-[#19e3b1] text-lg font-bold text-black">Ligar à TV</button>
          <p className="mt-4 text-sm text-white/45">O comando funciona melhor com o telemóvel deitado.</p>
        </form>
      </div>
    )

  // ---- botões
  const press = (k: Btn, v: boolean) => {
    pad.current[k] = v
    setDown((d) => ({ ...d, [k]: v }))
    if (v) buzz(10)
  }
  const pressDir = (k: keyof typeof dpad.current, v: boolean) => {
    dpad.current[k] = v
    setDown((d) => ({ ...d, [k]: v }))
    if (v) buzz(8)
  }
  // cada dedo que carrega num botão fica registado: quando esse dedo sai (em qualquer sítio do ecrã), o botão solta.
  // os botões são redesenhados quando carregas, por isso o "soltar" do próprio botão às vezes perdia-se e a tecla ficava presa.
  const hold = (onDown: () => void, onUp: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.stopPropagation()
      e.preventDefault()
      held.current.get(e.pointerId)?.()
      held.current.set(e.pointerId, onUp)
      onDown()
    },
  })

  // ---- analógicos flutuantes: tocas em qualquer sítio livre do lado esquerdo/direito
  const R = 56
  const stickHandlers = (side: "l" | "r") => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (stickRef.current[side]) return
      try {
        ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
      } catch {}
      stickRef.current[side] = { id: e.pointerId, cx: e.clientX, cy: e.clientY, dx: 0, dy: 0 }
      setSticks({ ...stickRef.current })
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = stickRef.current[side]
      if (!s || s.id !== e.pointerId) return
      let dx = e.clientX - s.cx
      let dy = e.clientY - s.cy
      const d = Math.hypot(dx, dy)
      if (d > R) {
        dx = (dx / d) * R
        dy = (dy / d) * R
      }
      const dz = opts.current.deadzone
      const nx = Math.abs(dx / R) < dz ? 0 : dx / R
      const ny = Math.abs(dy / R) < dz ? 0 : dy / R
      if (side === "l") {
        pad.current.x = nx
        pad.current.y = ny
      } else {
        pad.current.rx = nx
        pad.current.ry = ny
      }
      stickRef.current[side] = { ...s, dx, dy }
      setSticks({ ...stickRef.current })
    },
    onPointerUp: (e: React.PointerEvent) => endStick(side, e.pointerId),
    onPointerCancel: (e: React.PointerEvent) => endStick(side, e.pointerId),
  })
  const endStick = (side: "l" | "r", id: number) => {
    if (stickRef.current[side]?.id !== id) return
    stickRef.current[side] = null
    if (side === "l") pad.current.x = pad.current.y = 0
    else pad.current.rx = pad.current.ry = 0
    setSticks({ ...stickRef.current })
  }

  async function sendImage(f: File | undefined) {
    const l = link.current
    if (!f || !l) return
    if (!l.canSendBig) return setImgState("A ligação está lenta. Tenta outra vez daqui a pouco.")
    setImgState("a enviar")
    try {
      const data = await shrinkImage(f, 1600, 0.8)
      const size = 12000
      const n = Math.ceil(data.length / size)
      const id = Math.random().toString(36).slice(2, 8)
      for (let i = 0; i < n; i++) {
        if (!l.sendRel({ t: "img", id, i, n, data: data.slice(i * size, (i + 1) * size) })) throw new Error("canal")
        if (i % 8 === 7) await new Promise((r) => setTimeout(r, 20))
      }
    } catch {
      setImgState("Não consegui enviar a imagem.")
    }
  }

  const color = me?.color ?? "#19e3b1"
  const inGame = mode === "game"

  // peças de desenho
  const Face = ({ k, sym, c, label, style }: { k: Btn; sym: string; c: string; label?: string; style: React.CSSProperties }) => (
    <button {...hold(() => press(k, true), () => press(k, false))} className="absolute grid size-[18dvmin] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[radial-gradient(circle_at_35%_30%,#3a3c46,#121318_70%)] shadow-[0_0.8dvmin_0_#9aa0ab,0_1.4dvmin_2dvmin_rgba(0,0,0,.35)] transition-transform" style={{ ...style, transform: `translate(-50%,-50%) ${down[k] ? "scale(.9) translateY(.6dvmin)" : ""}`, background: down[k] ? c : undefined }}>
      <span className="text-[8dvmin] font-black leading-none" style={{ color: down[k] ? "#0b0c11" : c }}>
        {sym}
      </span>
      {label && <span className="absolute -bottom-[4.6dvmin] whitespace-nowrap text-[2.8dvmin] font-bold text-black/40">{label}</span>}
    </button>
  )
  const Dir = ({ k, rot, style }: { k: keyof typeof dpad.current; rot: number; style: React.CSSProperties }) => (
    <button {...hold(() => pressDir(k, true), () => pressDir(k, false))} className={`absolute grid h-[14dvmin] w-[12dvmin] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-[2.5dvmin] shadow-[0_0.7dvmin_0_#9aa0ab] ${down[k] ? "translate-y-[.5dvmin] bg-[#4b4e5a]" : "bg-[linear-gradient(#2c2e37,#16171d)]"}`} style={style}>
      <span className="text-[4.4dvmin] text-white/60" style={{ transform: `rotate(${rot}deg)` }}>
        ▲
      </span>
    </button>
  )
  const Shoulder = ({ k, children, wide }: { k: Btn; children: ReactNode; wide?: boolean }) => (
    <button {...hold(() => press(k, true), () => press(k, false))} className={`h-[12dvmin] rounded-t-[5dvmin] rounded-b-[2dvmin] text-[4dvmin] font-extrabold shadow-[inset_0_-1dvmin_0_rgba(0,0,0,.12)] ${wide ? "w-[24dvmin]" : "w-[20dvmin]"} ${down[k] ? "bg-[#9aa0ab] text-black" : "bg-[linear-gradient(#ffffff,#d9dce3)] text-black/70"}`}>
      {children}
    </button>
  )
  const Small = ({ k, children, round }: { k: Btn; children: ReactNode; round?: boolean }) => (
    <button {...hold(() => press(k, true), () => press(k, false))} className={`grid place-items-center font-bold ${round ? "size-[13dvmin] rounded-full text-[6dvmin]" : "h-[8dvmin] rounded-full px-[3dvmin] text-[2.8dvmin]"} ${down[k] ? "bg-[#9aa0ab] text-black" : "bg-[#17181e] text-white/75"} shadow-[0_0.5dvmin_0_#9aa0ab]`}>
      {children}
    </button>
  )
  const StickView = ({ s, rest }: { s: Stick; rest: React.CSSProperties }) =>
    s ? (
      <>
        <div className="pointer-events-none fixed size-[112px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/25 bg-white/5" style={{ left: s.cx, top: s.cy }} />
        <div className="pointer-events-none fixed size-[60px] -translate-x-1/2 -translate-y-1/2 rounded-full shadow-xl" style={{ left: s.cx + s.dx, top: s.cy + s.dy, background: color }} />
      </>
    ) : (
      <div className="pointer-events-none absolute grid size-[24dvmin] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[#101116] shadow-[inset_0_1dvmin_2dvmin_rgba(0,0,0,.6),0_0.6dvmin_0_#9aa0ab]" style={rest}>
        <span className="grid size-[16dvmin] place-items-center rounded-full bg-[radial-gradient(circle_at_40%_35%,#3b3d47,#16171c)]">
          <span className="size-[11dvmin] rounded-full border-[0.6dvmin] border-white/5" />
        </span>
      </div>
    )

  return (
    <div className="fixed inset-0 touch-none select-none overflow-hidden bg-[#0b0c11] text-white" style={{ WebkitUserSelect: "none", WebkitTouchCallout: "none" }} onContextMenu={(e) => e.preventDefault()}>
      <div className="pointer-events-none absolute inset-0" style={{ background: `radial-gradient(60% 50% at 50% 0%, ${color}33, transparent 70%)` }} />
      {/* corpo do comando (estilo DualSense) */}
      <div className="pointer-events-none absolute inset-x-[1.5dvmin] bottom-[1.5dvmin] top-[13dvmin] rounded-[10dvmin] bg-[linear-gradient(170deg,#ffffff,#e4e6eb_55%,#cfd3da)] shadow-[0_2dvmin_5dvmin_rgba(0,0,0,.6)]" />
      <div className="pointer-events-none absolute bottom-[1.5dvmin] left-1/2 h-[30dvmin] w-[46dvmin] -translate-x-1/2 rounded-t-[8dvmin] rounded-b-[10dvmin] bg-[linear-gradient(#1a1b21,#0d0e12)]" />

      {/* zonas dos analógicos (por baixo de tudo) */}
      <div className="absolute bottom-0 left-0 top-[16dvmin] w-[42%]" {...stickHandlers("l")} />
      <div className="absolute bottom-0 right-0 top-[16dvmin] w-[42%]" {...stickHandlers("r")} />
      <StickView s={sticks.l} rest={{ left: "27%", top: "76%" }} />
      <StickView s={sticks.r} rest={{ left: "73%", top: "76%" }} />

      {/* gatilhos */}
      <div className="absolute left-[3dvmin] top-[3dvmin] flex gap-[2dvmin]">
        <Shoulder k="l2">L2</Shoulder>
        <Shoulder k="l1">L1</Shoulder>
      </div>
      <div className="absolute right-[3dvmin] top-[3dvmin] flex gap-[2dvmin]">
        <Shoulder k="r1">R1</Shoulder>
        <Shoulder k="r2" wide>
          R2{inGame && <span className="ml-1 text-[2.6dvmin] font-semibold opacity-60">correr</span>}
        </Shoulder>
      </div>

      {/* centro: estado e botões do meio */}
      <div className="absolute left-1/2 top-[15dvmin] flex h-[22dvmin] w-[48dvmin] -translate-x-1/2 flex-col items-center justify-center rounded-[3dvmin] bg-[linear-gradient(#26272e,#121317)] shadow-[inset_0_0.4dvmin_0_rgba(255,255,255,.08),0_0.6dvmin_0_#9aa0ab]">
        <span className="absolute -left-[1.2dvmin] top-[2dvmin] bottom-[2dvmin] w-[0.9dvmin] rounded-full" style={{ background: color, boxShadow: `0 0 14px ${color}` }} />
        <span className="absolute -right-[1.2dvmin] top-[2dvmin] bottom-[2dvmin] w-[0.9dvmin] rounded-full" style={{ background: color, boxShadow: `0 0 14px ${color}` }} />
        <div className="flex items-center gap-[2dvmin]">
          <span className="grid size-[9dvmin] place-items-center rounded-full text-[4.6dvmin] font-black text-black" style={{ background: color }}>
            {me ? me.slot + 1 : "…"}
          </span>
          <div className="max-w-[28vw] leading-tight">
            <p className="truncate text-[4dvmin] font-bold">{me?.name ?? name}</p>
            <p className="truncate text-[2.8dvmin] text-white/55">
              {state === "open" ? (inGame ? "A jogar" : mode === "end" ? "Fim do jogo" : "No menu") : state === "connecting" ? "A ligar à TV…" : state === "error" ? "Consola não encontrada" : "Ligação perdida"}
              {link.current?.via === "relay" && " · lenta"}
              {ms !== null && state === "open" && <span className={ms < 60 ? "text-emerald-300" : ms < 150 ? "text-amber-300" : "text-red-300"}> · {ms} ms</span>}
            </p>
          </div>
        </div>
        {tilt && <p className="mt-[1dvmin] text-[2.4dvmin] font-semibold text-white/45">Inclinar para virar: ligado</p>}
      </div>
      <div className="absolute left-[calc(50%-42dvmin)] top-[22dvmin]">
        <Small k="select">CREATE</Small>
      </div>
      <div className="absolute right-[calc(50%-35dvmin)] top-[22dvmin]">
        <Small k="start">☰</Small>
      </div>
      <div className="absolute left-1/2 top-[54%] -translate-x-1/2 -translate-y-1/2">
        <Small k="home" round>
          <img src="/logo.svg" alt="Início" className="size-[7dvmin]" />
        </Small>
      </div>
      <div className="absolute bottom-[3dvmin] left-1/2 flex -translate-x-1/2 gap-[3dvmin]">
        <button onClick={() => setSheet(true)} className="grid size-[10dvmin] place-items-center rounded-full bg-white/10" aria-label="Definições do comando">
          <Settings className="size-[5dvmin]" />
        </button>
        <button onClick={goFull} className="grid size-[10dvmin] place-items-center rounded-full bg-white/10" aria-label="Ecrã inteiro">
          <Maximize className="size-[5dvmin]" />
        </button>
      </div>

      {/* cruz */}
      <div className="absolute left-[18%] top-[49%]">
        <Dir k="up" rot={0} style={{ left: 0, top: "-12dvmin" }} />
        <Dir k="down" rot={180} style={{ left: 0, top: "12dvmin" }} />
        <Dir k="left" rot={-90} style={{ left: "-12dvmin", top: 0 }} />
        <Dir k="right" rot={90} style={{ left: "12dvmin", top: 0 }} />
      </div>

      {/* botões de ação */}
      <div className="absolute right-[18%] top-[49%]">
        <Face k="d" sym="△" c="#3ee6a8" style={{ left: 0, top: "-15dvmin" }} />
        <Face k="c" sym="□" c="#ff9be0" style={{ left: "-15dvmin", top: 0 }} />
        <Face k="b" sym="○" c="#ff5a6a" style={{ left: "15dvmin", top: 0 }} label={inGame ? "correr" : "voltar"} />
        <Face k="a" sym="✕" c="#7ea8ff" style={{ left: 0, top: "15dvmin" }} label={inGame ? "chutar" : "escolher"} />
      </div>

      {/* escrever na TV (pesquisas) */}
      {typing && (
        <form
          className="absolute inset-x-0 top-0 z-30 flex items-center gap-2 bg-[#16171f]/95 p-3 shadow-2xl backdrop-blur"
          onPointerDown={(e) => e.stopPropagation()}
          onSubmit={(e) => {
            e.preventDefault()
            const v = (new FormData(e.currentTarget).get("q") as string) ?? ""
            link.current?.send({ t: "text", v, done: true })
            setTyping(null)
          }}
        >
          <input
            name="q"
            defaultValue={typing.text}
            autoFocus
            enterKeyHint="search"
            placeholder={typing.label}
            onChange={(e) => link.current?.send({ t: "text", v: e.target.value })}
            className="h-12 min-w-0 flex-1 rounded-xl bg-white/10 px-4 text-lg outline-none ring-1 ring-white/15 focus:ring-mint"
          />
          <button className="h-12 rounded-xl bg-mint px-5 font-bold text-black">Pesquisar</button>
        </form>
      )}

      {/* avisos */}
      {kicked && <div className="absolute inset-0 z-30 grid place-items-center bg-black/85 p-6 text-center text-lg font-bold">Este comando foi desligado na consola.</div>}
      {full && <div className="absolute inset-0 z-30 grid place-items-center bg-black/85 p-6 text-center text-lg font-bold">A consola já tem 8 comandos ligados.</div>}
      {portrait && !portraitOk && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-5 bg-[#0b0c11]/95 p-8 text-center">
          <RotateCw className="size-14 animate-[spin_3s_linear_infinite] text-mint" />
          <p className="text-2xl font-extrabold">Deita o telemóvel</p>
          <p className="text-white/60">O comando tem todos os botões de um comando de consola e precisa do ecrã na horizontal.</p>
          <button onClick={goFull} className="h-14 w-full max-w-xs rounded-2xl bg-mint text-lg font-bold text-black">
            Ecrã inteiro e rodar
          </button>
          <button onClick={() => setPortraitOk(true)} className="text-sm text-white/50 underline">
            Usar assim mesmo
          </button>
        </div>
      )}
      {sheet && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-black/70 p-4" onPointerDown={(e) => e.stopPropagation()}>
          <div className="w-full max-w-md rounded-3xl bg-[#16171f] p-5">
            <div className="mb-4 flex items-center">
              <p className="text-lg font-extrabold">Comando</p>
              <button onClick={() => setSheet(false)} className="ml-auto grid size-9 place-items-center rounded-full bg-white/10" aria-label="Fechar">
                <X className="size-5" />
              </button>
            </div>
            <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/[.06] p-4">
              <ImageUp className="size-6 text-mint" />
              <span className="flex-1">
                <span className="block font-bold">Imagem de fundo da TV</span>
                <span className="block text-sm text-white/55">
                  {imgState === "a enviar" ? "A enviar…" : imgState === "enviada" ? "Enviada! Já está no fundo da TV." : imgState || "Escolhe uma foto do telemóvel"}
                </span>
              </span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => (sendImage(e.target.files?.[0]), (e.target.value = ""))} />
            </label>
            <button onClick={toggleTilt} className="mb-2 flex w-full items-center gap-3 rounded-2xl bg-white/[.06] p-4 text-left">
              <span className="flex-1">
                <span className="block font-bold">Inclinar para virar</span>
                <span className="block text-sm text-white/55">Usa o giroscópio: inclina o telemóvel como um volante (ótimo nas corridas)</span>
              </span>
              <span className={`h-7 w-12 rounded-full p-1 transition ${tilt ? "bg-mint" : "bg-white/20"}`}>
                <span className={`block size-5 rounded-full bg-white transition ${tilt ? "translate-x-5" : ""}`} />
              </span>
            </button>
            <button
              onClick={() => {
                localStorage.setItem(VIB_KEY, vib ? "0" : "1")
                setVib(!vib)
                if (!vib) navigator.vibrate?.(pattern(300))
              }}
              className="mb-2 flex w-full items-center gap-3 rounded-2xl bg-white/[.06] p-4 text-left"
            >
              <span className="flex-1">
                <span className="block font-bold">Vibração</span>
                <span className="block text-sm text-white/55">{"vibrate" in navigator ? "Treme ao chutar, bater e marcar golo" : "Este telemóvel não deixa o browser vibrar (iPhone)"}</span>
              </span>
              <span className={`h-7 w-12 rounded-full p-1 transition ${vib ? "bg-mint" : "bg-white/20"}`}>
                <span className={`block size-5 rounded-full bg-white transition ${vib ? "translate-x-5" : ""}`} />
              </span>
            </button>
            <button
              onClick={() => {
                const n = prompt("O teu nome", name)?.trim().slice(0, 14)
                if (!n) return
                localStorage.setItem(NAME_KEY, n)
                setName(n)
                link.current?.send({ t: "hello", name: n })
              }}
              className="mt-2 w-full rounded-2xl bg-white/[.06] p-4 text-left font-bold"
            >
              Mudar o meu nome <span className="font-normal text-white/55">({name})</span>
            </button>
            <p className="mt-4 text-xs leading-relaxed text-white/45">✕ escolher · ○ voltar · ☰ opções · botão do meio: centro de controlo. Toca em qualquer sítio livre de cada lado para usar os analógicos.</p>
          </div>
        </div>
      )}
    </div>
  )
}
