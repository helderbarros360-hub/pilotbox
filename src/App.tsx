import { lazy, Suspense } from "react"
import { BrowserRouter, Route, Routes } from "react-router-dom"
import Home from "./Home"

const TvApp = lazy(() => import("./console/TvApp"))
const Controller = lazy(() => import("./console/Controller"))
const RemotePc = lazy(() => import("./console/RemotePc"))

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<div className="fixed inset-0 bg-bg" />}>
        <Routes>
          <Route index element={<Home />} />
          <Route path="tv" element={<TvApp />} />
          <Route path="pc" element={<RemotePc />} />
          <Route path="c" element={<Controller />} />
          <Route path="c/:code" element={<Controller />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
