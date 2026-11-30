// Pilotbox — servidor (Cloudflare Pages, modo avançado)
// Variáveis no Cloudflare: FIREBASE_* (opcionais) e YOUTUBE_API_KEY (secreta, para a app do YouTube)
function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300" } })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === "/api/config") {
      // A configuração web do Firebase é pública por natureza (a segurança está nas regras).
      // As variáveis do Cloudflare, se existirem, têm prioridade.
      return json({
        firebase: {
          apiKey: env.FIREBASE_API_KEY || "AIzaSyCb6QphkyVKQtGv0d72Y4DxeYtsHJ9IjpE",
          projectId: env.FIREBASE_PROJECT_ID || "playbox-89d10",
          appId: env.FIREBASE_APP_ID || "1:73250717932:web:db21c7a2a536e0ce0b25c9",
          messagingSenderId: env.FIREBASE_SENDER_ID || "73250717932",
        },
      })
    }
    if (url.pathname === "/api/health") return json({ ok: true })
    if (url.pathname.startsWith("/api/yt/")) return youtube(url, env)
    if (url.pathname === "/api/epic/free") return epicFree()
    if (url.pathname === "/api/gfn/games") return gfnGames()
    if (url.pathname === "/api/steam/free") return steamFree()
    if (url.pathname === "/api/art") return gameArt(url.searchParams.get("t") || "", url.searchParams.get("slug") || "", Number(url.searchParams.get("appid")) || 0)
    const res = await env.ASSETS.fetch(request)
    if (res.status === 404 && request.method === "GET" && !url.pathname.includes(".")) return env.ASSETS.fetch(new Request(new URL("/", url), request))
    return res
  },
}

// ---------------------------------------------------------------- YouTube
// A chave fica só aqui no servidor. As respostas ficam em cache para poupar a quota diária.
const YT = "https://www.googleapis.com/youtube/v3/"
const CATS = { music: "10", gaming: "20", sports: "17", entertainment: "24", comedy: "23", film: "1", science: "28" }

function dur(iso) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || "")
  if (!m) return ""
  const h = +(m[1] || 0), mi = +(m[2] || 0), s = +(m[3] || 0)
  const p = (n) => String(n).padStart(2, "0")
  return h ? `${h}:${p(mi)}:${p(s)}` : `${mi}:${p(s)}`
}
const slim = (v) => ({
  id: typeof v.id === "string" ? v.id : v.id?.videoId,
  title: v.snippet?.title || "",
  channel: v.snippet?.channelTitle || "",
  channelId: v.snippet?.channelId || "",
  thumb: v.snippet?.thumbnails?.high?.url || v.snippet?.thumbnails?.medium?.url || "",
  published: v.snippet?.publishedAt || "",
  live: v.snippet?.liveBroadcastContent === "live",
  duration: dur(v.contentDetails?.duration),
  views: v.statistics?.viewCount ? +v.statistics.viewCount : undefined,
})

