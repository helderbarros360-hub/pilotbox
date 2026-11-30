// Firebase (só a base de dados): serve para a TV e os telemóveis se encontrarem.
// A configuração vem do servidor (/api/config), definida nas variáveis do Cloudflare.
type FB = { db: import("firebase/firestore").Firestore; f: typeof import("firebase/firestore") }
let booting: Promise<FB | null> | null = null

export function fbReady(): Promise<FB | null> {
  if (booting) return booting
  booting = (async () => {
    try {
      const cfg = await fetch("/api/config").then((r) => (r.ok ? r.json() : null))
      const conf = cfg?.firebase
      if (!conf?.apiKey) return null
      const [{ initializeApp }, f] = await Promise.all([import("firebase/app"), import("firebase/firestore")])
      const app = initializeApp(conf)
      return { db: f.getFirestore(app), f }
    } catch {
      return null
    }
  })()
  return booting
}
