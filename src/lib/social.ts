// Amigos da Pilotbox (como a PSN): ID online, pedidos de amizade, quem está online e a jogar o quê, convites.
// Guardado no Firebase. Cada aparelho tem uma conta anónima; cada utilizador da box tem o seu ID online.
import { createStore } from "@/lib/mini-store"
import { fbReady } from "@/lib/fb"

export type Account = { id: string; name: string; avatar: number }
export type Presence = { state: "online" | "offline"; at: number; game?: string | null; gameTitle?: string | null; box?: string | null; joinable?: boolean }
export type Friend = { id: string; name: string; avatar: number; s: "out" | "in" | "ok"; at: number; presence?: Presence }
export type Invite = { from: string; name: string; avatar: number; code: string; game: string; gameTitle: string; at: number }

export const socialState = createStore<"off" | "starting" | "ready" | "error">("off")
export const myAccount = createStore<Account | null>(null)
export const friends = createStore<Friend[]>([])
export const invites = createStore<Invite[]>([])

const ONLINE_MS = 2.5 * 60_000
export const isOnline = (p?: Presence) => !!p && p.state === "online" && Date.now() - p.at < ONLINE_MS
export function lastSeen(p?: Presence) {
  if (!p?.at) return "Offline"
  if (isOnline(p)) return p.gameTitle ? `A jogar ${p.gameTitle}` : "Online"
  const d = (Date.now() - p.at) / 1000
  if (d < 3600) return `Visto há ${Math.max(1, Math.round(d / 60))} min`
  if (d < 86400) return `Visto há ${Math.round(d / 3600)} h`
  return `Visto há ${Math.round(d / 86400)} dias`
}

type FB = NonNullable<Awaited<ReturnType<typeof fbReady>>>
type Auth = typeof import("firebase/auth")
let fb: FB | null = null
let uid = ""
let unsubs: (() => void)[] = []
let presenceTimer = 0 as ReturnType<typeof setInterval> | 0
let current: Presence = { state: "online", at: 0 }
const listeners = { request: [] as ((f: Friend) => void)[], invite: [] as ((i: Invite) => void)[], accepted: [] as ((f: Friend) => void)[] }
export const onFriendRequest = (cb: (f: Friend) => void) => listeners.request.push(cb)
export const onInvite = (cb: (i: Invite) => void) => listeners.invite.push(cb)
export const onAccepted = (cb: (f: Friend) => void) => listeners.accepted.push(cb)

/** liga ao Firebase com uma conta anónima deste aparelho */
async function boot(): Promise<boolean> {
  if (fb && uid) return true
  socialState.set("starting")
  try {
    fb = await fbReady()
    if (!fb) throw new Error("sem firebase")
    const a: Auth = await import("firebase/auth")
    const { getApp } = await import("firebase/app")
    const auth = a.getAuth(getApp())
    await a.setPersistence(auth, a.browserLocalPersistence).catch(() => {})
    const user = auth.currentUser ?? (await new Promise<import("firebase/auth").User | null>((res) => a.onAuthStateChanged(auth, (u) => res(u))))
    uid = (user ?? (await a.signInAnonymously(auth)).user).uid
    socialState.set("ready")
    return true
  } catch (e) {
    console.warn("social", e)
    socialState.set("error")
    return false
  }
}

const HANDLE = /^[a-z0-9_]{3,16}$/
export const handleOk = (h: string) => HANDLE.test(h.trim().toLowerCase())

