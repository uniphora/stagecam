export async function loadVideo(url: string): Promise<HTMLVideoElement> {
  const video = document.createElement('video')
  video.src = url
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve()
    video.onerror = () => reject(new Error('Could not load video'))
  })
  return video
}

/**
 * Probe source frame rate via Mediabunny. Falls back to 30 when unknown.
 */
export async function probeVideoFps(url: string): Promise<number> {
  try {
    const { ALL_FORMATS, Input, UrlSource } = await import('mediabunny')
    const input = new Input({
      source: new UrlSource(url),
      formats: ALL_FORMATS,
    })
    const track = await input.getPrimaryVideoTrack()
    if (!track) return 30
    const metrics = await track.computeFrameRateMetrics({ targetPacketCount: 256 })
    const fps =
      metrics.underlyingFrameRate ??
      metrics.bestGuessFrameRate ??
      metrics.averageFrameRate
    if (!Number.isFinite(fps) || fps < 1 || fps > 240) return 30
    // Keep a sensible precision for encoders
    return Math.round(fps * 1000) / 1000
  } catch (err) {
    console.warn('Could not probe source FPS', err)
    return 30
  }
}

export async function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  if (Math.abs(video.currentTime - time) < 1 / 120) return
  video.pause()
  video.currentTime = Math.max(0, Math.min(video.duration || time, time))
  await new Promise<void>((resolve, reject) => {
    const onSeeked = () => {
      cleanup()
      resolve()
    }
    const onError = () => {
      cleanup()
      reject(new Error('Seek failed'))
    }
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onError)
    }
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('error', onError)
  })
}

/** Tracking / detect max edge — keep ML fast; export uses original video separately. */
export const TRACK_MAX_EDGE = 960

export type FrameCanvas = {
  canvas: HTMLCanvasElement
  sx: number
  sy: number
}

/**
 * Draw the current video frame into a (reused) canvas scaled to maxEdge.
 * Reusing the canvas avoids GC thrash across thousands of track frames.
 */
export function drawVideoFrame(
  video: HTMLVideoElement,
  maxEdge = TRACK_MAX_EDGE,
  reuse?: HTMLCanvasElement | null,
): FrameCanvas {
  const vw = video.videoWidth
  const vh = video.videoHeight
  const scale = Math.min(1, maxEdge / Math.max(vw, vh))
  const w = Math.max(2, Math.round(vw * scale))
  const h = Math.max(2, Math.round(vh * scale))
  const canvas = reuse && reuse.width === w && reuse.height === h ? reuse : document.createElement('canvas')
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(video, 0, 0, w, h)
  return { canvas, sx: vw / w, sy: vh / h }
}
