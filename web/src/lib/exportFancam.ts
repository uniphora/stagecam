import {
  ALL_FORMATS,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_VERY_HIGH,
  UrlSource,
} from 'mediabunny'
import { fancamCrop, personBoxWithLead, type Aspect, type Framing } from './camera'
import { type KeyHit } from './smooth'
import type { BBox } from './math'

/**
 * Export size presets. `source` sizes the 9:16 canvas from the original video
 * (no downscale for landscape: height = source height).
 * `demo` is a special mode: one full-frame video with tracking boxes drawn.
 */
export type ExportQuality = 'source' | '720' | '1080' | '1440' | '2160' | 'demo'

/** Key used for the single demonstration export job. */
export const DEMO_EXPORT_ID = 'demo'

/** Distinct box colors for the demonstration overlay (no labels). */
export const DEMO_BOX_COLORS = ['#22d3ee', '#f472b6', '#a3e635', '#fbbf24', '#818cf8', '#fb7185']

export const EXPORT_PRESETS: Record<
  ExportQuality,
  { short: string; label: string; fixed?: { outW: number; outH: number } }
> = {
  source: {
    short: 'Source',
    label: 'Source · native 9:16 from original',
  },
  '720': { short: '720p', label: '720p · 720×1280', fixed: { outW: 720, outH: 1280 } },
  '1080': { short: '1080p', label: '1080p · 1080×1920', fixed: { outW: 1080, outH: 1920 } },
  '1440': { short: '1440p', label: '1440p · 1440×2560', fixed: { outW: 1440, outH: 2560 } },
  '2160': { short: '4K', label: '4K · 2160×3840', fixed: { outW: 2160, outH: 3840 } },
  demo: {
    short: 'Demo',
    label: 'Source with tracking - Demonstration',
  },
}

export function sourceVerticalSize(videoW: number, videoH: number): { outW: number; outH: number } {
  const ar = 9 / 16
  let outH = videoH
  let outW = Math.round(outH * ar)
  if (outW > videoW) {
    outW = videoW
    outH = Math.round(outW / ar)
  }
  outW = Math.max(2, outW - (outW % 2))
  outH = Math.max(2, outH - (outH % 2))
  return { outW, outH }
}

export function resolveExportSize(
  quality: ExportQuality,
  videoW: number,
  videoH: number,
): { outW: number; outH: number } {
  if (quality === 'demo') {
    return { outW: even(videoW), outH: even(videoH) }
  }
  const preset = EXPORT_PRESETS[quality]
  if (preset.fixed) return { ...preset.fixed }
  return sourceVerticalSize(videoW, videoH)
}

function even(n: number): number {
  const r = Math.round(n)
  return Math.max(2, r - (r % 2))
}

/**
 * Render a vertical fancam MP4 by cropping each decoded frame from the
 * original video. Progress is reported via conversion.onProgress (0–1).
 */
export async function exportFancam(opts: {
  videoUrl: string
  path: KeyHit[]
  videoW: number
  videoH: number
  startTime?: number
  endTime?: number
  aspect?: Aspect
  framing?: Framing
  punchIn?: number
  quality?: ExportQuality
  outW?: number
  outH?: number
  frameRate?: number
  signal?: AbortSignal
  onProgress?: (p: { progress: number; processedTime: number }) => void
}): Promise<Blob> {
  const aspect = opts.aspect ?? '9:16'
  const framing = opts.framing ?? 'full_body'
  const punchIn = opts.punchIn ?? 1.15
  const quality = opts.quality ?? 'source'
  const resolved = resolveExportSize(quality, opts.videoW, opts.videoH)
  const outW = opts.outW ?? resolved.outW
  const outH = opts.outH ?? resolved.outH
  const startTime = Math.max(0, opts.startTime ?? 0)

  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')!

  const input = new Input({
    source: new UrlSource(opts.videoUrl),
    formats: ALL_FORMATS,
  })

  // Prefer caller FPS (source probe); otherwise measure from the file
  let frameRate = opts.frameRate
  if (frameRate == null || !Number.isFinite(frameRate) || frameRate < 1) {
    try {
      const track = await input.getPrimaryVideoTrack()
      const metrics = track
        ? await track.computeFrameRateMetrics({ targetPacketCount: 256 })
        : null
      frameRate =
        metrics?.underlyingFrameRate ??
        metrics?.bestGuessFrameRate ??
        metrics?.averageFrameRate ??
        30
    } catch {
      frameRate = 30
    }
  }
  if (!Number.isFinite(frameRate) || frameRate < 1 || frameRate > 240) frameRate = 30

  const target = new BufferTarget()
  const output = new Output({
    format: new Mp4OutputFormat(),
    target,
  })

  const trim: { start: number; end?: number } = { start: startTime }
  if (opts.endTime != null && opts.endTime > startTime) trim.end = opts.endTime

  const conversion = await Conversion.init({
    input,
    output,
    trim,
    video: {
      width: outW,
      height: outH,
      fit: 'fill',
      frameRate,
      quality: QUALITY_VERY_HIGH,
      process: (sample) => {
        const t = startTime + sample.timestamp
        const person = personBoxWithLead(opts.path, t)
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, outW, outH)
        if (!person) return canvas

        const crop = fancamCrop(person, opts.videoW, opts.videoH, aspect, framing, punchIn)
        const sx = (crop.x / opts.videoW) * sample.displayWidth
        const sy = (crop.y / opts.videoH) * sample.displayHeight
        const sw = (crop.w / opts.videoW) * sample.displayWidth
        const sh = (crop.h / opts.videoH) * sample.displayHeight
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        sample.draw(ctx, sx, sy, sw, sh, 0, 0, outW, outH)
        return canvas
      },
    },
    audio: {
      quality: QUALITY_VERY_HIGH,
    },
  })

  // Must be set before execute() — execute options do not take onProgress
  conversion.onProgress = (progress, processedTime) => {
    opts.onProgress?.({ progress, processedTime })
  }

  await conversion.execute({
    pauseSignal: opts.signal,
  })

  if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError')

  const buf = target.buffer
  if (!buf) throw new Error('Export produced empty buffer')
  return new Blob([buf], { type: 'video/mp4' })
}

