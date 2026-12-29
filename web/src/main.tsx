import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { probeIdentityAccuracy } from './lib/analyze'
import { loadVideo } from './lib/video'
import './index.css'

type ProbeOptions = {
  url?: string
  startTime?: number
  endTime?: number
  castSize?: number
  fps?: number
}

/** Dev-only hooks for driving the accuracy probe from devtools/CDP. */
declare global {
  interface Window {
    __stagecamProbe?: (opts?: ProbeOptions) => Promise<unknown>
    __stagecamProbeProgress?: unknown
    __stagecamProbeResult?: unknown
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

async function runProbe(opts?: ProbeOptions) {
  const url = opts?.url ?? `${import.meta.env.BASE_URL}samples/demo/raw-1.mp4`
  const video = await loadVideo(url)
  const result = await probeIdentityAccuracy({
    videoUrl: url,
    duration: video.duration,
    videoW: video.videoWidth,
    videoH: video.videoHeight,
    startTime: opts?.startTime ?? 8,
    endTime: opts?.endTime ?? video.duration,
    castSize: opts?.castSize ?? 5,
    fps: opts?.fps ?? 5,
    onProgress: (p) => {
      window.__stagecamProbeProgress = p
    },
  })
  window.__stagecamProbeResult = result
  console.info('[probe]', result.detail)
  return result
}

if (import.meta.env.DEV) {
  window.__stagecamProbe = runProbe
}
