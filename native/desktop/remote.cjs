// "O meu PC": este PC (em casa) transmite o ecrã e recebe teclado, rato e comando de outra Pilotbox.
// - O vídeo/som vai por WebRTC a partir da própria box (renderer); aqui só damos o ecrã a capturar.
// - Os botões chegam aqui e são "carregados" no Windows: teclado e rato com SendInput,
//   comando com um comando Xbox virtual (driver ViGEmBus, instalado uma vez com autorização do dono do PC).
const { app, ipcMain, desktopCapturer, net, powerSaveBlocker, shell } = require("electron")
const { spawn, execFile } = require("node:child_process")
const fs = require("node:fs")
const path = require("node:path")

const dir = () => path.join(app.getPath("userData"), "vigem")
let hosting = false
let blocker = -1
let inj = null

function isAdminCapable() {
  // o utilizador pertence ao grupo Administradores (pode autorizar instalações)?
  return new Promise((res) => {
    if (process.platform !== "win32") return res(true)
    execFile("whoami", ["/groups"], { windowsHide: true }, (err, out) => res(err ? true : /S-1-5-32-544/.test(String(out))))
  })
}
function busInstalled() {
  return new Promise((res) => {
    if (process.platform !== "win32") return res(false)
    execFile("sc", ["query", "ViGEmBus"], { windowsHide: true }, (err) => res(!err))
  })
}
function findDll() {
  const root = dir()
  if (!fs.existsSync(root)) return ""
  const prefer = ["net452", "net461", "net48", "netstandard2.0"]
  const libs = path.join(root, "pkg", "lib")
  if (!fs.existsSync(libs)) return ""
  const tf = fs.readdirSync(libs)
  for (const p of [...prefer, ...tf]) {
    const f = path.join(libs, p, "Nefarius.ViGEm.Client.dll")
    if (fs.existsSync(f)) return f
  }
  return ""
}

const CS_BASE = String.raw`
using System;
using System.Runtime.InteropServices;
public static class PbInject {
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] public struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public UNION u; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint mapType);
  static void Send(INPUT i) { SendInput(1, new INPUT[] { i }, Marshal.SizeOf(typeof(INPUT))); }
  static bool Ext(int vk) { return (vk >= 33 && vk <= 46) || vk == 91 || vk == 92 || vk == 93 || vk == 163 || vk == 165 || vk == 111 || vk == 144; }
  public static void Key(int vk, bool down) {
    INPUT i = new INPUT(); i.type = 1;
    i.u.ki.wScan = (ushort)MapVirtualKey((uint)vk, 0);
    uint f = 8; if (!down) f |= 2; if (Ext(vk)) f |= 1;
    if (i.u.ki.wScan == 0) { i.u.ki.wVk = (ushort)vk; f &= ~8u; }
    i.u.ki.dwFlags = f; Send(i);
  }
  public static void Move(int x, int y) { INPUT i = new INPUT(); i.type = 0; i.u.mi.dx = x; i.u.mi.dy = y; i.u.mi.dwFlags = 0x8001; Send(i); }
  public static void Btn(int b, bool down) {
    uint[] d = { 0x2, 0x8, 0x20 }; uint[] u = { 0x4, 0x10, 0x40 };
    if (b < 0 || b > 2) return;
    INPUT i = new INPUT(); i.type = 0; i.u.mi.dwFlags = down ? d[b] : u[b]; Send(i);
  }
  public static void Wheel(int delta) { INPUT i = new INPUT(); i.type = 0; i.u.mi.mouseData = (uint)delta; i.u.mi.dwFlags = 0x800; Send(i); }
  public static void Run() {
    Console.Out.WriteLine("ready " + (PbPad.Ok ? "pad" : "nopad")); Console.Out.Flush();
    string l;
    while ((l = Console.In.ReadLine()) != null) {
      try {
        string[] p = l.Split(' ');
        switch (p[0]) {
          case "P": PbPad.Set(short.Parse(p[1]), short.Parse(p[2]), short.Parse(p[3]), short.Parse(p[4]), byte.Parse(p[5]), byte.Parse(p[6]), int.Parse(p[7])); break;
          case "K": Key(int.Parse(p[1]), p[2] == "1"); break;
          case "M": Move(int.Parse(p[1]), int.Parse(p[2])); break;
          case "B": Btn(int.Parse(p[1]), p[2] == "1"); break;
          case "W": Wheel(int.Parse(p[1])); break;
        }
      } catch { }
    }
  }
}
`
const CS_PAD = String.raw`
using Nefarius.ViGEm.Client;
using Nefarius.ViGEm.Client.Targets;
using Nefarius.ViGEm.Client.Targets.Xbox360;
public static class PbPad {
  static ViGEmClient c; static IXbox360Controller x; public static bool Ok;
  static PbPad() { try { c = new ViGEmClient(); x = c.CreateXbox360Controller(); x.AutoSubmitReport = false; x.Connect(); Ok = true; } catch { Ok = false; } }
  public static void Set(short lx, short ly, short rx, short ry, byte lt, byte rt, int m) {
    if (!Ok) return;
    x.SetAxisValue(Xbox360Axis.LeftThumbX, lx); x.SetAxisValue(Xbox360Axis.LeftThumbY, ly);
    x.SetAxisValue(Xbox360Axis.RightThumbX, rx); x.SetAxisValue(Xbox360Axis.RightThumbY, ry);
    x.SetSliderValue(Xbox360Slider.LeftTrigger, lt); x.SetSliderValue(Xbox360Slider.RightTrigger, rt);
    x.SetButtonState(Xbox360Button.A, (m & 1) != 0); x.SetButtonState(Xbox360Button.B, (m & 2) != 0);
    x.SetButtonState(Xbox360Button.X, (m & 4) != 0); x.SetButtonState(Xbox360Button.Y, (m & 8) != 0);
    x.SetButtonState(Xbox360Button.LeftShoulder, (m & 16) != 0); x.SetButtonState(Xbox360Button.RightShoulder, (m & 32) != 0);
    x.SetButtonState(Xbox360Button.Start, (m & 64) != 0); x.SetButtonState(Xbox360Button.Back, (m & 128) != 0);
    x.SetButtonState(Xbox360Button.Guide, (m & 256) != 0);
    x.SetButtonState(Xbox360Button.Up, (m & 512) != 0); x.SetButtonState(Xbox360Button.Down, (m & 1024) != 0);
    x.SetButtonState(Xbox360Button.Left, (m & 2048) != 0); x.SetButtonState(Xbox360Button.Right, (m & 4096) != 0);
    x.SetButtonState(Xbox360Button.LeftThumb, (m & 8192) != 0); x.SetButtonState(Xbox360Button.RightThumb, (m & 16384) != 0);
    x.SubmitReport();
  }
}
`
const CS_NOPAD = `public static class PbPad { public static bool Ok = false; public static void Set(short a, short b, short c, short d, byte e, byte f, int m) { } }`