async function youtube(url, env) {
  if (!env.YOUTUBE_API_KEY) return json({ error: "nokey" }, 503)
  const cache = caches.default
  const cacheKey = new Request(url.toString())
  const hit = await cache.match(cacheKey)
  if (hit) return hit

  const kind = url.pathname.slice("/api/yt/".length)
  const region = (url.searchParams.get("region") || "PT").slice(0, 2).toUpperCase()
  const q = (url.searchParams.get("q") || "").slice(0, 100)
  const page = url.searchParams.get("page") || ""
  const call = async (path, params) => {
    const u = new URL(YT + path)
    for (const [k, v] of Object.entries({ ...params, key: env.YOUTUBE_API_KEY })) if (v) u.searchParams.set(k, v)
    const r = await fetch(u)
    const d = await r.json()
    if (!r.ok) throw new Error(d?.error?.errors?.[0]?.reason || "youtube")
    return d
  }
  let out, ttl = 1800
  try {
    if (kind === "trending") {
      const cat = CATS[url.searchParams.get("cat")] || ""
      const d = await call("videos", { part: "snippet,contentDetails,statistics", chart: "mostPopular", regionCode: region, videoCategoryId: cat, maxResults: "24", pageToken: page, hl: "pt" })
      out = { items: d.items.map(slim), next: d.nextPageToken || "" }
    } else if (kind === "search") {
      if (!q) return json({ items: [] })
      const s = await call("search", { part: "snippet", q, type: "video", maxResults: "24", regionCode: region, relevanceLanguage: "pt", safeSearch: "moderate", pageToken: page })
      const ids = s.items.map((x) => x.id.videoId).filter(Boolean).join(",")
      const d = ids ? await call("videos", { part: "snippet,contentDetails,statistics", id: ids }) : { items: [] }
      out = { items: d.items.map(slim), next: s.nextPageToken || "" }
      ttl = 6 * 3600
    } else if (kind === "channel") {
      const id = url.searchParams.get("id") || ""
      const pl = "UU" + id.slice(2)
      const p = await call("playlistItems", { part: "snippet", playlistId: pl, maxResults: "24", pageToken: page })
      const ids = p.items.map((x) => x.snippet?.resourceId?.videoId).filter(Boolean).join(",")
      const d = ids ? await call("videos", { part: "snippet,contentDetails,statistics", id: ids }) : { items: [] }
      out = { items: d.items.map(slim), next: p.nextPageToken || "" }
    } else return json({ error: "notfound" }, 404)
  } catch (e) {
    return json({ error: String(e.message || e) }, 502)
  }
  const res = new Response(JSON.stringify(out), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${ttl}` } })
  await cache.put(cacheKey, res.clone())
  return res
}

// ---------------------------------------------------------------- jogos grátis da Epic (lista oficial)
async function epicFree() {
  const cache = caches.default
  const key = new Request("https://pilotbox.cache/epic-free-v1")
  const hit = await cache.match(key)
  if (hit) return hit
  let items = []
  try {
    const r = await fetch("https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=pt-PT&country=PT&allowCountries=PT")
    const d = await r.json()
    const els = d?.data?.Catalog?.searchStore?.elements ?? []
    const now = Date.now()
    for (const e of els) {
      const cur = e.promotions?.promotionalOffers?.[0]?.promotionalOffers ?? []
      const next = e.promotions?.upcomingPromotionalOffers?.[0]?.promotionalOffers ?? []
      const offer = cur.find((o) => o.discountSetting?.discountPercentage === 0) ?? next.find((o) => o.discountSetting?.discountPercentage === 0)
      if (!offer) continue
      const start = Date.parse(offer.startDate)
      const end = Date.parse(offer.endDate)
      const slug = e.catalogNs?.mappings?.find((m) => m.pageType === "productHome")?.pageSlug ?? e.offerMappings?.[0]?.pageSlug ?? e.productSlug?.replace(/\/home$/, "")
      if (!slug) continue
      const img = (t) => e.keyImages?.find((k) => k.type === t)?.url
      items.push({
        title: e.title,
        slug,
        desc: e.description ?? "",
        cover: img("OfferImageWide") ?? img("DieselStoreFrontWide") ?? img("Thumbnail") ?? img("OfferImageTall") ?? "",
        start,
        end,
        now: start <= now && now < end,
      })
    }
  } catch {
    items = []
  }
  const res = new Response(JSON.stringify({ items }), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=3600" } })
  if (items.length) await cache.put(key, res.clone())
  return res
}

// ---------------------------------------------------------------- jogos que dá para jogar no GeForce NOW (lista pública da NVIDIA)
async function gfnGames() {
  const cache = caches.default
  const key = new Request("https://pilotbox.cache/gfn-games-v2")
  const hit = await cache.match(key)
  if (hit) return hit
  let items = []
  try {
    const r = await fetch("https://static.nvidiagrid.net/supported-public-game-list/locales/gfnpc-en-US.json")
    const d = await r.json()
    for (const g of d) {
      if (g.status !== "AVAILABLE") continue
      const steam = Number(/app\/(\d+)/.exec(g.steamUrl || "")?.[1]) || undefined
      items.push({ id: g.id, title: String(g.title).replace(/[®™]/g, "").trim(), store: g.store, steam, free: (g.genres || []).includes("Free To Play"), genre: (g.genres || []).find((x) => x !== "Free To Play") || "", genres: (g.genres || []).filter((x) => x !== "Free To Play") })
    }
  } catch {
    items = []
  }
  const res = new Response(JSON.stringify({ items }), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=43200" } })
  if (items.length) await cache.put(key, res.clone())
  return res
}

// ---------------------------------------------------------------- jogos grátis mais jogados do Steam
async function steamFree() {
  const cache = caches.default
  const key = new Request("https://pilotbox.cache/steam-free-v3")
  const hit = await cache.match(key)
  if (hit) return hit
  const items = []
  const add = (d, genre) => {
    for (const it of d.items || []) {
      const appid = Number(/apps\/(\d+)\//.exec(it.logo || "")?.[1])
      if (!appid) continue
      const prev = items.find((x) => x.appid === appid)
      if (prev) {
        if (genre && !prev.genre) prev.genre = genre
        continue
      }
      items.push({ appid, title: String(it.name).replace(/[®™]/g, "").trim(), cover: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appid}/header.jpg`, genre })
    }
  }
  const q = (extra) => fetch(`https://store.steampowered.com/search/results/?category1=998&filter=topsellers&json=1&cc=PT&l=portuguese&${extra}`).then((r) => r.json())
  try {
    // por categoria (a primeira que bate fica): tiros, desporto, corridas, estratégia, aventura/RPG, festa, ação
    const GEN = [["tiros", 1774], ["desporto", 701], ["corridas", 699], ["estrategia", 9], ["aventura", 122], ["festa", 597], ["acao", 19]]
    const res = await Promise.all(GEN.map(([, tag]) => q(`tags=113,${tag}&count=60`).catch(() => ({}))))
    GEN.forEach(([g], i) => add(res[i], g))
    for (const start of [0, 100]) add(await q(`tags=113&count=100&start=${start}`).catch(() => ({})), undefined)
  } catch {}
  const res = new Response(JSON.stringify({ items }), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=43200" } })
  if (items.length) await cache.put(key, res.clone())
  return res
}

