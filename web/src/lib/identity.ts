import { clothingSim } from './clothing'
import { cosine, hungarian, iou, type BBox } from './math'

export type PersonId = string

export type IdentitySeed = {
  id: PersonId
  name: string
  color: string
  face?: number[]
  body: number[]
  clothing: number[]
  enrollBox: BBox
  refCx: number
  /** Time of the reference frame this seed was captured on. */
  time?: number
  /** All reference times for this person (multiple tagged frames). */
  times?: number[]
}

export type Observation = {
  box: BBox
  body: number[]
  clothing: number[]
  face?: number[]
  faceQuality: number
  /** Small face crop as data URL when a face was found (for avatars). */
  faceThumb?: string
}

export type LiveTrack = {
  id: PersonId
  name: string
  color: string
  seed: IdentitySeed
  lastBox: BBox
  lastTime: number
  vx: number
  vy: number
  liveBody?: number[]
  faceGallery: number[][]
  hits: number
  refCx: number
}

export type TrackedDet = {
  id: PersonId
  name: string
  color: string
  box: BBox
  score: number
  usedFace: boolean
}

const FACE_MIN = 0.54
const FACE_HARD = 0.7
const BODY_MIN = 0.52
const BODY_UNIQUE = 0.14
const CLOTH_MIN = 0.42
/** Softer motion gates so squats / crouches (box shrink + center drop) stay stuck. */
const MOTION_IOU = 0.24
const MOTION_DIST = 0.085
const COAST_DIST = 0.13

const COLORS = ['#e11d48', '#2563eb', '#059669', '#d97706', '#7c3aed', '#0891b2']

export function colorForIndex(i: number): string {
  return COLORS[i % COLORS.length]
}

function predict(t: LiveTrack, time: number): BBox {
  // Signed dt so backward sweeps (time < lastTime) still predict correctly.
  const dt = time - t.lastTime
  return {
    ...t.lastBox,
    x: t.lastBox.x + t.vx * dt,
    y: t.lastBox.y + t.vy * dt,
  }
}

function bestFace(obsFace: number[], gallery: number[][], seedFace?: number[]): number {
  let best = seedFace ? cosine(obsFace, seedFace) : 0
  for (const g of gallery) best = Math.max(best, cosine(obsFace, g))
  return best
}

function faceScore(obs: Observation, track: LiveTrack): number {
  if (!obs.face || obs.faceQuality < 0.32) return 0
  return bestFace(obs.face, track.faceGallery, track.seed.face)
}

function bodyScore(obs: Observation, track: LiveTrack): number {
  const seed = cosine(obs.body, track.seed.body)
  const live = track.liveBody ? cosine(obs.body, track.liveBody) : 0
  return Math.max(seed, live * 0.85)
}

function motionScore(obs: Observation, track: LiveTrack, time: number, diag: number) {
  const pred = predict(track, time)
  const i = iou(obs.box, pred)
  const dist =
    Math.hypot(
      obs.box.x + obs.box.w / 2 - (pred.x + pred.w / 2),
      obs.box.y + obs.box.h / 2 - (pred.y + pred.h / 2),
    ) / Math.max(diag, 1)
  return { iou: i, dist, ok: i >= MOTION_IOU || dist <= MOTION_DIST }
}

function contestedTracks(tracks: LiveTrack[], time: number, diag: number): Set<number> {
  const out = new Set<number>()
  for (let i = 0; i < tracks.length; i++) {
    for (let j = i + 1; j < tracks.length; j++) {
      const a = predict(tracks[i], time)
      const b = predict(tracks[j], time)
      const d =
        Math.hypot(a.x + a.w / 2 - (b.x + b.w / 2), a.y + a.h / 2 - (b.y + b.h / 2)) /
        Math.max(diag, 1)
      if (iou(a, b) >= 0.05 || d < 0.18) {
        out.add(i)
        out.add(j)
      }
    }
  }
  return out
}

function overlappingObs(observations: Observation[]): Set<number> {
  const out = new Set<number>()
  for (let i = 0; i < observations.length; i++) {
    for (let j = i + 1; j < observations.length; j++) {
      if (iou(observations[i].box, observations[j].box) >= 0.06) {
        out.add(i)
        out.add(j)
      }
    }
  }
  return out
}

