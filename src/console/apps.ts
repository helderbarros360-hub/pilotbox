// Apps que abrem DENTRO da Pilotbox (com os leitores oficiais de cada serviço).
// Os sites completos do YouTube, Spotify e Twitch não deixam ser abertos dentro de outro site,
// mas os leitores deles sim: vídeos/canais, playlists e diretos.
export type AppEntry = { id: string; title: string; sub: string; src: () => string }
export type InBoxApp = { title: string; color: string; icon: string; note: string; controls: string; list: AppEntry[] }

const yt = (channelId: string, title: string, sub: string): AppEntry => ({
  id: channelId,
  title,
  sub,
  // a lista "UU..." é a lista de vídeos carregados pelo canal (do mais recente para o mais antigo)
  src: () => `https://www.youtube-nocookie.com/embed/videoseries?list=UU${channelId.slice(2)}&autoplay=1&enablejsapi=1&rel=0`,
})
const sp = (id: string, title: string, sub: string): AppEntry => ({ id, title, sub, src: () => `https://open.spotify.com/embed/playlist/${id}?theme=0` })
const tw = (channel: string, title: string, sub: string): AppEntry => ({
  id: channel,
  title,
  sub,
  src: () => `https://player.twitch.tv/?channel=${channel}&parent=${location.hostname}&autoplay=true&muted=false`,
})

export const IN_BOX: Record<string, InBoxApp> = {
  youtube: {
    title: "YouTube",
    color: "#ff0033",
    icon: "▶️",
    note: "Os vídeos mais recentes de cada canal. Se não começar sozinho, carrega no vídeo.",
    controls: "✕ tocar/pausar · L1/R1 vídeo anterior/seguinte",
    list: [
      yt("UCX6OQ3DkcsbYNE6H8uQQuVA", "MrBeast", "Desafios e entretenimento"),
      yt("UCY1kMZp36IQSyNx_9h4mpCg", "Mark Rober", "Ciência e engenhocas"),
      yt("UCRijo3ddMTht_IHyNSNXpNQ", "Dude Perfect", "Desporto e truques"),
      yt("UCsXVk37bltHxD1rDPwtNM8Q", "Kurzgesagt", "Ciência animada"),
      yt("UC-lHJZR3Gqxm24_Vd_AJ5Yw", "PewDiePie", "Jogos e vlogs"),
    ],
  },
  spotify: {
    title: "Spotify",
    color: "#1db954",
    icon: "🎵",
    note: "Com sessão iniciada no Spotify neste aparelho ouves as músicas inteiras; sem sessão, só 30 segundos de cada.",
    controls: "Usa o rato ou o toque para escolher músicas",
    list: [
      sp("37i9dQZEVXbKyJS56d1pgi", "Top 50 Portugal", "O que se ouve em Portugal"),
      sp("37i9dQZEVXbMDoHDwVN2tF", "Top 50 Global", "As mais ouvidas do mundo"),
      sp("37i9dQZF1DXcBWIGoYBM5M", "Today's Top Hits", "Os êxitos do momento"),
      sp("37i9dQZF1DX0XUsuxWHRQd", "RapCaviar", "Rap e hip-hop"),
      sp("37i9dQZF1DWWQRwui0ExPn", "lofi beats", "Para relaxar ou estudar"),
    ],
  },
  twitch: {
    title: "Twitch",
    color: "#9146ff",
    icon: "📺",
    note: "Diretos em tempo real. Se o canal estiver offline, aparece a gravação ou o aviso da Twitch.",
    controls: "△ ecrã inteiro",
    list: [
      tw("ibai", "Ibai", "Entretenimento · ES"),
      tw("gaules", "Gaules", "CS e futebol · PT-BR"),
      tw("auronplay", "AuronPlay", "Jogos · ES"),
      tw("kaicenat", "Kai Cenat", "Entretenimento · EN"),
      tw("xqc", "xQc", "Jogos · EN"),
    ],
  },
}
