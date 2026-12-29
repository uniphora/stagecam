import type { TrackedDet } from './identity'

/** Detections from the frame closest to time `t`. */
export function detsNearTime(frames: { time: number; detections: TrackedDet[] }[], t: number) {
  if (!frames.length) return []
  let best = frames[0]
  let bestD = Infinity
  for (const f of frames) {
    const d = Math.abs(f.time - t)
    if (d < bestD) {
      bestD = d
      best = f
    }
  }
  return best.detections
}
