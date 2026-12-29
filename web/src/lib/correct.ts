import type { FrameResult } from './analyze'
import type { TrackedDet } from './identity'
import { centerDist, iou, type BBox } from './math'

export type CorrectionResult = {
  frames: FrameResult[]
  touched: number
}

function nearestFrameIndex(frames: FrameResult[], time: number): number {
  if (!frames.length) return -1
  let best = 0
  let bestD = Infinity
  for (let i = 0; i < frames.length; i++) {
    const d = Math.abs(frames[i].time - time)
    if (d < bestD) {
      bestD = d
      best = i
    }
  }
  return best
}

function detFor(frame: FrameResult, personId: string): TrackedDet | undefined {
  return frame.detections.find((d) => d.id === personId)
}

function predictBox(prev: BBox, dt: number, vx: number, vy: number): BBox {
  return {
    ...prev,
    x: prev.x + vx * dt,
    y: prev.y + vy * dt,
  }
}

function velocity(a: BBox, b: BBox, dt: number): { vx: number; vy: number } {
  if (dt <= 1e-6) return { vx: 0, vy: 0 }
  return {
    vx: (b.x + b.w / 2 - (a.x + a.w / 2)) / dt,
    vy: (b.y + b.h / 2 - (a.y + a.h / 2)) / dt,
  }
}

function bestCandidate(
  boxes: BBox[],
  predicted: BBox,
  diag: number,
): { box: BBox; score: number } | null {
  let best: BBox | null = null
  let bestScore = -1
  for (const b of boxes) {
    const i = iou(b, predicted)
    const dist = centerDist(b, predicted) / Math.max(diag, 1)
    const score = i * 0.55 + Math.max(0, 1 - dist * 3.2) * 0.45
    if (score > bestScore) {
      bestScore = score
      best = b
    }
  }
  return best ? { box: best, score: bestScore } : null
}

/**
 * WARNING: steal=true deletes other people overlapping this box (IoU≥0.4).
 * That caused identity mixups when propagating corrections — keep unused
 * until a safer non-destructive corrector exists.
 */
function setPersonBox(
  frame: FrameResult,
  personId: string,
  meta: { name: string; color: string },
  box: BBox,
  steal = true,
): FrameResult {
  let detections = frame.detections.map((d) => ({ ...d, box: { ...d.box } }))
  if (steal) {
    detections = detections.filter((d) => {
      if (d.id === personId) return true
      return iou(d.box, box) < 0.4
    })
  }
  const existing = detections.findIndex((d) => d.id === personId)
  const next: TrackedDet = {
    id: personId,
    name: meta.name,
    color: meta.color,
    box: { ...box },
    score: 1,
    usedFace: false,
  }
  if (existing >= 0) detections[existing] = next
  else detections.push(next)
  return { time: frame.time, detections }
}

function clearPerson(frame: FrameResult, personId: string): FrameResult {
  return {
    time: frame.time,
    detections: frame.detections.filter((d) => d.id !== personId),
  }
}

/**
 * Reassign a person to a box at `time`. The anchor is authoritative: the
 * user's correction (detected or drawn) is exactly right there.
 *
 * Around the anchor we motion-track the person outward. The first stretch
 * (LOCK_SEC) is a confident lock window. Beyond it we keep going while the
 * motion still matches, and allow a short "grace" through frames where it
 * briefly fails (performer jumps, camera cut, occlusion) as long as the track
 * agrees again a little later. We give up after a sustained mismatch, and
 * never go further than MAX_SEC on each side.
 *  - never steal a box firmly owned by someone else,
 *  - never fabricate boxes where there is nothing to lock onto,
 *  - stop early once the existing track has been consistent for a few frames.
 */
