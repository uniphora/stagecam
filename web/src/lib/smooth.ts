import type { TrackedDet } from './identity'
import { clampBox, type BBox } from './math'

export type KeyHit = {
  time: number
  box: BBox
  usedFace?: boolean
  score?: number
}

export type SmoothOpts = {
  /** 0 = minimal lag (still de-jittered), 1 = max cinematic smooth */
  strength: number
  /** Analysis / keyframe spacing hint */
  maxGapSec?: number
  videoW: number
  videoH: number
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}

function lerpBox(a: BBox, b: BBox, t: number): BBox {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    w: lerp(a.w, b.w, t),
    h: lerp(a.h, b.h, t),
    score: lerp(a.score ?? 1, b.score ?? 1, t),
  }
}

/** Ease in-out for keyframe interpolation (smoothstep). */
function ease(t: number) {
  const x = Math.min(1, Math.max(0, t))
  return x * x * (3 - 2 * x)
}

/**
 * Build a dense, jitter-free path from sparse identity hits.
 * Position follows more readily than size — action-driven box shrink/grow is damped.
 */
export function smoothPersonPath(
  hits: KeyHit[],
  startTime: number,
  endTime: number,
  fps: number,
  opts: SmoothOpts,
): KeyHit[] {
  if (hits.length === 0) return []
  const sorted = [...hits].sort((a, b) => a.time - b.time)
  const maxGap = opts.maxGapSec ?? 2.5
  const step = 1 / Math.max(8, fps)
  const strength = Math.min(1, Math.max(0, opts.strength))

  const dense: KeyHit[] = []
  for (let t = startTime; t <= endTime + 1e-9; t += step) {
    let i = 0
    while (i < sorted.length && sorted[i].time < t - 1e-6) i++
    if (i === 0) {
      // Only bridge small gaps before the first hit; never trail forever.
      if (sorted[0].time - t > maxGap) continue
      dense.push({ time: t, box: { ...sorted[0].box }, usedFace: false, score: 0.2 })
      continue
    }
    if (i >= sorted.length) {
      if (t - sorted[sorted.length - 1].time > maxGap) continue
      dense.push({
        time: t,
        box: { ...sorted[sorted.length - 1].box },
        usedFace: false,
        score: 0.2,
      })
      continue
    }
    const a = sorted[i - 1]
    const b = sorted[i]
    const gap = b.time - a.time
    if (gap > maxGap) {
      // Long hole in the track: don't hold a stale box across it.
      continue
    }
    const u = ease((t - a.time) / Math.max(1e-6, gap))
    // Size eases slower than position so crouch/jump less pops framing
    const uSize = ease(u * u)
    const pos = lerpBox(a.box, b.box, u)
    const sized = lerpBox(a.box, b.box, uSize)
    const cx = pos.x + pos.w / 2
    const cy = pos.y + pos.h / 2
    dense.push({
      time: t,
      box: {
        w: sized.w,
        h: sized.h,
        x: cx - sized.w / 2,
        y: cy - sized.h / 2,
        score: lerp(a.score ?? 1, b.score ?? 1, u) * 0.85,
      },
      usedFace: false,
      score: lerp(a.score ?? 1, b.score ?? 1, u) * 0.85,
    })
  }

  // Position EMA faster than size EMA — less jumpy zoom/framing
  const alphaPos = lerp(0.5, 0.14, strength)
  const alphaSize = lerp(0.28, 0.06, strength)
  const out: KeyHit[] = []
  let prev: BBox | null = null
  for (const h of dense) {
    let box = { ...h.box }
    if (prev) {
      const tw = lerp(prev.w, box.w, alphaSize)
      const th = lerp(prev.h, box.h, alphaSize)
      const tcx = lerp(prev.x + prev.w / 2, box.x + box.w / 2, alphaPos)
      const tcy = lerp(prev.y + prev.h / 2, box.y + box.h / 2, alphaPos)
      box = {
        w: tw,
        h: th,
        x: tcx - tw / 2,
        y: tcy - th / 2,
        score: box.score,
      }
    }
    box = clampBox(box, opts.videoW, opts.videoH)
    prev = box
    out.push({ ...h, box })
  }
  return out
}

export function hitsFromFrames(
  frames: { time: number; detections: TrackedDet[] }[],
  personId: string,
): KeyHit[] {
  const hits: KeyHit[] = []
  for (const f of frames) {
    const d = f.detections.find((x) => x.id === personId)
    if (d) hits.push({ time: f.time, box: d.box, usedFace: d.usedFace, score: d.score })
  }
  return hits
}

/** Sample smoothed path at arbitrary time (for scrub preview). */
export function boxAtTime(path: KeyHit[], time: number): BBox | null {
  if (!path.length) return null
  if (time <= path[0].time) return path[0].box
  if (time >= path[path.length - 1].time) return path[path.length - 1].box
  let i = 1
  while (i < path.length && path[i].time < time) i++
  const a = path[i - 1]
  const b = path[i]
  const u = (time - a.time) / Math.max(1e-6, b.time - a.time)
  const e = ease(u)
  const eSize = ease(e * e)
  const pos = lerpBox(a.box, b.box, e)
  const sized = lerpBox(a.box, b.box, eSize)
  const cx = pos.x + pos.w / 2
  const cy = pos.y + pos.h / 2
  return {
    w: sized.w,
    h: sized.h,
    x: cx - sized.w / 2,
    y: cy - sized.h / 2,
    score: pos.score,
  }
}