function commit(
  t: LiveTrack,
  obs: Observation,
  time: number,
  videoW: number,
  updateAppearance: boolean,
): TrackedDet {
  const dt = time - t.lastTime
  const step = Math.abs(dt) < 1 / 30 ? 1 / 30 : dt
  const cx = obs.box.x + obs.box.w / 2
  const cy = obs.box.y + obs.box.h / 2
  const pcx = t.lastBox.x + t.lastBox.w / 2
  const pcy = t.lastBox.y + t.lastBox.h / 2
  t.vx = 0.4 * ((cx - pcx) / step) + 0.6 * t.vx
  t.vy = 0.4 * ((cy - pcy) / step) + 0.6 * t.vy
  t.lastBox = { ...obs.box }
  t.lastTime = time
  t.hits += 1
  t.refCx = t.refCx * 0.9 + (cx / Math.max(videoW, 1)) * 0.1

  const fs = faceScore(obs, t)
  // Only expand face gallery on hard locks vs seed (avoid polluting with swaps)
  const seedFace =
    obs.face && t.seed.face && obs.faceQuality >= 0.35 ? cosine(obs.face, t.seed.face) : 0
  if (updateAppearance && obs.face && seedFace >= FACE_HARD) {
    if (t.faceGallery.length < 6) t.faceGallery.push([...obs.face])
    else t.faceGallery[t.hits % t.faceGallery.length] = [...obs.face]
  }
  if (updateAppearance && (seedFace >= FACE_MIN || bodyScore(obs, t) >= BODY_MIN + 0.08)) {
    t.liveBody = t.liveBody
      ? t.liveBody.map((v, i) => v * 0.96 + obs.body[i] * 0.04)
      : [...obs.body]
  }

  return {
    id: t.id,
    name: t.name,
    color: t.color,
    box: obs.box,
    score: Math.max(fs, bodyScore(obs, t)),
    usedFace: fs >= FACE_MIN,
  }
}

/**
 * Face-hard → motion-stick → unique body. Prefer gaps over swaps when contested.
 */
