import { useEffect, useRef, useState, type ReactNode } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { ImageUp, Maximize, RotateCw, Settings, X } from "lucide-react"
import { EMPTY_PAD, PhoneLink, isLocal, type Btn, type Pad, type ToPhone } from "./net"
import { shrinkImage } from "./profiles"

const NAME_KEY = "playbox:name"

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
  const opts = useRef({ vibrate: true, deadzone: 0.12 })
  const buzz = (n: number) => opts.current.vibrate && navigator.vibrate?.(n)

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
  const hold = (onDown: () => void, onUp: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.stopPropagation()
      try {
        ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
      } catch {}
      onDown()
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.stopPropagation()
      onUp()
    },
    onPointerCancel: onUp,
    onLostPointerCapture: onUp,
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
    <button {...hold(() => press(k, true), () => press(k, false))} className="absolute grid size-[19vmin] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white/10 bg-[#1c1e28] shadow-[0_5px_0_rgba(0,0,0,.45)] transition-transform" style={{ ...style, transform: `translate(-50%,-50%) ${down[k] ? "scale(.88)" : ""}`, background: down[k] ? c : undefined }}>
      <span className="text-[8vmin] font-black leading-none" style={{ color: down[k] ? "#0b0c11" : c }}>
        {sym}
      </span>
      {label && <span className="absolute -bottom-[4.4vmin] whitespace-nowrap text-[3vmin] font-semibold text-white/45">{label}</span>}
    </button>
  )
  const Dir = ({ k, rot, style }: { k: keyof typeof dpad.current; rot: number; style: React.CSSProperties }) => (
    <button {...hold(() => pressDir(k, true), () => pressDir(k, false))} className={`absolute grid h-[15vmin] w-[13vmin] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-[2.5vmin] border-2 border-white/10 ${down[k] ? "bg-white/40" : "bg-[#1c1e28]"}`} style={style}>
      <span className="text-[5vmin] text-white/70" style={{ transform: `rotate(${rot}deg)` }}>
        ▲
      </span>
    </button>
  )
  const Shoulder = ({ k, children, wide }: { k: Btn; children: ReactNode; wide?: boolean }) => (
    <button {...hold(() => press(k, true), () => press(k, false))} className={`h-[12vmin] rounded-[3vmin] border-2 border-white/10 text-[4vmin] font-extrabold ${wide ? "w-[24vmin]" : "w-[20vmin]"} ${down[k] ? "bg-white text-black" : "bg-[#1c1e28] text-white/80"}`}>
      {children}
    </button>
  )
  const Small = ({ k, children, round }: { k: Btn; children: ReactNode; round?: boolean }) => (
    <button {...hold(() => press(k, true), () => press(k, false))} className={`grid place-items-center border-2 border-white/10 font-bold ${round ? "size-[15vmin] rounded-full text-[6vmin]" : "h-[9vmin] rounded-full px-[3.4vmin] text-[3.2vmin]"} ${down[k] ? "bg-white text-black" : "bg-[#1c1e28] text-white/80"}`}>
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
      <div className="pointer-events-none absolute grid size-[30vmin] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-dashed border-white/15" style={rest}>
        <span className="size-[14vmin] rounded-full bg-white/10" />
      </div>
    )

  return (
    <div className="fixed inset-0 touch-none select-none overflow-hidden bg-[#0b0c11] text-white" style={{ WebkitUserSelect: "none", WebkitTouchCallout: "none" }} onContextMenu={(e) => e.preventDefault()}>
      <div className="pointer-events-none absolute inset-0" style={{ background: `radial-gradient(60% 50% at 50% 0%, ${color}33, transparent 70%)` }} />

      {/* zonas dos analógicos (por baixo de tudo) */}
      <div className="absolute bottom-0 left-0 top-[16vmin] w-[42%]" {...stickHandlers("l")} />
      <div className="absolute bottom-0 right-0 top-[16vmin] w-[42%]" {...stickHandlers("r")} />
      <StickView s={sticks.l} rest={{ left: "27%", top: "76%" }} />
      <StickView s={sticks.r} rest={{ left: "73%", top: "76%" }} />

      {/* gatilhos */}
      <div className="absolute left-[3vmin] top-[3vmin] flex gap-[2vmin]">
        <Shoulder k="l2">L2</Shoulder>
        <Shoulder k="l1">L1</Shoulder>
      </div>
      <div className="absolute right-[3vmin] top-[3vmin] flex gap-[2vmin]">
        <Shoulder k="r1">R1</Shoulder>
        <Shoulder k="r2" wide>
          R2{inGame && <span className="ml-1 text-[2.6vmin] font-semibold opacity-60">correr</span>}
        </Shoulder>
      </div>

      {/* centro: estado e botões do meio */}
      <div className="absolute left-1/2 top-[3vmin] flex -translate-x-1/2 flex-col items-center">
        <div className="flex items-center gap-[2vmin]">
          <span className="grid size-[9vmin] place-items-center rounded-full text-[4.6vmin] font-black text-black" style={{ background: color }}>
            {me ? me.slot + 1 : "…"}
          </span>
          <div className="max-w-[28vw] leading-tight">
            <p className="truncate text-[4vmin] font-bold">{me?.name ?? name}</p>
            <p className="truncate text-[2.8vmin] text-white/55">
              {state === "open" ? (inGame ? "A jogar" : mode === "end" ? "Fim do jogo" : "No menu") : state === "connecting" ? "A ligar à TV…" : state === "error" ? "Consola não encontrada" : "Ligação perdida"}
              {link.current?.via === "relay" && " · lenta"}
              {ms !== null && state === "open" && <span className={ms < 60 ? "text-emerald-300" : ms < 150 ? "text-amber-300" : "text-red-300"}> · {ms} ms</span>}
            </p>
          </div>
        </div>
        {/* barra de luz como no comando */}
        <span className="mt-[2vmin] h-[1.2vmin] w-[30vmin] rounded-full" style={{ background: color, boxShadow: `0 0 18px ${color}` }} />
      </div>
      <div className="absolute left-1/2 top-[44%] flex -translate-x-1/2 -translate-y-1/2 items-center gap-[4vmin]">
        <Small k="select">CREATE</Small>
        <Small k="home" round>
          <img src="/logo.svg" alt="Início" className="size-[8vmin]" />
        </Small>
        <Small k="start">OPTIONS ☰</Small>
      </div>
      <div className="absolute bottom-[3vmin] left-1/2 flex -translate-x-1/2 gap-[3vmin]">
        <button onClick={() => setSheet(true)} className="grid size-[10vmin] place-items-center rounded-full bg-white/10" aria-label="Definições do comando">
          <Settings className="size-[5vmin]" />
        </button>
        <button onClick={goFull} className="grid size-[10vmin] place-items-center rounded-full bg-white/10" aria-label="Ecrã inteiro">
          <Maximize className="size-[5vmin]" />
        </button>
      </div>

      {/* cruz */}
      <div className="absolute left-[18%] top-[45%]">
        <Dir k="up" rot={0} style={{ left: 0, top: "-12vmin" }} />
        <Dir k="down" rot={180} style={{ left: 0, top: "12vmin" }} />
        <Dir k="left" rot={-90} style={{ left: "-12vmin", top: 0 }} />
        <Dir k="right" rot={90} style={{ left: "12vmin", top: 0 }} />
      </div>

      {/* botões de ação */}
      <div className="absolute right-[18%] top-[45%]">
        <Face k="d" sym="△" c="#5ee8b0" style={{ left: 0, top: "-15vmin" }} />
        <Face k="c" sym="□" c="#ff9be0" style={{ left: "-15vmin", top: 0 }} />
        <Face k="b" sym="○" c="#ff7a7a" style={{ left: "15vmin", top: 0 }} label={inGame ? "correr" : "voltar"} />
        <Face k="a" sym="✕" c="#8fb4ff" style={{ left: 0, top: "15vmin" }} label={inGame ? "chutar" : "escolher"} />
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
