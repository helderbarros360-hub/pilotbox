// Conta Pilotbox (como a conta PSN): entras com e-mail e palavra-passe em qualquer box
// e ficas com o mesmo nome, avatar, ID online e amigos.
// Cada utilizador da box tem a sua própria ligação ao Firebase (uma "app" com nome próprio),
// por isso vários utilizadores podem ter sessão iniciada na mesma box ao mesmo tempo.
import type { FirebaseApp } from "firebase/app"
import type { Auth, User } from "firebase/auth"
import type { Firestore } from "firebase/firestore"

export type CloudUser = { name: string; avatar: number; wallpaper?: string; acc?: string; settings?: Record<string, unknown>; library?: string[]; trophies?: Record<string, unknown> }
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
    auth.languageCode = "pt" // e-mails da conta em português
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
/** envia o e-mail de confirmação (com link de volta à Pilotbox; se o domínio não estiver autorizado, sem link) */
async function sendVerify(c: Conn, user: User, strict = false) {
  try {
    await c.a.sendEmailVerification(user, { url: `${location.origin}/conta-confirmada` })
  } catch {
    try {
      await c.a.sendEmailVerification(user)
    } catch (e) {
      if (strict) throw e
    }
  }
}
/** "manter sessão iniciada": guarda a sessão neste aparelho; senão acaba quando fechas a Pilotbox */
async function remember(c: Conn, keep: boolean) {
  await c.a.setPersistence(c.auth, keep ? c.a.browserLocalPersistence : c.a.browserSessionPersistence).catch(() => {})
}
export async function signUp(profileId: string, email: string, password: string, data: CloudUser, keep = true): Promise<{ uid?: string; error?: string }> {
  const c = await connFor(profileId)
  if (!c) return { error: "Sem ligação ao servidor" }
  try {
    await remember(c, keep)
    const cur = c.auth.currentUser
    const cred = c.a.EmailAuthProvider.credential(email.trim(), password)
    const user = cur?.isAnonymous ? (await c.a.linkWithCredential(cur, cred)).user : (await c.a.createUserWithEmailAndPassword(c.auth, email.trim(), password)).user
    await saveCloud(profileId, data)
    // e-mail de confirmação (o link abre a página de volta da Pilotbox)
    await sendVerify(c, user)
    return { uid: user.uid }
  } catch (e) {
    return { error: msg(e) }
  }
}

/** entra numa conta Pilotbox que já existe e traz os dados dela */
export async function signIn(profileId: string, email: string, password: string, keep = true): Promise<{ uid?: string; data?: CloudUser; error?: string; verified?: boolean }> {
  const c = await connFor(profileId)
  if (!c) return { error: "Sem ligação ao servidor" }
  try {
    await remember(c, keep)
    const { user } = await c.a.signInWithEmailAndPassword(c.auth, email.trim(), password)
    const snap = await c.f.getDoc(c.f.doc(c.db, "users", user.uid)).catch(() => null)
    return { uid: user.uid, data: (snap?.data() as CloudUser | undefined) ?? undefined, verified: user.emailVerified }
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

/** a pessoa já clicou no link de confirmação do e-mail? */
export async function isVerified(profileId: string): Promise<boolean> {
  const c = await connFor(profileId)
  const u = c?.auth.currentUser
  if (!u || u.isAnonymous) return false
  await u.reload().catch(() => {})
  return !!c!.auth.currentUser?.emailVerified
}
export async function resendVerification(profileId: string): Promise<string | null> {
  const c = await connFor(profileId)
  const u = c?.auth.currentUser
  if (!c || !u) return "Sem sessão"
  try {
    await sendVerify(c, u, true)
    return null
  } catch (e) {
    return msg(e)
  }
}
/** regras de uma palavra-passe forte (devolve o que falta, ou null se está boa) */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return "A palavra-passe tem de ter pelo menos 8 caracteres"
  if (!/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) return "A palavra-passe tem de ter letras e números"
  return null
}
export const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim())

/** dados da conta guardados na nuvem (para os trazer para esta box) */
export async function loadCloud(profileId: string): Promise<CloudUser | null> {
  const c = await connFor(profileId)
  const user = c?.auth.currentUser
  if (!c || !user || user.isAnonymous) return null
  const snap = await c.f.getDoc(c.f.doc(c.db, "users", user.uid)).catch(() => null)
  return (snap?.data() as CloudUser | undefined) ?? null
}
/** imagem de fundo própria na nuvem (fica num documento à parte, por ser maior) */
export async function saveWallpaper(profileId: string, img: string) {
  const c = await connFor(profileId)
  const user = c?.auth.currentUser
  if (!c || !user || user.isAnonymous || img.length > 900_000) return
  await c.f.setDoc(c.f.doc(c.db, "users", user.uid, "data", "wallpaper"), { img, at: c.f.serverTimestamp() }).catch(() => {})
}
export async function loadWallpaper(profileId: string): Promise<string | null> {
  const c = await connFor(profileId)
  const user = c?.auth.currentUser
  if (!c || !user || user.isAnonymous) return null
  const snap = await c.f.getDoc(c.f.doc(c.db, "users", user.uid, "data", "wallpaper")).catch(() => null)
  return (snap?.data()?.img as string | undefined) ?? null
}