export function associateFrame(
  tracks: LiveTrack[],
  observations: Observation[],
  time: number,
  videoW: number,
  videoH: number,
): { tracks: LiveTrack[]; detections: TrackedDet[] } {
  const diag = Math.hypot(videoW, videoH)
  const next = tracks.map((t) => ({
    ...t,
    faceGallery: t.faceGallery.map((g) => [...g]),
  }))
  if (!next.length || !observations.length) return { tracks: next, detections: [] }

  const contested = contestedTracks(next, time, diag)
  const overlapO = overlappingObs(observations)
  const usedT = new Set<number>()
  const usedO = new Set<number>()
  const detections: TrackedDet[] = []

  // ---- Pass 1: hard face locks (unique mutual best) ----
  type FaceCand = { ti: number; oi: number; score: number }
  const faceCands: FaceCand[] = []
  for (let ti = 0; ti < next.length; ti++) {
    for (let oi = 0; oi < observations.length; oi++) {
      const s = faceScore(observations[oi], next[ti])
      if (s >= FACE_HARD && observations[oi].faceQuality >= 0.35) {
        faceCands.push({ ti, oi, score: s })
      }
    }
  }
  faceCands.sort((a, b) => b.score - a.score)
  for (const c of faceCands) {
    if (usedT.has(c.ti) || usedO.has(c.oi)) continue
    // Must be uniquely best for this observation among remaining tracks
    let rival = -Infinity
    for (let ti = 0; ti < next.length; ti++) {
      if (ti === c.ti || usedT.has(ti)) continue
      rival = Math.max(rival, faceScore(observations[c.oi], next[ti]))
    }
    if (c.score - rival < 0.08) continue
    usedT.add(c.ti)
    usedO.add(c.oi)
    detections.push(commit(next[c.ti], observations[c.oi], time, videoW, true))
  }

  // ---- Pass 2: motion stick when NOT contested (face optional) ----
  type MotCand = { ti: number; oi: number; iou: number; dist: number }
  const motCands: MotCand[] = []
  for (let ti = 0; ti < next.length; ti++) {
    if (usedT.has(ti) || contested.has(ti)) continue
    for (let oi = 0; oi < observations.length; oi++) {
      if (usedO.has(oi) || overlapO.has(oi)) continue
      const m = motionScore(observations[oi], next[ti], time, diag)
      const coastOk = m.dist <= COAST_DIST
      if (!m.ok && !coastOk) continue
      const fs = faceScore(observations[oi], next[ti])
      const bs = bodyScore(observations[oi], next[ti])
      const cloth = clothingSim(observations[oi].clothing, next[ti].seed.clothing)
      // Face missing / squat: allow stick when motion is close and appearance doesn't fight
      if (fs > 0 && fs < FACE_MIN - 0.12) continue
      if (bs < BODY_MIN - 0.18 && cloth < CLOTH_MIN - 0.12) continue
      motCands.push({ ti, oi, iou: m.iou, dist: m.dist })
    }
  }
  motCands.sort((a, b) => b.iou - a.iou || a.dist - b.dist)
  for (const c of motCands) {
    if (usedT.has(c.ti) || usedO.has(c.oi)) continue
    const rivals = motCands.filter((x) => x.oi === c.oi && x.ti !== c.ti && !usedT.has(x.ti))
    if (rivals.some((r) => r.iou > c.iou * 0.85 && r.dist < c.dist + 0.02)) continue
    usedT.add(c.ti)
    usedO.add(c.oi)
    const fs = faceScore(observations[c.oi], next[c.ti])
    const bs = bodyScore(observations[c.oi], next[c.ti])
    detections.push(
      commit(next[c.ti], observations[c.oi], time, videoW, fs >= FACE_MIN || bs >= BODY_MIN),
    )
  }

  // ---- Pass 3: Hungarian on remaining using face+body, reject ambiguity ----
  const pendingT = next.map((_, i) => i).filter((i) => !usedT.has(i))
  const pendingO = observations.map((_, i) => i).filter((i) => !usedO.has(i))
  if (pendingT.length && pendingO.length) {
    const REJECT = 1e3
    const cost = pendingT.map((ti) => {
      const hard = contested.has(ti)
      return pendingO.map((oi) => {
        const obs = observations[oi]
        const fs = faceScore(obs, next[ti])
        const bs = bodyScore(obs, next[ti])
        const cloth = clothingSim(obs.clothing, next[ti].seed.clothing)
        const m = motionScore(obs, next[ti], time, diag)

        if (hard || overlapO.has(oi)) {
          // Contested: face required (or very strong unique body)
          if (fs >= FACE_MIN) return -(fs * 0.85 + bs * 0.15)
          if (bs >= BODY_MIN + 0.1 && cloth >= CLOTH_MIN && m.dist < 0.12) {
            return -(bs * 0.7 + cloth * 0.3)
          }
          return REJECT
        }

        // Isolated / face-missing: body + cloth + soft motion (squats OK)
        if (fs >= FACE_MIN) return -(fs * 0.7 + bs * 0.3)
        if (bs < BODY_MIN - 0.08 && cloth < CLOTH_MIN - 0.05) return REJECT
        if (!m.ok && m.dist > COAST_DIST && bs < BODY_MIN) return REJECT
        return -(
          bs * 0.5 +
          cloth * 0.25 +
          (m.ok ? 0.15 : m.dist <= COAST_DIST ? 0.08 : 0) +
          Math.max(0, 0.1 - m.dist)
        )
      })
    })

    const assignment = hungarian(cost)
    const scored = assignment
      .map((col, row) => ({
        row,
        col,
        score: col >= 0 && cost[row][col] < REJECT / 2 ? -cost[row][col] : -1,
      }))
      .filter((x) => x.col >= 0 && x.score >= 0)
      .sort((a, b) => b.score - a.score)

    for (const { row, col, score } of scored) {
      const ti = pendingT[row]
      const oi = pendingO[col]
      if (usedT.has(ti) || usedO.has(oi)) continue

      // Unique margin vs other tracks for this obs
      let rival = -Infinity
      for (let r2 = 0; r2 < pendingT.length; r2++) {
        if (r2 === row || usedT.has(pendingT[r2])) continue
        const s = cost[r2][col] < REJECT / 2 ? -cost[r2][col] : -1
        rival = Math.max(rival, s)
      }
      const hard = contested.has(ti) || overlapO.has(oi)
      const need = hard ? BODY_UNIQUE + 0.06 : BODY_UNIQUE
      if (score - rival < need) continue

      usedT.add(ti)
      usedO.add(oi)
      const fs = faceScore(observations[oi], next[ti])
      detections.push(
        commit(next[ti], observations[oi], time, videoW, fs >= FACE_MIN || !hard),
      )
    }
  }

  return { tracks: next, detections }
}

export function enrollTrack(seed: IdentitySeed, time: number): LiveTrack {
  return {
    id: seed.id,
    name: seed.name,
    color: seed.color,
    seed,
    lastBox: { ...seed.enrollBox },
    lastTime: time,
    vx: 0,
    vy: 0,
    liveBody: [...seed.body],
    faceGallery: seed.face ? [[...seed.face]] : [],
    hits: 1,
    refCx: seed.refCx,
  }
}

export function avgVec(vecs: number[][]): number[] {
  if (!vecs.length) return []
  const dim = vecs[0].length
  const out = new Array(dim).fill(0)
  for (const v of vecs) for (let i = 0; i < dim; i++) out[i] += v[i]
  for (let i = 0; i < dim; i++) out[i] /= vecs.length
  let s = 0
  for (const x of out) s += x * x
  const n = Math.sqrt(s) || 1
  return out.map((x) => x / n)
}

export function avgCloth(vecs: number[][]): number[] {
  if (!vecs.length) return []
  const dim = vecs[0].length
  const out = new Array(dim).fill(0)
  for (const v of vecs) for (let i = 0; i < dim; i++) out[i] += v[i]
  for (let i = 0; i < dim; i++) out[i] /= vecs.length
  return out
}
