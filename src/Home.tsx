import { useState } from "react"
import { Link, Navigate } from "react-router-dom"
import { Apple, Bluetooth, Cable, Check, Download, Gamepad2, Laptop, MonitorSmartphone, Share, Smartphone, SquarePlus, Tv } from "lucide-react"
import { canInstall, install, installed, isAndroid, isIOS, isWindows } from "@/lib/install"
import { useStore } from "@/lib/mini-store"
import { isNativeApp } from "@/lib/native"

const REL = "https://github.com/helderbarros360-hub/pilotbox/releases/latest"
const DL = {
  android: `${REL}/download/Pilotbox-android.apk`,
  windows: `${REL}/download/Pilotbox-win-x64.exe`,
  mac: `${REL}/download/Pilotbox-mac-arm64.dmg`,
  linux: `${REL}/download/Pilotbox-linux-x86_64.AppImage`,
  all: REL,
}

type Plat = "windows" | "android" | "mac" | "linux" | "ios" | "other"
function detectPlat(): Plat {
  if (isIOS()) return "ios"
  if (isAndroid()) return "android"
  if (isWindows()) return "windows"
  const ua = navigator.userAgent
  if (/Macintosh|Mac OS X/i.test(ua)) return "mac"
  if (/Linux|X11|CrOS/i.test(ua)) return "linux"
  return "other"
}
const PLAT_INFO: Record<Plat, { name: string; size?: string; url?: string }> = {
  windows: { name: "Windows", size: "115 MB", url: DL.windows },
  android: { name: "Android", size: "10 MB", url: DL.android },
  mac: { name: "Mac (chip Apple)", size: "114 MB", url: DL.mac },
  linux: { name: "Linux", size: "119 MB", url: DL.linux },
  ios: { name: "iPhone e iPad" },
  other: { name: "este aparelho" },
}

