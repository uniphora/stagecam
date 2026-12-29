import type { FrameResult } from './analyze'
import type { TrackedDet } from './identity'
import { centerDist, type BBox } from './math'

export type CheckIssueKind = 'jump' | 'gap'

export type CheckIssue = {
  id: string
  kind: CheckIssueKind
  personId: string
  time: number
  /** Suggested box from continuity (may be null for gaps). */
  guess: BBox | null
  /** Frame index near the issue. */
  frameIndex: number
  message: string
  severity: number
}

function detFor(frame: FrameResult, personId: string): TrackedDet | undefined {
  return frame.detections.find((d) => d.id === personId)
}

/** Stable key so resolved spots never come back after a fix. */
export function checkIssueKey(issue: Pick<CheckIssue, 'personId' | 'kind' | 'time'>): string {
  return `${issue.personId}|${issue.kind}|${(Math.round(issue.time * 2) / 2).toFixed(1)}`
}

/**
 * Find abnormal jumps and long gaps for one person.
 * Tuned to only surface hard failures — short gaps interpolate automatically.
 */
export function findPersonIssues(
  frames: FrameResult[],
  personId: string,
  videoW: number,
  videoH: number,
  opts?: { longGapSec?: number; shortGapSec?: number },
): CheckIssue[] {
  if (!frames.length) return []
  // Long gaps only — short/medium misses are interpolated automatically.
  const longGap = opts?.longGapSec ?? 4
  const shortGap = opts?.shortGapSec ?? 1.1
  const diag = Math.hypot(videoW, videoH)
  const out: CheckIssue[] = []

  type Hit = { i: number; time: number; box: BBox }
  const hits: Hit[] = []
  for (let i = 0; i < frames.length; i++) {
    const d = detFor(frames[i], personId)
    if (d) hits.push({ i, time: frames[i].time, box: d.box })
  }

  for (let h = 1; h < hits.length; h++) {
    const a = hits[h - 1]
    const b = hits[h]
    const dt = b.time - a.time
    if (dt <= 1e-3) continue

    if (dt >= longGap) {
      const midT = (a.time + b.time) / 2
      let midI = a.i
      let best = Infinity
      for (let i = a.i; i <= b.i; i++) {
        const d = Math.abs(frames[i].time - midT)
        if (d < best) {
          best = d
          midI = i
        }
      }
      out.push({
        id: `gap-${personId}-${a.i}-${b.i}`,
        kind: 'gap',
        personId,
        time: frames[midI].time,
        guess: null,
        frameIndex: midI,
        message: `Lost for ${dt.toFixed(1)}s — pick or draw where they are`,
        severity: Math.min(1, dt / 5),
      })
      continue
    }

    if (dt >= shortGap && dt < longGap) continue

    const dist = centerDist(a.box, b.box) / Math.max(diag, 1)
    const speed = dist / Math.max(dt, 1e-3)
    // Only extreme teleports — stage choreography should not trigger review
    const jumpHard = dist > 0.48 && dt <= 0.4
    const jumpFast = speed > 2.2 && dist > 0.35
    if (!jumpHard && !jumpFast) continue

    let spike = false
    if (h + 1 < hits.length) {
      const c = hits[h + 1]
      if (c.time - b.time <= 0.55) {
        const back = centerDist(c.box, a.box) / Math.max(diag, 1)
        const away = centerDist(b.box, a.box) / Math.max(diag, 1)
        if (away > 0.35 && back < away * 0.35) spike = true
      }
    }

    // Prefer spike mixups; ignore one-off motion without snap-back
    if (!spike && dist < 0.52) continue

    out.push({
      id: `jump-${personId}-${a.i}-${b.i}`,
      kind: 'jump',
      personId,
      time: b.time,
      guess: { ...a.box },
      frameIndex: b.i,
      message: spike
        ? 'Box jumped away then snapped back — confirm or pick the right person'
        : 'Sudden jump detected — confirm our guess or pick/draw the correct box',
      severity: Math.min(1, dist + (spike ? 0.25 : 0)),
    })
  }

  out.sort((x, y) => y.severity - x.severity)
  return out.slice(0, 2)
}

export function buildCheckQueue(
  frames: FrameResult[],
  personIds: string[],
  videoW: number,
  videoH: number,
  dismissed: string[] = [],
): CheckIssue[] {
  const dismissedSet = new Set(dismissed)
  const all: CheckIssue[] = []
  for (const id of personIds) {
    all.push(...findPersonIssues(frames, id, videoW, videoH))
  }
  all.sort((a, b) => b.severity - a.severity || a.time - b.time)
  const kept: CheckIssue[] = []
  for (const issue of all) {
    if (dismissedSet.has(checkIssueKey(issue))) continue
    const clash = kept.find(
      (k) => k.personId === issue.personId && Math.abs(k.time - issue.time) < 0.6,
    )
    if (clash) continue
    kept.push(issue)
  }
  return kept.slice(0, 8)
}

/** Drop the resolved issue and nearby same-person items covered by a correction. */
export function pruneResolvedIssues(
  issues: CheckIssue[],
  resolved: CheckIssue,
  radiusSec = 4,
): { remaining: CheckIssue[]; dismissedKeys: string[] } {
  const dismissedKeys: string[] = [checkIssueKey(resolved)]
  const remaining: CheckIssue[] = []
  for (const issue of issues) {
    if (issue.id === resolved.id) {
      dismissedKeys.push(checkIssueKey(issue))
      continue
    }
    if (
      issue.personId === resolved.personId &&
      Math.abs(issue.time - resolved.time) <= radiusSec
    ) {
      dismissedKeys.push(checkIssueKey(issue))
      continue
    }
    remaining.push(issue)
  }
  return { remaining, dismissedKeys }
}
