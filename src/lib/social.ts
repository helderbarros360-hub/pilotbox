// Amigos da Pilotbox (como a PSN): ID online, pedidos de amizade, quem está online e a jogar o quê, convites.
// Guardado no Firebase. Cada aparelho tem uma conta anónima; cada utilizador da box tem o seu ID online.
import { createStore } from "@/lib/mini-store"
import { userFor } from "@/lib/account"

export type Account = { id: string; name: string; avatar: number }
export type Presence = { state: "online" | "offline"; at: number; game?: string | null; gameTitle?: string | null; box?: string | null; joinable?: boolean }
export type Friend = { id: string; name: string; avatar: number; s: "out" | "in" | "ok"; at: number; presence?: Presence }
export type Message = { id: string; with: string; mine: boolean; name: string; avatar: number; text: string; at: number }
export type Invite = { from: string; name: string; avatar: number; code: string; game: string; gameTitle: string; at: number }

export const socialState = createStore<"off" | "starting" | "ready" | "error">("off")
export const myAccount = createStore<Account | null>(null)
export const friends = createStore<Friend[]>([])
export const invites = createStore<Invite[]>([])
export const messages = createStore<Message[]>([])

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

type FB = { db: import("firebase/firestore").Firestore; f: typeof import("firebase/firestore") }
let fb: FB | null = null
let uid = ""
let profileKey = ""
let unsubs: (() => void)[] = []
let presenceTimer = 0 as ReturnType<typeof setInterval> | 0
let current: Presence = { state: "online", at: 0 }
const listeners = { request: [] as ((f: Friend) => void)[], invite: [] as ((i: Invite) => void)[], accepted: [] as ((f: Friend) => void)[], message: [] as ((m: Message) => void)[] }
export const onMessage = (cb: (m: Message) => void) => listeners.message.push(cb)
export const onFriendRequest = (cb: (f: Friend) => void) => listeners.request.push(cb)
export const onInvite = (cb: (i: Invite) => void) => listeners.invite.push(cb)
export const onAccepted = (cb: (f: Friend) => void) => listeners.accepted.push(cb)

/** liga ao Firebase com a conta deste utilizador da box (conta Pilotbox, ou anónima se não tiver) */
async function boot(): Promise<boolean> {
  if (fb && uid) return true
  if (!profileKey) return false
  socialState.set("starting")
  try {
    const r = await userFor(profileKey)
    if (!r) throw new Error("sem firebase")
    fb = { db: r.c.db, f: r.c.f }
    uid = r.user.uid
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
export async function signInAccount(profileId: string, accId: string | null) {
  if (profileId !== profileKey) {
    // outro utilizador da box: outra sessão
    profileKey = profileId
    fb = null
    uid = ""
  }
  for (const u of unsubs) u()
  unsubs = []
  friends.set([])
  invites.set([])
  messages.set([])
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
  // mensagens (as que recebo e as cópias das que envio)
  let firstMsg = true
  unsubs.push(
    f.onSnapshot(f.query(f.collection(db, "accounts", accId, "messages"), f.orderBy("at", "desc"), f.limit(300)), (qs) => {
      const list: Message[] = qs.docs
        .map((d) => {
          const v = d.data({ serverTimestamps: "estimate" })
          return { id: d.id, with: v.mine ? v.to : v.from, mine: !!v.mine, name: v.name ?? "", avatar: v.avatar ?? 0, text: v.text ?? "", at: v.at?.toMillis?.() ?? Date.now() }
        })
        .reverse()
      const old = new Set(messages.get().map((m) => m.id))
      if (!firstMsg) for (const m of list) if (!m.mine && !old.has(m.id)) listeners.message.forEach((cb) => cb(m))
      firstMsg = false
      messages.set(list)
    }),
  )
  // a cada minuto, refrescar "visto há"
  const tick = setInterval(() => friends.set([...friends.get()]), 60_000)
  unsubs.push(() => clearInterval(tick))
}

/** cria o ID online do utilizador da box; devolve o id da conta ou uma mensagem de erro */
export async function createAccount(handle: string, avatar: number, profileId?: string): Promise<{ id?: string; error?: string }> {
  if (profileId && profileId !== profileKey) {
    profileKey = profileId
    fb = null
    uid = ""
  }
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
/** mensagem para um amigo (fica na caixa dele e uma cópia na minha) */
export async function sendMessage(other: string, text: string): Promise<boolean> {
  const me = myAccount.get()
  const t = text.trim().slice(0, 300)
  if (!me || !fb || !t) return false
  const { db, f } = fb
  const b = f.writeBatch(db)
  const fr = friends.get().find((x) => x.id === other)
  b.set(f.doc(f.collection(db, "accounts", other, "messages")), { from: me.id, name: me.name, avatar: me.avatar, text: t, mine: false, at: f.serverTimestamp() })
  b.set(f.doc(f.collection(db, "accounts", me.id, "messages")), { to: other, name: fr?.name ?? "", avatar: fr?.avatar ?? 0, text: t, mine: true, at: f.serverTimestamp() })
  try {
    await b.commit()
    return true
  } catch {
    return false
  }
}
// mensagens lidas (por amigo, neste aparelho)
const READ_KEY = "playbox:read"
export function lastRead(friend: string): number {
  try {
    return JSON.parse(localStorage.getItem(READ_KEY) || "{}")[friend] ?? 0
  } catch {
    return 0
  }
}
export function markRead(friend: string) {
  try {
    const m = JSON.parse(localStorage.getItem(READ_KEY) || "{}")
    m[friend] = Date.now()
    localStorage.setItem(READ_KEY, JSON.stringify(m))
  } catch {}
}
export const unreadFrom = (friend: string) => messages.get().filter((m) => m.with === friend && !m.mine && m.at > lastRead(friend)).length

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
if (typeof location !== "undefined" && location.search.includes("pbtest")) (window as unknown as { __pbSocial: unknown }).__pbSocial = { friends, invites, messages, myAccount, socialState, listeners: () => listeners }

/** ligação atual (para a conversa de voz) */
export function conn() {
  const me = myAccount.get()
  return fb && me ? { ...fb, me } : null
}