/** entra com o ID online deste utilizador da box (ou nenhum) e começa a ouvir amigos e convites */
export async function signInAccount(accId: string | null) {
  for (const u of unsubs) u()
  unsubs = []
  friends.set([])
  invites.set([])
  myAccount.set(null)
  if (presenceTimer) clearInterval(presenceTimer)
  presenceTimer = 0
  if (!accId) return
  if (!(await boot()) || !fb) return
  const { db, f } = fb
  const snap = await f.getDoc(f.doc(db, "accounts", accId)).catch(() => null)
  if (!snap?.exists() || snap.data().owner !== uid) return
  const d = snap.data()
  myAccount.set({ id: accId, name: d.name, avatar: d.avatar ?? 0 })
  // presença: "estou online" a cada 45 s
  await publishPresence()
  presenceTimer = setInterval(publishPresence, 45_000)
  // amigos e pedidos
  let first = true
  const presUnsubs = new Map<string, () => void>()
  unsubs.push(() => presUnsubs.forEach((u) => u()))
  unsubs.push(
    f.onSnapshot(f.collection(db, "accounts", accId, "friends"), (qs) => {
      const old = new Map(friends.get().map((x) => [x.id, x]))
      const list: Friend[] = qs.docs.map((d) => {
        const v = d.data()
        return { id: d.id, name: v.name, avatar: v.avatar ?? 0, s: v.s, at: v.at?.toMillis?.() ?? 0, presence: old.get(d.id)?.presence }
      })
      if (!first)
        for (const x of list) {
          const o = old.get(x.id)
          if (x.s === "in" && !o) listeners.request.forEach((cb) => cb(x))
          if (x.s === "ok" && o?.s === "out") listeners.accepted.forEach((cb) => cb(x))
        }
      first = false
      friends.set(list)
      // ouvir a presença de cada amigo
      for (const x of list) {
        if (x.s !== "ok" || presUnsubs.has(x.id)) continue
        presUnsubs.set(
          x.id,
          f.onSnapshot(f.doc(db, "presence", x.id), (ps) => {
            const p = ps.data()
            const pres: Presence | undefined = p ? { state: p.state, at: p.at?.toMillis?.() ?? 0, game: p.game, gameTitle: p.gameTitle, box: p.box, joinable: p.joinable } : undefined
            friends.set(friends.get().map((y) => (y.id === x.id ? { ...y, presence: pres } : y)))
          }),
        )
      }
      for (const [id, u] of presUnsubs) if (!list.some((x) => x.id === id && x.s === "ok")) (u(), presUnsubs.delete(id))
    }),
  )
  // convites para jogar
  let firstInv = true
  unsubs.push(
    f.onSnapshot(f.collection(db, "accounts", accId, "invites"), (qs) => {
      const list: Invite[] = qs.docs
        .map((d) => {
          const v = d.data()
          return { from: d.id, name: v.name, avatar: v.avatar ?? 0, code: v.code, game: v.game, gameTitle: v.gameTitle, at: v.at?.toMillis?.() ?? Date.now() }
        })
        .filter((i) => Date.now() - i.at < 15 * 60_000)
      const old = new Set(invites.get().map((i) => i.from + i.at))
      if (!firstInv) for (const i of list) if (!old.has(i.from + i.at)) listeners.invite.forEach((cb) => cb(i))
      firstInv = false
      invites.set(list)
    }),
  )
  // a cada minuto, refrescar "visto há"
  const tick = setInterval(() => friends.set([...friends.get()]), 60_000)
  unsubs.push(() => clearInterval(tick))
}

/** cria o ID online do utilizador da box; devolve o id da conta ou uma mensagem de erro */
export async function createAccount(handle: string, avatar: number): Promise<{ id?: string; error?: string }> {
  const h = handle.trim().toLowerCase()
  if (!HANDLE.test(h)) return { error: "O ID tem de ter 3 a 16 letras, números ou _" }
  if (!(await boot()) || !fb) return { error: "Sem ligação ao servidor dos amigos" }
  const { db, f } = fb
  const id = Math.random().toString(36).slice(2, 12)
  try {
    await f.runTransaction(db, async (t) => {
      const hRef = f.doc(db, "handles", h)
      if ((await t.get(hRef)).exists()) throw new Error("taken")
      t.set(f.doc(db, "accounts", id), { owner: uid, name: handle.trim(), avatar, createdAt: f.serverTimestamp() })
      t.set(hRef, { acc: id, owner: uid })
    })
    return { id }
  } catch (e) {
    return { error: String(e).includes("taken") ? "Esse ID já existe. Escolhe outro." : "Não consegui criar o ID. Tenta outra vez." }
  }
}

export async function updateAccount(patch: { avatar?: number }) {
  const me = myAccount.get()
  if (!me || !fb) return
  const { db, f } = fb
  await f.updateDoc(f.doc(db, "accounts", me.id), patch).catch(() => {})
  myAccount.set({ ...me, ...patch })
}