// ---------------------------------------------------------------- capa oficial de um jogo (Epic pelo nome da página, senão Steam)
async function gameArt(title, slug, appid) {
  title = title.slice(0, 120)
  slug = slug.replace(/[^\w-]/g, "").slice(0, 80)
  const cache = caches.default
  const key = new Request(`https://pilotbox.cache/art-v2/${encodeURIComponent(title.toLowerCase())}/${slug}/${appid}`)
  const hit = await cache.match(key)
  if (hit) return hit
  const norm = (t) => String(t).toLowerCase().replace(/[^a-z0-9]/g, "")
  let cover = ""
  try {
    if (slug) {
      const r = await fetch(`https://store.epicgames.com/pt-PT/p/${slug}`, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "accept-language": "pt-PT" } })
      const m = /property="og:image" content="([^"]+)"/.exec(await r.text())
      if (m) cover = m[1] + (m[1].includes("?") ? "" : "?resize=1&w=640")
    }
    if (!cover && !appid && title) {
      const r = await fetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&cc=PT&l=portuguese`)
      const d = await r.json()
      const items = d.items || []
      const it = items.find((x) => norm(x.name) === norm(title)) || items.find((x) => norm(x.name).startsWith(norm(title)))
      if (it?.id) appid = it.id
    }
    if (!cover && appid) {
      // a imagem oficial do Steam (os jogos novos têm um endereço com código, por isso pergunta-se ao Steam)
      const r = await fetch(`https://store.steampowered.com/api/appdetails?appids=${appid}&filters=basic&cc=PT`)
      const d = await r.json()
      cover = d?.[appid]?.data?.header_image || ""
    }
  } catch {}
  const res = new Response(JSON.stringify({ cover }), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=604800" } })
  await cache.put(key, res.clone())
  return res
}
