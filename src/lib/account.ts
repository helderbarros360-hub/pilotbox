// Conta Pilotbox (como a conta PSN): entras com e-mail e palavra-passe em qualquer box
// e ficas com o mesmo nome, avatar, ID online e amigos.
// Cada utilizador da box tem a sua própria ligação ao Firebase (uma "app" com nome próprio),
// por isso vários utilizadores podem ter sessão iniciada na mesma box ao mesmo tempo.
import type { FirebaseApp } from "firebase/app"
import type { Auth, User } from "firebase/auth"
import type { Firestore } from "firebase/firestore"

export type CloudUser = { name: string; avatar: number; wallpaper?: string; acc?: string }
type Conn = { app: FirebaseApp; auth: Auth; db: Firestore; a: typeof import("firebase/auth"); f: typeof import("firebase/firestore") }

let conf: Record<string, string> | null = null
const conns = new Map<string, Promise<Conn | null>>()

async function getConf() {
  if (conf) return conf
  const cfg = await fetch("/api/config").then((r) => (r.ok ? r.json() : null))
  conf = cfg?.firebase?.apiKey ? cfg.firebase : null
  return conf
}

/** ligação ao Firebase deste utilizador da box (a sessão fica guardada neste aparelho) */
export function connFor(profileId: string): Promise<Conn | null> {
  const hit = conns.get(profileId)
  if (hit) return hit
  const p = (async () => {
    const c = await getConf()
    if (!c) return null
    const [{ initializeApp, getApps }, a, f] = await Promise.all([import("firebase/app"), import("firebase/auth"), import("firebase/firestore")])
    const name = `pb-${profileId}`
    const app = getApps().find((x) => x.name === name) ?? initializeApp(c, name)
    const auth = a.getAuth(app)
    await a.setPersistence(auth, a.browserLocalPersistence).catch(() => {})
    await (auth as Auth & { authStateReady?: () => Promise<void> }).authStateReady?.()
    return { app, auth, db: f.getFirestore(app), a, f }
  })().catch(() => null)
  conns.set(profileId, p)
  return p
}

/** utilizador com sessão (conta Pilotbox ou anónimo), criando um anónimo se não houver */
export async function userFor(profileId: string): Promise<{ c: Conn; user: User } | null> {
  const c = await connFor(profileId)
  if (!c) return null
  const user = c.auth.currentUser ?? (await c.a.signInAnonymously(c.auth)).user
  return { c, user }
}

const msg = (e: unknown) => {
  const code = String((e as { code?: string })?.code ?? e)
  if (code.includes("invalid-email")) return "Esse e-mail não é válido"
  if (code.includes("email-already-in-use")) return "Já existe uma conta com esse e-mail. Escolhe «Entrar»."
  if (code.includes("weak-password")) return "A palavra-passe tem de ter pelo menos 6 caracteres"
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")) return "E-mail ou palavra-passe errados"
  if (code.includes("too-many-requests")) return "Muitas tentativas. Espera um bocado e tenta outra vez."
  if (code.includes("network")) return "Sem internet"
  if (code.includes("operation-not-allowed")) return "As contas Pilotbox ainda não estão ativas no servidor"
  return "Não consegui. Tenta outra vez."
}

/** cria a conta Pilotbox para este utilizador (se já tinha sessão anónima, mantém o ID online) */
export async function signUp(profileId: string, email: string, password: string, data: CloudUser): Promise<{ uid?: string; error?: string }> {
  const c = await connFor(profileId)
  if (!c) return { error: "Sem ligação ao servidor" }
  try {
    const cur = c.auth.currentUser
    const cred = c.a.EmailAuthProvider.credential(email.trim(), password)
    const user = cur?.isAnonymous ? (await c.a.linkWithCredential(cur, cred)).user : (await c.a.createUserWithEmailAndPassword(c.auth, email.trim(), password)).user
    await saveCloud(profileId, data)
    return { uid: user.uid }
  } catch (e) {
    return { error: msg(e) }
  }
}

/** entra numa conta Pilotbox que já existe e traz os dados dela */
export async function signIn(profileId: string, email: string, password: string): Promise<{ uid?: string; data?: CloudUser; error?: string }> {
  const c = await connFor(profileId)
  if (!c) return { error: "Sem ligação ao servidor" }
  try {
    const { user } = await c.a.signInWithEmailAndPassword(c.auth, email.trim(), password)
    const snap = await c.f.getDoc(c.f.doc(c.db, "users", user.uid)).catch(() => null)
    return { uid: user.uid, data: (snap?.data() as CloudUser | undefined) ?? undefined }
  } catch (e) {
    return { error: msg(e) }
  }
}

export async function resetPassword(email: string): Promise<string | null> {
  const c = await connFor("reset")
  if (!c) return "Sem ligação ao servidor"
  try {
    await c.a.sendPasswordResetEmail(c.auth, email.trim())
    return null
  } catch (e) {
    return msg(e)
  }
}

export async function signOut(profileId: string) {
  const c = await connFor(profileId)
  await c?.a.signOut(c.auth).catch(() => {})
}

/** guarda o nome, avatar, fundo e ID online na conta (para aparecerem nas outras boxes) */
export async function saveCloud(profileId: string, data: Partial<CloudUser>) {
  const c = await connFor(profileId)
  const user = c?.auth.currentUser
  if (!c || !user || user.isAnonymous) return
  const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined))
  await c.f.setDoc(c.f.doc(c.db, "users", user.uid), { ...clean, at: c.f.serverTimestamp() }, { merge: true }).catch(() => {})
}

export async function accountEmail(profileId: string): Promise<string | null> {
  const c = await connFor(profileId)
  const u = c?.auth.currentUser
  return u && !u.isAnonymous ? u.email : null
}
