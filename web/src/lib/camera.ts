import type { BBox } from './math'
import { boxAtTime, type KeyHit } from './smooth'

export type Framing = 'full_body' | 'upper' | 'tight'
export type Aspect = '9:16' | '1:1' | '16:9'

const ASPECT: Record<Aspect, number> = {
  '9:16': 9 / 16,
  '1:1': 1,
  '16:9': 16 / 9,
}

/**
 * Build a 9:16 (or other) follow-crop around a person box.
 * punchIn > 1 = tighter zoom; framing adds padding bias.
 */
export function fancamCrop(
  person: BBox,
  videoW: number,
  videoH: number,
  aspect: Aspect = '9:16',
  framing: Framing = 'full_body',
  punchIn = 1,
): BBox {
  const ar = ASPECT[aspect]
  const cx = person.x + person.w / 2
  let cy = person.y + person.h / 2
  if (framing === 'upper') cy = person.y + person.h * 0.38
  if (framing === 'tight') cy = person.y + person.h * 0.42

  const pad =
    framing === 'tight' ? 1.05 : framing === 'upper' ? 1.25 : 1.45
  let h = (person.h * pad) / Math.max(0.85, punchIn)
  let w = h * ar
  if (w < person.w * 1.05) {
    w = person.w * 1.05
    h = w / ar
  }

  // Fit in frame
  if (h > videoH) {
    h = videoH
    w = h * ar
  }
  if (w > videoW) {
    w = videoW
    h = w / ar
  }

  let x = cx - w / 2
  let y = cy - h / 2
  x = Math.max(0, Math.min(videoW - w, x))
  y = Math.max(0, Math.min(videoH - h, y))
  return { x, y, w, h, score: person.score }
}

export function cropAtTime(
  path: KeyHit[],
  time: number,
  videoW: number,
  videoH: number,
  aspect: Aspect,
  framing: Framing,
  punchIn: number,
): BBox | null {
  const box = personBoxWithLead(path, time)
  if (!box) return null
  return fancamCrop(box, videoW, videoH, aspect, framing, punchIn)
}

/** How far ahead (seconds) the camera looks when anticipating motion. */
const LEAD_LOOKAHEAD = 0.35
/** Fraction of the predicted travel used as lead, capped per axis. */
const LEAD_GAIN = 0.55

/**
 * Nudge the subject box toward where it is heading so the crop moves first
 * and leaves breathing room in the direction of travel (natural camera work).
 * Only the position shifts; the box size stays untouched. The crop's clamp to
 * the video bounds means this never forces space that doesn't exist.
 */
export function personBoxWithLead(path: KeyHit[], time: number): BBox | null {
  const box = boxAtTime(path, time)
  if (!box) return null
  const ahead = boxAtTime(path, time + LEAD_LOOKAHEAD)
  if (!ahead) return box
  const dx = (ahead.x + ahead.w / 2 - (box.x + box.w / 2)) * LEAD_GAIN
  const dy = (ahead.y + ahead.h / 2 - (box.y + box.h / 2)) * LEAD_GAIN
  const capX = box.w * 0.35
  const capY = box.h * 0.2
  const lx = Math.max(-capX, Math.min(capX, dx))
  const ly = Math.max(-capY, Math.min(capY, dy))
  return { ...box, x: box.x + lx, y: box.y + ly }
}

/** Smooth the crop rectangle itself to kill framing jitter. */
export function smoothCropPath(
  personPath: KeyHit[],
  videoW: number,
  videoH: number,
  aspect: Aspect,
  framing: Framing,
  punchIn: number,
  strength: number,
): KeyHit[] {
  const raw = personPath.map((h) => ({
    time: h.time,
    box: fancamCrop(h.box, videoW, videoH, aspect, framing, punchIn),
  }))
  if (!raw.length) return []
  const s = Math.min(1, Math.max(0, strength))
  // Position can follow; size/zoom stays much calmer
  const alphaPos = 0.18 + (1 - s) * 0.28
  const alphaSize = 0.06 + (1 - s) * 0.12
  const out: KeyHit[] = []
  let prev: BBox | null = null
  for (const h of raw) {
    let box = h.box
    if (prev) {
      const tw = prev.w * (1 - alphaSize) + box.w * alphaSize
      const th = prev.h * (1 - alphaSize) + box.h * alphaSize
      const tcx = (prev.x + prev.w / 2) * (1 - alphaPos) + (box.x + box.w / 2) * alphaPos
      const tcy = (prev.y + prev.h / 2) * (1 - alphaPos) + (box.y + box.h / 2) * alphaPos
      box = {
        w: tw,
        h: th,
        x: tcx - tw / 2,
        y: tcy - th / 2,
        score: box.score,
      }
    }
    prev = box
    out.push({ time: h.time, box })
  }
  return out
}