// Página da Pilotbox: instalar a box neste aparelho, ou usar o telemóvel como comando
export default function Home() {
  const can = useStore(canInstall)
  const done = useStore(installed)
  const [help, setHelp] = useState(false)
  const ios = isIOS()
  const plat = detectPlat()
  const info = PLAT_INFO[plat]
  // na app instalada, entra logo na box
  if (isNativeApp()) return <Navigate to="/tv" replace />

  const onInstall = async () => {
    if (can) await install()
    else setHelp(true)
  }

  return (
    <div className="relative min-h-dvh overflow-hidden bg-bg text-white">
      <div className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-40" style={{ backgroundImage: "url(/wallpapers/aurora.svg)" }} />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-bg/60 to-bg" />

      <div className="relative mx-auto max-w-5xl px-6 pb-20 pt-14">
        <header className="text-center">
          <img src="/logo.svg" alt="" className="mx-auto size-24" />
          <h1 className="mt-5 font-logo text-5xl uppercase sm:text-6xl">
            Pilot<span className="text-mint">box</span>
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-lg text-white/75">A tua consola em qualquer aparelho. Instala no PC, no portátil, na TV, no tablet ou no telemóvel e esse aparelho passa a ser a box.</p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            {done ? (
              <Link to="/tv" className="flex h-14 items-center gap-2 rounded-2xl bg-mint px-7 text-lg font-extrabold text-black">
                <Tv className="size-6" /> Abrir a box
              </Link>
            ) : (
              info.url ? (
                // descarrega logo a app certa para este aparelho
                <a href={info.url} onClick={() => setHelp(true)} className="flex h-14 items-center gap-3 rounded-2xl bg-mint px-7 text-black transition-transform hover:-translate-y-0.5">
                  <Download className="size-6" />
                  <span className="text-left leading-tight">
                    <span className="block text-lg font-extrabold">Instalar a Pilotbox</span>
                    <span className="block text-xs font-semibold text-black/65">
                      para {info.name} · {info.size}
                    </span>
                  </span>
                </a>
              ) : (
                <button onClick={onInstall} className="flex h-14 items-center gap-2 rounded-2xl bg-mint px-7 text-lg font-extrabold text-black transition-transform hover:-translate-y-0.5">
                  <Download className="size-6" /> Instalar a Pilotbox
                </button>
              )
            )}
            <Link to="/tv" className="flex h-14 items-center gap-2 rounded-2xl bg-white/10 px-6 font-bold ring-1 ring-white/15">
              <Tv className="size-5" /> Abrir sem instalar
            </Link>
            <Link to="/c" className="flex h-14 items-center gap-2 rounded-2xl bg-white/10 px-6 font-bold ring-1 ring-white/15">
              <Smartphone className="size-5" /> Usar como comando
            </Link>
          </div>

          {!done && (
            <p className="mt-3 text-sm text-white/50">
              Outro aparelho?{" "}
              <a href="#descarregar" className="underline">
                Ver todas as versões
              </a>
            </p>
          )}

          {help && !done && (
            <div className="mx-auto mt-5 max-w-md rounded-2xl bg-white/[.08] p-5 text-left text-sm leading-relaxed ring-1 ring-white/10">
              {plat === "windows" ? (
                <ol className="list-decimal space-y-1 pl-5">
                  <li>
                    Se o browser disser que o ficheiro "não é habitualmente transferido", carrega em <b>⋯ → Manter</b> (e depois <b>Manter mesmo assim</b>).
                  </li>
                  <li>Abre o ficheiro descarregado.</li>
                  <li>
                    Se aparecer "O Windows protegeu o computador", carrega em <b>Mais informações → Executar mesmo assim</b>.
                  </li>
                  <li>A Pilotbox instala-se e abre sozinha. Fica um atalho no ambiente de trabalho.</li>
                </ol>
              ) : plat === "android" ? (
                <ol className="list-decimal space-y-1 pl-5">
                  <li>Abre o ficheiro .apk descarregado (nas notificações ou na pasta Transferências).</li>
                  <li>
                    Se o telemóvel pedir, permite <b>instalar apps desta origem</b>.
                  </li>
                  <li>
                    Carrega em <b>Instalar</b>. A Pilotbox aparece junto das outras apps.
                  </li>
                </ol>
              ) : plat === "mac" ? (
                <p>
                  Abre o .dmg e arrasta a Pilotbox para <b>Aplicações</b>. Na primeira vez, clica com o botão direito na app → <b>Abrir</b>.
                </p>
              ) : plat === "linux" ? (
                <p>
                  Dá permissão de execução ao ficheiro (<code>chmod +x Pilotbox-*.AppImage</code>) e abre-o.
                </p>
              ) : ios ? (
                <p className="flex flex-wrap items-center gap-1">
                  No iPhone/iPad, abre no <b>Safari</b>, toca em <Share className="inline size-4" /> <b>Partilhar</b> e depois em <SquarePlus className="inline size-4" /> <b>Adicionar ao ecrã principal</b>.
                </p>
              ) : (
                <p>
                  Abre este site no <b>Chrome</b> ou no <b>Edge</b> e carrega no ícone de instalar <Download className="inline size-4" /> na barra de endereço (ou no menu ⋮ → <b>Instalar a Pilotbox</b>). Se já está instalada, abre-a pelo ícone.
                </p>
              )}
            </div>
          )}
        </header>

        <section id="descarregar" className="mt-16 rounded-3xl bg-white/[.06] p-6 ring-1 ring-white/10 sm:p-8">
          <h2 className="text-2xl font-extrabold sm:text-3xl">Descarregar a app</h2>
          <p className="mt-1 text-white/60">A app completa: o YouTube, o Spotify e a Twitch abrem inteiros lá dentro, e os comandos funcionam em todo o lado.</p>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <a href={DL.android} className={`flex items-center gap-3 rounded-2xl p-4 font-bold ring-1 ring-white/15 ${isAndroid() ? "bg-mint text-black" : "bg-white/10"}`}>
              <Smartphone className="size-7 shrink-0" />
              <span>
                <span className="block text-lg">Android</span>
                <span className={`block text-sm font-normal ${isAndroid() ? "text-black/70" : "text-white/55"}`}>Telemóvel, tablet e Android TV · .apk</span>
              </span>
            </a>
            <a href={DL.windows} className={`flex items-center gap-3 rounded-2xl p-4 font-bold ring-1 ring-white/15 ${isWindows() ? "bg-mint text-black" : "bg-white/10"}`}>
              <Laptop className="size-7 shrink-0" />
              <span>
                <span className="block text-lg">Windows</span>
                <span className={`block text-sm font-normal ${isWindows() ? "text-black/70" : "text-white/55"}`}>PC e portátil · .exe</span>
              </span>
            </a>
            <a href={DL.all} className="flex items-center gap-3 rounded-2xl bg-white/10 p-4 font-bold ring-1 ring-white/15">
              <Apple className="size-7 shrink-0" />
              <span>
                <span className="block text-lg">Mac e Linux</span>
                <span className="block text-sm font-normal text-white/55">.dmg e .AppImage</span>
              </span>
            </a>
          </div>
          <details className="mt-5 text-sm text-white/60">
            <summary className="cursor-pointer font-semibold text-white/80">Como instalar</summary>
            <ul className="mt-3 space-y-2 leading-relaxed">
              <li>
                <b className="text-white">Android:</b> abre o ficheiro .apk e permite "instalar apps desta origem" quando o telemóvel pedir. Na Android TV, usa uma app como o "Downloader" para abrir o link.
              </li>
              <li>
                <b className="text-white">Windows:</b> se aparecer "O Windows protegeu o computador", carrega em <i>Mais informações → Executar mesmo assim</i>. Aparece porque a app ainda não tem certificado pago.
              </li>
              <li>
                <b className="text-white">iPhone e iPad:</b> usa o botão "Instalar a Pilotbox" lá em cima (Safari → Partilhar → Adicionar ao ecrã principal).
              </li>
            </ul>
          </details>
        </section>

        <section className="mt-16 grid gap-4 md:grid-cols-3">
          {[
            { icon: <Laptop className="size-8" />, t: "PC e portátil", d: "Windows, Mac ou Linux. Liga por HDMI à TV e tens uma consola." },
            { icon: <Tv className="size-8" />, t: "TV", d: "Android TV, Google TV ou TV box. Também funciona no browser da Smart TV." },
            { icon: <MonitorSmartphone className="size-8" />, t: "Telemóvel e tablet", d: "Android e iPhone/iPad. Joga no ecrã ou envia para a TV." },
          ].map((c) => (
            <div key={c.t} className="rounded-3xl bg-white/[.06] p-6 ring-1 ring-white/10">
              <span className="text-mint">{c.icon}</span>
              <p className="mt-3 text-xl font-extrabold">{c.t}</p>
              <p className="mt-1 text-white/60">{c.d}</p>
            </div>
          ))}
        </section>

        <section className="mt-16">
          <h2 className="text-center text-3xl font-extrabold">Ligar os comandos</h2>
          <p className="mx-auto mt-2 max-w-xl text-center text-white/60">Funciona com comandos de PS4, PS5 e Xbox, e com telemóveis. A box deteta-os sozinha.</p>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <div className="rounded-3xl bg-white/[.06] p-6 ring-1 ring-white/10">
              <Cable className="size-8 text-mint" />
              <p className="mt-3 text-xl font-extrabold">Por cabo</p>
              <p className="mt-1 text-white/60">Liga o comando por USB ao aparelho da box e carrega num botão. Fica logo ligado.</p>
            </div>
            <div className="rounded-3xl bg-white/[.06] p-6 ring-1 ring-white/10">
              <Bluetooth className="size-8 text-mint" />
              <p className="mt-3 text-xl font-extrabold">Por Bluetooth</p>
              <p className="mt-1 text-white/60">Só da primeira vez: põe o comando a piscar e emparelha nas definições de Bluetooth do aparelho.</p>
              <ul className="mt-3 space-y-1 text-sm text-white/70">
                <li>
                  <b className="text-white">PS4:</b> SHARE + PS (3 s)
                </li>
                <li>
                  <b className="text-white">PS5:</b> CREATE + PS (3 s)
                </li>
                <li>
                  <b className="text-white">Xbox:</b> botão de emparelhar
                </li>
              </ul>
              {isWindows() && (
                <a href="ms-settings:bluetooth" className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl bg-white/10 px-4 font-bold ring-1 ring-white/15">
                  <Bluetooth className="size-5" /> Abrir Bluetooth do Windows
                </a>
              )}
              {isAndroid() && <p className="mt-3 text-sm text-white/55">No Android: Definições → Dispositivos ligados → Sincronizar novo dispositivo.</p>}
            </div>
            <div className="rounded-3xl bg-white/[.06] p-6 ring-1 ring-white/10">
              <Smartphone className="size-8 text-mint" />
              <p className="mt-3 text-xl font-extrabold">Telemóvel</p>
              <p className="mt-1 text-white/60">Lê o QR que aparece na box. Não é preciso instalar nada e dá para 8 jogadores.</p>
              <Link to="/c" className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl bg-white/10 px-4 font-bold ring-1 ring-white/15">
                <Gamepad2 className="size-5" /> Abrir o comando
              </Link>
            </div>
          </div>
        </section>

        <section className="mx-auto mt-16 max-w-2xl rounded-3xl bg-white/[.05] p-6 ring-1 ring-white/10">
          <p className="text-lg font-extrabold">O que tem a box</p>
          <ul className="mt-3 grid gap-2 text-white/75 sm:grid-cols-2">
            {["Utilizadores com avatar e fundo próprio", "Loja para descarregar jogos", "Futebol até 8 jogadores", "YouTube, Spotify e Twitch lá dentro", "Fortnite e jogos na nuvem", "Centro de controlo como numa consola"].map((x) => (
              <li key={x} className="flex items-center gap-2">
                <Check className="size-4 shrink-0 text-mint" /> {x}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}