let padOk = false
function startInjector() {
  if (inj || process.platform !== "win32") return
  const dll = findDll()
  const src = path.join(app.getPath("userData"), "pb-inject.cs")
  fs.writeFileSync(src, CS_BASE + (dll ? CS_PAD : CS_NOPAD))
  const esc = (s) => s.replace(/'/g, "''")
  const ps =
    `$ErrorActionPreference='Stop';` +
    (dll
      ? `[void][Reflection.Assembly]::LoadFrom('${esc(dll)}');$r=@('${esc(dll)}');` +
        `$f=Join-Path ([Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory()) 'Facades\\netstandard.dll';if(Test-Path $f){$r+=$f};` +
        `try{Add-Type -Path '${esc(src)}' -ReferencedAssemblies $r}catch{Add-Type -TypeDefinition ((Get-Content -Raw '${esc(src)}') -replace '(?s)using Nefarius.*$','${CS_NOPAD.replace(/'/g, "''")}')};`
      : `Add-Type -Path '${esc(src)}';`) +
    `[PbInject]::Run()`
  inj = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] })
  inj.stdout.on("data", (d) => {
    const s = String(d)
    if (s.includes("ready")) padOk = s.includes("ready pad")
  })
  inj.stderr.on("data", (d) => console.error("[inject]", String(d).slice(0, 300)))
  inj.on("exit", () => {
    inj = null
    padOk = false
  })
}
function stopInjector() {
  try {
    inj?.stdin.end()
    inj?.kill()
  } catch {}
  inj = null
}

async function download(url, file) {
  const res = await net.fetch(url)
  if (!res.ok) throw new Error(String(res.status))
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()))
}
async function setupVigem() {
  if (process.platform !== "win32") return "only-windows"
  fs.mkdirSync(dir(), { recursive: true })
  // 1) biblioteca do comando virtual (NuGet)
  if (!findDll()) {
    const idx = await (await net.fetch("https://api.nuget.org/v3-flatcontainer/nefarius.vigem.client/index.json")).json()
    const v = idx.versions.filter((x) => !x.includes("-")).pop()
    const zip = path.join(dir(), "pkg.zip")
    await download(`https://api.nuget.org/v3-flatcontainer/nefarius.vigem.client/${v}/nefarius.vigem.client.${v}.nupkg`, zip)
    await new Promise((res, rej) =>
      execFile("powershell.exe", ["-NoProfile", "-Command", `Expand-Archive -Force -LiteralPath '${zip}' -DestinationPath '${path.join(dir(), "pkg")}'`], { windowsHide: true }, (e) => (e ? rej(e) : res())),
    )
  }
  // 2) driver (precisa de autorização de administrador: é o dono do PC que aceita no ecrã)
  if (!(await busInstalled())) {
    const rel = await (await net.fetch("https://api.github.com/repos/nefarius/ViGEmBus/releases/latest", { headers: { "User-Agent": "Pilotbox" } })).json()
    const asset = (rel.assets || []).find((a) => /\.exe$/i.test(a.name))
    if (!asset) return "error"
    const exe = path.join(dir(), asset.name)
    await download(asset.browser_download_url, exe)
    const err = await shell.openPath(exe)
    if (err) return "error"
    return "installer"
  }
  stopInjector()
  if (hosting) startInjector()
  return "ok"
}

function setup(getBox) {
  ipcMain.handle("pb:can-install", () => isAdminCapable())
  ipcMain.handle("pb:host-source", async () => {
    const [src] = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } })
    return src?.id ?? ""
  })
  ipcMain.handle("pb:hosting", (_e, on) => {
    hosting = !!on
    if (hosting) {
      startInjector()
      if (blocker < 0) blocker = powerSaveBlocker.start("prevent-display-sleep")
    } else {
      stopInjector()
      if (blocker >= 0) powerSaveBlocker.stop(blocker)
      blocker = -1
    }
    return true
  })
  ipcMain.handle("pb:host-status", async () => ({ pad: padOk, bus: await busInstalled(), lib: !!findDll(), injector: !!inj }))
  ipcMain.handle("pb:vigem-setup", () => setupVigem().catch(() => "error"))
  ipcMain.on("pb:inject", (e, line) => {
    if (!hosting || e.sender !== getBox()?.webContents || typeof line !== "string" || line.length > 80) return
    if (!/^[PKMBW](?: -?\d+){1,7}$/.test(line)) return
    if (!inj) startInjector()
    inj?.stdin.write(line + "\n")
  })
  app.on("will-quit", stopInjector)
}

module.exports = { setup, isAdminCapable, isHosting: () => hosting }