/** pedido de amizade pelo ID online */
export async function addFriend(handle: string): Promise<string | null> {
  const me = myAccount.get()
  if (!me || !fb) return "Cria primeiro o teu ID online"
  const { db, f } = fb
  const h = handle.trim().toLowerCase()
  if (!HANDLE.test(h)) return "Esse ID não é válido"
  const hs = await f.getDoc(f.doc(db, "handles", h)).catch(() => null)
  if (!hs?.exists()) return "Não encontrei ninguém com esse ID"
  const other = hs.data().acc as string
  if (other === me.id) return "Esse és tu 🙂"
  const exists = friends.get().find((x) => x.id === other)
  if (exists?.s === "ok") return "Já são amigos"
  if (exists?.s === "in") return acceptFriend(other)
  const acc = await f.getDoc(f.doc(db, "accounts", other))
  const b = f.writeBatch(db)
  b.set(f.doc(db, "accounts", me.id, "friends", other), { s: "out", name: acc.data()?.name ?? handle, avatar: acc.data()?.avatar ?? 0, at: f.serverTimestamp() })
  b.set(f.doc(db, "accounts", other, "friends", me.id), { s: "in", name: me.name, avatar: me.avatar, at: f.serverTimestamp() })
  try {
    await b.commit()
    return null
  } catch {
    return "Não consegui enviar o pedido"
  }
}
export async function acceptFriend(other: string): Promise<string | null> {
  const me = myAccount.get()
  if (!me || !fb) return "Sem conta"
  const { db, f } = fb
  const fr = friends.get().find((x) => x.id === other)
  const b = f.writeBatch(db)
  b.set(f.doc(db, "accounts", me.id, "friends", other), { s: "ok", name: fr?.name ?? "", avatar: fr?.avatar ?? 0, at: f.serverTimestamp() })
  b.set(f.doc(db, "accounts", other, "friends", me.id), { s: "ok", name: me.name, avatar: me.avatar, at: f.serverTimestamp() })
  try {
    await b.commit()
    return null
  } catch {
    return "Não consegui aceitar"
  }
}
/** recusar pedido ou remover amigo */
export async function removeFriend(other: string) {
  const me = myAccount.get()
  if (!me || !fb) return
  const { db, f } = fb
  const b = f.writeBatch(db)
  b.delete(f.doc(db, "accounts", me.id, "friends", other))
  b.delete(f.doc(db, "accounts", other, "friends", me.id))
  await b.commit().catch(() => {})
}

/** convidar um amigo para a minha box (ele recebe um aviso e entra com um botão) */
export async function inviteFriend(other: string, code: string, game: string, gameTitle: string) {
  const me = myAccount.get()
  if (!me || !fb) return false
  const { db, f } = fb
  try {
    await f.setDoc(f.doc(db, "accounts", other, "invites", me.id), { name: me.name, avatar: me.avatar, code, game, gameTitle, at: f.serverTimestamp() })
    return true
  } catch {
    return false
  }
}
export async function clearInvite(from: string) {
  const me = myAccount.get()
  if (!me || !fb) return
  const { db, f } = fb
  invites.set(invites.get().filter((i) => i.from !== from))
  await f.deleteDoc(f.doc(db, "accounts", me.id, "invites", from)).catch(() => {})
}

/** o que estou a fazer (os amigos veem) */
export function setActivity(p: Partial<Presence>) {
  const changed = Object.entries(p).some(([k, v]) => current[k as keyof Presence] !== v)
  current = { ...current, ...p }
  if (changed) publishPresence()
}
async function publishPresence() {
  const me = myAccount.get()
  if (!me || !fb) return
  const { db, f } = fb
  await f
    .setDoc(f.doc(db, "presence", me.id), { owner: uid, state: current.state, game: current.game ?? null, gameTitle: current.gameTitle ?? null, box: current.box ?? null, joinable: !!current.joinable, at: f.serverTimestamp() })
    .catch(() => {})
}
if (typeof window !== "undefined") {
  const off = () => {
    current = { ...current, state: "offline" }
    publishPresence()
  }
  window.addEventListener("pagehide", off)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && current.state === "offline") {
      current = { ...current, state: "online" }
      publishPresence()
    }
  })
}

// testes automáticos: deixa mexer nas listas sem servidor
if (typeof location !== "undefined" && location.search.includes("pbtest")) (window as unknown as { __pbSocial: unknown }).__pbSocial = { friends, invites, myAccount, socialState, listeners: () => listeners }
