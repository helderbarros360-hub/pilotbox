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