export type DemoTrack = {
  /** Smoothed path for this person. */
  path: KeyHit[]
  /** Frame stroke color. */
  color: string
}

/** Rounded rectangle helper for the tracking overlay. */
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

/**
 * Render the full wideshot with the camera frames (9:16 crops) overlaid.
 * Each frame is a rounded rect with a subject peek; overlapping frames are
 * staggered in depth/size so a crowded scene stays readable.
 */
export async function exportTrackingDemo(opts: {
  videoUrl: string
  tracks: DemoTrack[]
  videoW: number
  videoH: number
  aspect?: Aspect
  framing?: Framing
  punchIn?: number
  startTime?: number
  endTime?: number
  frameRate?: number
  signal?: AbortSignal
  onProgress?: (p: { progress: number; processedTime: number }) => void
}): Promise<Blob> {
  const outW = even(opts.videoW)
  const outH = even(opts.videoH)
  const startTime = Math.max(0, opts.startTime ?? 0)
  const aspect = opts.aspect ?? '9:16'
  const framing = opts.framing ?? 'full_body'
  const punchIn = opts.punchIn ?? 1.15

  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')!

  const input = new Input({ source: new UrlSource(opts.videoUrl), formats: ALL_FORMATS })

  let frameRate = opts.frameRate
  if (frameRate == null || !Number.isFinite(frameRate) || frameRate < 1) {
    try {
      const track = await input.getPrimaryVideoTrack()
      const metrics = track
        ? await track.computeFrameRateMetrics({ targetPacketCount: 256 })
        : null
      frameRate =
        metrics?.underlyingFrameRate ??
        metrics?.bestGuessFrameRate ??
        metrics?.averageFrameRate ??
        30
    } catch {
      frameRate = 30
    }
  }
  if (!Number.isFinite(frameRate) || frameRate < 1 || frameRate > 240) frameRate = 30

  const target = new BufferTarget()
  const output = new Output({ format: new Mp4OutputFormat(), target })

  const trim: { start: number; end?: number } = { start: startTime }
  if (opts.endTime != null && opts.endTime > startTime) trim.end = opts.endTime

  const unit = Math.min(outW, outH) / 100
  const stroke = Math.max(2, Math.round(unit * 0.7))
  const radius = Math.round(unit * 2.2)

  const conversion = await Conversion.init({
    input,
    output,
    trim,
    video: {
      width: outW,
      height: outH,
      fit: 'fill',
      frameRate,
      quality: QUALITY_VERY_HIGH,
      process: (sample) => {
        const t = startTime + sample.timestamp
        sample.draw(ctx, 0, 0, sample.displayWidth, sample.displayHeight, 0, 0, outW, outH)

        const sx = outW / opts.videoW
        const sy = outH / opts.videoH

        // Build crops, then sort back-to-front by center so overlap reads clearly.
        const crops = opts.tracks
          .map((track) => {
            const person = personBoxWithLead(track.path, t)
            if (!person) return null
            const crop = fancamCrop(person, opts.videoW, opts.videoH, aspect, framing, punchIn)
            return { crop, color: track.color }
          })
          .filter((c): c is { crop: BBox; color: string } => c !== null)
          .sort((a, b) => a.crop.x + a.crop.w / 2 - (b.crop.x + b.crop.w / 2))

        for (const { crop, color } of crops) {
          const x = crop.x * sx
          const y = crop.y * sy
          const w = crop.w * sx
          const h = crop.h * sy
          if (w < 4 || h < 4) continue

          ctx.save()
          // faint inner tint so overlapping frames don't turn into a blob
          roundRect(ctx, x, y, w, h, radius)
          ctx.fillStyle = 'rgb(255 255 255 / 4%)'
          ctx.fill()
          ctx.strokeStyle = color
          ctx.lineWidth = stroke
          ctx.lineJoin = 'round'
          ctx.shadowColor = 'rgb(0 0 0 / 55%)'
          ctx.shadowBlur = stroke * 2.5
          ctx.stroke()
          ctx.restore()

          // corner ticks for a camera-viewfinder read
          const tick = Math.min(w, h) * 0.14
          ctx.save()
          ctx.strokeStyle = color
          ctx.lineWidth = stroke * 1.8
          ctx.lineCap = 'round'
          ctx.beginPath()
          ctx.moveTo(x, y + tick)
          ctx.lineTo(x, y)
          ctx.lineTo(x + tick, y)
          ctx.moveTo(x + w - tick, y)
          ctx.lineTo(x + w, y)
          ctx.lineTo(x + w, y + tick)
          ctx.moveTo(x, y + h - tick)
          ctx.lineTo(x, y + h)
          ctx.lineTo(x + tick, y + h)
          ctx.moveTo(x + w - tick, y + h)
          ctx.lineTo(x + w, y + h)
          ctx.lineTo(x + w, y + h - tick)
          ctx.stroke()
          ctx.restore()
        }
        return canvas
      },
    },
    audio: { quality: QUALITY_VERY_HIGH },
  })

  conversion.onProgress = (progress, processedTime) => {
    opts.onProgress?.({ progress, processedTime })
  }

  await conversion.execute({ pauseSignal: opts.signal })
  if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError')

  const buf = target.buffer
  if (!buf) throw new Error('Export produced empty buffer')
  return new Blob([buf], { type: 'video/mp4' })
}
