// Dentro do YouTube/Spotify/Twitch: o comando navega (setas, ✕ = Enter, ○ = voltar)
// e o botão do meio (ou SELECT + START) fecha a app e volta à box.
const { ipcRenderer } = require("electron")
const prev = {}
let hold = { dir: "", next: 0 }
function poll(now) {
  const pads = navigator.getGamepads ? navigator.getGamepads() : []
  for (const gp of pads) {
    if (!gp) continue
    const b = (i) => !!gp.buttons[i] && gp.buttons[i].pressed
    const p = prev[gp.index] || {}
    const cur = { a: b(0), b: b(1), home: b(16), combo: b(8) && b(9) }
    if ((cur.home && !p.home) || (cur.combo && !p.combo)) ipcRenderer.send("pb:pad", "close")
    if (cur.a && !p.a) ipcRenderer.send("pb:pad", "a")
    if (cur.b && !p.b) ipcRenderer.send("pb:pad", "b")
    prev[gp.index] = cur
    // setas (cruz ou analógico), com repetição ao manter
    const x = gp.axes[0] || 0
    const y = gp.axes[1] || 0
    const dir = b(12) || y < -0.6 ? "up" : b(13) || y > 0.6 ? "down" : b(14) || x < -0.6 ? "left" : b(15) || x > 0.6 ? "right" : ""
    if (dir !== hold.dir) {
      hold = { dir, next: now + 400 }
      if (dir) ipcRenderer.send("pb:pad", dir)
    } else if (dir && now >= hold.next) {
      hold.next = now + 120
      ipcRenderer.send("pb:pad", dir)
    }
  }
  requestAnimationFrame(poll)
}
window.addEventListener("DOMContentLoaded", () => requestAnimationFrame(poll))
