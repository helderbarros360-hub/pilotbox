import "./lib/install"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@fontsource/unbounded/800.css"
import "./index.css"
import App from "./App"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

if ("serviceWorker" in navigator && !/^(localhost|127\.)/.test(location.hostname)) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}))
}