export function reassignWithPropagate(
  frames: FrameResult[],
  personId: string,
  meta: { name: string; color: string },
  time: number,
  box: BBox,
  videoW: number,
  videoH: number,
  propagateSec = 3,
): CorrectionResult {
  if (!frames.length) return { frames, touched: 0 }
  const diag = Math.hypot(videoW, videoH)
  const anchor = nearestFrameIndex(frames, time)
  if (anchor < 0) return { frames, touched: 0 }

  const LOCK_SEC = 1
  const GRACE_SEC = 1.2
  const MAX_SEC = Math.max(propagateSec, 3)
  const fps = frames.length > 1 ? Math.max(1, (frames.length - 1) / Math.max(0.01, frames[frames.length - 1].time - frames[0].time)) : 30
  const dtNominal = 1 / fps

  const out = frames.map((f) => ({
    time: f.time,
    detections: f.detections.map((d) => ({ ...d, box: { ...d.box } })),
  }))

  // Anchor: the user's box wins. Drop another person's detection only if it
  // is essentially the same detection (a true identity swap), not a neighbour.
  const anchorF = out[anchor]
  const others = anchorF.detections.filter(
    (d) => d.id !== personId && iou(d.box, box) > 0.65,
  )
  if (others.length) {
    out[anchor] = {
      time: anchorF.time,
      detections: anchorF.detections.filter(
        (d) => d.id === personId || iou(d.box, box) <= 0.65,
      ),
    }
  }
  out[anchor] = setPersonBox(out[anchor], personId, meta, box, false)
  let touched = 1

  const walk = (dir: 1 | -1) => {
    let prevBox = { ...box }
    let prevTime = out[anchor].time
    let vx = 0
    let vy = 0
    let consistent = 0
    let lastGood = 0 // distance (sec) of the last frame we actually matched
    for (let i = anchor + dir; i >= 0 && i < out.length; i += dir) {
      const f = out[i]
      const elapsed = Math.abs(f.time - out[anchor].time)
      if (elapsed > MAX_SEC) break

      const dt = f.time - prevTime
      const predicted = predictBox(prevBox, dt, vx, vy)
      const ownedByOther = (b: BBox) =>
        f.detections.some((d) => d.id !== personId && iou(d.box, b) > 0.6)
      const candidates = f.detections.map((d) => d.box).filter((b) => !ownedByOther(b))
      const pick = bestCandidate(candidates, predicted, diag)
      const current = detFor(f, personId)

      // Nothing to lock onto here. Inside the lock window (or the grace period
      // after a good match) skip ahead; otherwise give up.
      const weak = !pick || pick.score < 0.22
      if (weak) {
        if (current && (current.score ?? 1) <= 0.3) {
          // Drop a stale fabricated box instead of letting it trail forever.
          out[i] = clearPerson(f, personId)
          touched += 1
          prevTime = f.time
          continue
        }
        const inLock = elapsed <= LOCK_SEC
        const inGrace = elapsed - lastGood <= GRACE_SEC
        if (inLock || inGrace) {
          prevTime = f.time
          // Coast the prediction forward; decay confidence in velocity.
          prevBox = predicted
          vx *= 0.85
          vy *= 0.85
          consistent = 0
          continue
        }
        break
      }

      if (current && iou(current.box, pick.box) > 0.7) {
        // Track already agrees with the correction. Update motion and stop
        // once it has been stable for a few frames.
        consistent += 1
        const vel = velocity(prevBox, current.box, Math.abs(dt) || dtNominal)
        vx = 0.6 * vel.vx + 0.4 * vx
        vy = 0.6 * vel.vy + 0.4 * vy
        prevBox = { ...current.box }
        prevTime = f.time
        lastGood = elapsed
        if (consistent >= 4) break
        continue
      }

      // Re-link this frame to the matching detection.
      consistent = 0
      out[i] = setPersonBox(f, personId, meta, pick.box, false)
      touched += 1
      const vel = velocity(prevBox, pick.box, Math.abs(dt) || dtNominal)
      vx = 0.6 * vel.vx + 0.4 * vx
      vy = 0.6 * vel.vy + 0.4 * vy
      prevBox = { ...pick.box }
      prevTime = f.time
      lastGood = elapsed
    }
  }

  walk(1)
  walk(-1)
  return { frames: out, touched }
}

/**
 * Drop a person at `time` and clear neighboring frames that continue the same
 * wrong lock (high IoU with the excluded trajectory).
 */
export function excludeWithPropagate(
  frames: FrameResult[],
  personId: string,
  time: number,
  videoW: number,
  videoH: number,
  propagateSec = 4.0,
): CorrectionResult {
  if (!frames.length) return { frames, touched: 0 }
  const diag = Math.hypot(videoW, videoH)
  const anchor = nearestFrameIndex(frames, time)
  if (anchor < 0) return { frames, touched: 0 }
  const start = detFor(frames[anchor], personId)
  if (!start) return { frames, touched: 0 }

  const out = frames.map((f) => ({
    time: f.time,
    detections: f.detections.map((d) => ({ ...d, box: { ...d.box } })),
  }))
  out[anchor] = clearPerson(out[anchor], personId)
  let touched = 1

  const walk = (dir: 1 | -1) => {
    let prevBox = { ...start.box }
    let prevTime = frames[anchor].time
    let vx = 0
    let vy = 0
    for (let i = anchor + dir; i >= 0 && i < out.length; i += dir) {
      const f = out[i]
      if (Math.abs(f.time - frames[anchor].time) > propagateSec) break
      const cur = detFor(f, personId)
      if (!cur) break
      const dt = f.time - prevTime
      const predicted = predictBox(prevBox, dt, vx, vy)
      const score = iou(cur.box, predicted)
      const dist = centerDist(cur.box, predicted) / Math.max(diag, 1)
      if (score < 0.28 && dist > 0.1) break
      out[i] = clearPerson(f, personId)
      touched += 1
      const vel = velocity(prevBox, cur.box, Math.abs(dt) || 1 / 30)
      if (Math.abs(dt) > 1e-3) {
        vx = vel.vx
        vy = vel.vy
      }
      prevBox = { ...cur.box }
      prevTime = f.time
    }
  }

  walk(1)
  walk(-1)
  return { frames: out, touched }
}
