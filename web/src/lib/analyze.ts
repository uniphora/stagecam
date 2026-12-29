import {
  associateFrame,
  avgCloth,
  avgVec,
  enrollTrack,
  type IdentitySeed,
  type LiveTrack,
  type Observation,
  type TrackedDet,
} from './identity'
import { cosine, iou, type BBox } from './math'
import { observeCanvas } from './observe'
import { drawVideoFrame, loadVideo, seekVideo } from './video'
import { AdaptiveEta } from './eta'
import { detectPersons } from './yolo'

export type Progress = {
  phase: string
  current: number
  total: number
  message: string
  eta?: string | null
}

export type TrackStepEvent = {
  step: 'enroll' | 'forward' | 'backward' | 'refine' | 'smooth'
  current: number
  total: number
  message: string
  eta?: string | null
}

export class TrackPausedError extends Error {
  partial: {
    phase: 'forward' | 'backward'
    phaseIndex: number
    forward: RawFrame[]
    backward: RawFrame[]
  }

  constructor(partial: TrackPausedError['partial']) {
    super('Tracking paused')
    this.name = 'TrackPausedError'
    this.partial = partial
  }
}

export type FrameResult = {
  time: number
  detections: TrackedDet[]
}

export type RawFrame = {
  time: number
  observations: Observation[]
  detections: TrackedDet[]
}

/** Detect + embed people at a single timestamp (for labeling). Boxes in video pixels. */
export async function snapshotPeople(
  videoUrl: string,
  time: number,
  _videoW: number,
  _videoH: number,
): Promise<{ boxes: BBox[]; observations: Observation[] }> {
  const video = await loadVideo(videoUrl)
  await seekVideo(video, time)
  const { canvas, sx, sy } = drawVideoFrame(video, 960)
  const raw = await detectPersons(canvas, { conf: 0.22, maxDet: 12 })
  const observations = await observeCanvas(canvas, raw, { light: false })
  const boxes = raw.map((b) => ({
    x: b.x * sx,
    y: b.y * sy,
    w: b.w * sx,
    h: b.h * sy,
    score: b.score,
  }))
  return {
    boxes,
    observations: observations.map((o, i) => ({ ...o, box: boxes[i] })),
  }
}

function sampleTimes(duration: number, count: number): number[] {
  if (!(duration > 0)) return [0]
  const n = Math.max(3, Math.min(12, count))
  const lo = Math.min(0.5, duration * 0.02)
  const hi = Math.max(lo, duration - Math.min(0.5, duration * 0.02))
  const times = new Set<number>()
  let guard = 0
  while (times.size < n && guard++ < n * 20) {
    const t = lo + Math.random() * Math.max(0.01, hi - lo)
    times.add(Math.round(t * 100) / 100)
  }
  return [...times].sort((a, b) => a - b)
}

function scoreLabelCandidate(
  boxes: BBox[],
  canvasW: number,
  canvasH: number,
  faceCount: number,
): number {
  if (!boxes.length) return 0
  const area = Math.max(1, canvasW * canvasH)
  let score = 0
  for (const b of boxes) {
    const frac = (b.w * b.h) / area
    // Prefer readable mid-size people; tiny/huge boxes score lower
    const sizeFit = frac > 0.012 && frac < 0.45 ? 1 : frac > 0.004 ? 0.45 : 0.15
    score += (0.55 + b.score) * sizeFit
  }
  score += Math.min(boxes.length, 8) * 0.85
  score += Math.min(faceCount, boxes.length) * 1.15
  return score
}

/**
 * Probe random frames across the whole clip and return the best timestamp
 * for labeling: most people with readable, clear faces wins.
 * Falls back to 0 when nothing looks usable.
 */
export async function pickBestLabelTime(
  videoUrl: string,
  duration: number,
  opts?: {
    samples?: number
    onProgress?: (current: number, total: number, message: string) => void
  },
): Promise<number> {
  const samples = opts?.samples ?? 10
  const times = sampleTimes(duration, samples)
  if (!times.length) return 0

  const video = await loadVideo(videoUrl)
  let reuse: HTMLCanvasElement | null = null
  let bestTime = 0
  let bestScore = 0
  /** Need at least one solid person (+ preferably a face) to beat t=0. */
  const MIN_GOOD = 2.2

  for (let i = 0; i < times.length; i++) {
    const t = times[i]
    opts?.onProgress?.(i + 1, times.length, `Scanning the clip… (${i + 1}/${times.length})`)
    try {
      await seekVideo(video, t)
      const { canvas } = drawVideoFrame(video, 720, reuse)
      reuse = canvas
      const raw = await detectPersons(canvas, { conf: 0.24, maxDet: 12 })
      if (!raw.length) continue
      let faceCount = 0
      try {
        const { detectFaces } = await import('./faceEmbed')
        const faces = await detectFaces(canvas)
        faceCount = faces.length
      } catch {
        faceCount = 0
      }
      const score = scoreLabelCandidate(raw, canvas.width, canvas.height, faceCount)
      if (score > bestScore) {
        bestScore = score
        bestTime = t
      }
    } catch {
      // skip failed seeks / detects
    }
  }

  if (bestScore < MIN_GOOD) return 0
  return bestTime
}

async function passTrack(
  video: HTMLVideoElement,
  times: number[],
  seeds: IdentitySeed[],
  opts: {
    phase: 'forward' | 'backward'
    startIndex?: number
    priorFrames?: RawFrame[]
    signal?: AbortSignal
    pauseBag?: { forward: RawFrame[]; backward: RawFrame[] }
    onProgress?: (current: number, total: number, time: number) => void
    /** Analysis canvas long-edge (tier-tuned). */
    maxEdge?: number
  },
): Promise<RawFrame[]> {
  const startIndex = opts.startIndex ?? 0
  const maxEdge = opts.maxEdge ?? 960
  const frames: RawFrame[] = opts.priorFrames ? [...opts.priorFrames] : []
  let tracks = seeds.map((s) =>
    enrollTrack(s, times[Math.max(0, startIndex - 1)] ?? times[0] ?? 0),
  )
  if (frames.length) {
    const last = frames[frames.length - 1]
    tracks = seeds.map((s) => {
      const d = last.detections.find((x) => x.id === s.id)
      const t = enrollTrack(s, last.time)
      if (d) {
        t.lastBox = { ...d.box }
        t.lastTime = last.time
      }
      return t
    })
  }

  let reuseCanvas: HTMLCanvasElement | null = null
  let stableStreak = 0

  for (let i = startIndex; i < times.length; i++) {
    if (opts.signal?.aborted) {
      const bag = opts.pauseBag ?? { forward: [], backward: [] }
      throw new TrackPausedError({
        phase: opts.phase,
        phaseIndex: i,
        forward: opts.phase === 'forward' ? frames : bag.forward,
        backward: opts.phase === 'backward' ? frames : bag.backward,
      })
    }
    const time = times[i]
    await seekVideo(video, time)
    const { canvas, sx, sy } = drawVideoFrame(video, maxEdge, reuseCanvas)
    reuseCanvas = canvas
    const raw = await detectPersons(canvas, {
      conf: 0.16,
      maxDet: Math.max(10, seeds.length + 4),
    })
    // Speed: when stable, skip face most frames; light face every few; full when shaky
    const skipFace = stableStreak >= 3 && i % 4 !== 0
    const light = !skipFace && stableStreak >= 2 && i % 3 !== 0
    const obsCanvas = await observeCanvas(canvas, raw, {
      light,
      skipFace,
      skipThumbs: true,
    })
    const assoc = associateFrame(tracks, obsCanvas, time, canvas.width, canvas.height)
    tracks = assoc.tracks

    const matched = assoc.detections.filter((d) => d.score >= 0.45).length
    stableStreak = matched >= Math.max(1, Math.ceil(seeds.length * 0.7)) ? stableStreak + 1 : 0

    const toVideo = (b: BBox): BBox => ({
      x: b.x * sx,
      y: b.y * sy,
      w: b.w * sx,
      h: b.h * sy,
      score: b.score,
    })

    frames.push({
      time,
      observations: obsCanvas.map((o) => ({ ...o, box: toVideo(o.box) })),
      detections: assoc.detections.map((d) => ({ ...d, box: toVideo(d.box) })),
    })

    opts.onProgress?.(i + 1, times.length, time)
    // Yield rarely so WebGPU/ORT stay warm
    if ((i - startIndex) % 8 === 7) await new Promise((r) => setTimeout(r, 0))
  }
  return frames
}

function seedScore(o: Observation, seed: IdentitySeed): { face: number; body: number; score: number } {
  const face =
    o.face && seed.face && o.faceQuality >= 0.32 ? cosine(o.face, seed.face) : 0
  const body = cosine(o.body, seed.body)
  const score = face >= 0.58 ? face * 0.88 + body * 0.12 : face >= 0.48 ? face * 0.55 + body * 0.45 : body
  return { face, body, score }
}

/**
 * Global temporal assignment: face anchors are fixed, then fill gaps with
 * continuity-aware greedy (video-level, not isolated frames).
 */
function refineOffline(
  frames: RawFrame[],
  seeds: IdentitySeed[],
): FrameResult[] {
  const n = frames.length
  const out: FrameResult[] = frames.map((f) => ({ time: f.time, detections: [] }))
  // Last committed box per seed for continuity
  const lastBox = new Map<string, BBox>()
  const lastFi = new Map<string, number>()

  // Anchor the search at the reference frames: walk outward from each seed's
  // own reference time so continuity is trusted where the seed is valid.
  const refTimes = seeds.flatMap((s) => s.times ?? (s.time != null ? [s.time] : []))
  const refTimeOf = (fi: number) => {
    if (!refTimes.length) return frames[0]?.time ?? 0
    const t = frames[fi].time
    return refTimes.reduce((best, r) => (Math.abs(r - t) < Math.abs(best - t) ? r : best), refTimes[0])
  }
  const order = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) =>
      Math.abs(frames[a].time - refTimeOf(a)) - Math.abs(frames[b].time - refTimeOf(b)),
  )
  // Seed continuity from each reference frame's enrollment box.
  seeds.forEach((s) => {
    const firstTime = s.times?.[0] ?? s.time
    if (firstTime == null) return
    let bestI = 0
    let bestD = Infinity
    frames.forEach((f, i) => {
      const d = Math.abs(f.time - firstTime)
      if (d < bestD) {
        bestD = d
        bestI = i
      }
    })
    lastBox.set(s.id, { ...s.enrollBox })
    lastFi.set(s.id, bestI)
  })

  for (const fi of order) {
    const f = frames[fi]
    const usedObs = new Set<number>()
    const taken = new Set<string>()
    type Cand = { oi: number; seed: IdentitySeed; score: number; face: number; cont: number }
    const cands: Cand[] = []

    f.observations.forEach((o, oi) => {
      for (const seed of seeds) {
        const { face, score } = seedScore(o, seed)
        let rival = -Infinity
        for (const other of seeds) {
          if (other.id === seed.id) continue
          rival = Math.max(rival, seedScore(o, other).score)
        }
        const margin = score - rival
        // Continuity bonus from previous assignment
        let cont = 0
        const prev = lastBox.get(seed.id)
        const prevFi = lastFi.get(seed.id)
        if (prev && prevFi != null && Math.abs(fi - prevFi) <= 14) {
          const ov = iou(o.box, prev)
          const dist =
            Math.hypot(
              o.box.x + o.box.w / 2 - (prev.x + prev.w / 2),
              o.box.y + o.box.h / 2 - (prev.y + prev.h / 2),
            ) / Math.max(o.box.w + prev.w, 1)
          // Center continuity matters more than IoU (squats shrink the box)
          cont = ov * 0.25 + Math.max(0, 0.35 - dist * 0.55)
        }
        const hardFace = face >= 0.66 && margin >= 0.1
        const okBody = score >= 0.52 && margin >= 0.08
        // Face missing but still near last box — keep the lock
        const okCont = cont >= 0.14 && score >= 0.42 && margin >= 0.02
        if (!hardFace && !okBody && !okCont) continue
        cands.push({
          oi,
          seed,
          score: score + cont + (hardFace ? 0.25 : 0),
          face,
          cont,
        })
      }
    })

    cands.sort((a, b) => b.score - a.score)
    for (const c of cands) {
      if (usedObs.has(c.oi) || taken.has(c.seed.id)) continue
      // Require unique best for this obs among remaining seeds
      const rivals = cands.filter(
        (x) => x.oi === c.oi && x.seed.id !== c.seed.id && !taken.has(x.seed.id),
      )
      if (rivals.some((r) => r.score > c.score - 0.06)) continue
      usedObs.add(c.oi)
      taken.add(c.seed.id)
      const o = f.observations[c.oi]
      out[fi].detections.push({
        id: c.seed.id,
        name: c.seed.name,
        color: c.seed.color,
        box: o.box,
        score: c.score,
        usedFace: c.face >= 0.55,
      })
      lastBox.set(c.seed.id, o.box)
      lastFi.set(c.seed.id, fi)
    }
  }

  // Second pass backward continuity — fill leftover gaps with strong face/body
  for (let fi = n - 1; fi >= 0; fi--) {
    const f = frames[fi]
    const taken = new Set(out[fi].detections.map((d) => d.id))
    const usedObs = new Set<number>()
    f.observations.forEach((o, oi) => {
      if (out[fi].detections.some((d) => iou(d.box, o.box) > 0.4)) usedObs.add(oi)
    })
    for (const seed of seeds) {
      if (taken.has(seed.id)) continue
      let bestOi = -1
      let best = -1
      f.observations.forEach((o, oi) => {
        if (usedObs.has(oi)) return
        const { face, score } = seedScore(o, seed)
        let rival = -Infinity
        for (const other of seeds) {
          if (other.id === seed.id) continue
          rival = Math.max(rival, seedScore(o, other).score)
        }
        if (face < 0.62 && score < 0.58) return
        if (score - rival < 0.1) return
        if (score > best) {
          best = score
          bestOi = oi
        }
      })
      if (bestOi < 0) continue
      const o = f.observations[bestOi]
      usedObs.add(bestOi)
      taken.add(seed.id)
      out[fi].detections.push({
        id: seed.id,
        name: seed.name,
        color: seed.color,
        box: o.box,
        score: best,
        usedFace: seedScore(o, seed).face >= 0.55,
      })
    }
  }

  // Kill 1-frame identity blinks (A elsewhere then back) using neighbor consensus
  for (let fi = 1; fi < n - 1; fi++) {
    for (const seed of seeds) {
      const prev = out[fi - 1].detections.find((d) => d.id === seed.id)
      const cur = out[fi].detections.find((d) => d.id === seed.id)
      const next = out[fi + 1].detections.find((d) => d.id === seed.id)
      if (!prev || !next || !cur) continue
      if (iou(prev.box, next.box) < 0.15) continue
      if (iou(cur.box, prev.box) >= 0.2 || iou(cur.box, next.box) >= 0.2) continue
      // Blink: snap to lerp of neighbors
      const t = 0.5
      cur.box = {
        x: prev.box.x * (1 - t) + next.box.x * t,
        y: prev.box.y * (1 - t) + next.box.y * t,
        w: prev.box.w * (1 - t) + next.box.w * t,
        h: prev.box.h * (1 - t) + next.box.h * t,
        score: Math.min(prev.box.score, next.box.score),
      }
      cur.usedFace = false
      cur.score = Math.min(prev.score, next.score) * 0.8
    }
  }

  return out
}

/** Merge forward + backward: prefer face hits, else nearer in time. */
function mergeBidirectional(fwd: FrameResult[], bak: FrameResult[]): FrameResult[] {
  const byTime = new Map<number, FrameResult>()
  for (const f of fwd) byTime.set(f.time, { time: f.time, detections: [...f.detections] })
  for (const b of bak) {
    const cur = byTime.get(b.time) ?? { time: b.time, detections: [] }
    for (const d of b.detections) {
      const existing = cur.detections.find((x) => x.id === d.id)
      if (!existing) {
        cur.detections.push(d)
        continue
      }
      // Prefer face-confirmed or higher score
      if ((d.usedFace && !existing.usedFace) || d.score > existing.score + 0.05) {
        Object.assign(existing, d)
      }
    }
    byTime.set(b.time, cur)
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time)
}

function buildTimes(from: number, to: number, step: number): number[] {
  if (to < from - 1e-9) return []
  const out: number[] = []
  for (let t = from; t <= to + 1e-6; t += step) out.push(Math.min(to, t))
  if (!out.length || out[out.length - 1] < to - 1e-6) out.push(to)
  return out
}

/**
 * Full-video identity track from a mid-clip reference.
 * Forward (ref→end) + backward (ref→start) + offline temporal refine.
 * Supports pause (AbortSignal → TrackPausedError) and resume.
 */
export async function trackIdentities(opts: {
  videoUrl: string
  duration: number
  videoW: number
  videoH: number
  startTime: number
  seeds: IdentitySeed[]
  fps?: number
  maxEdge?: number
  signal?: AbortSignal
  onProgress?: (p: Progress) => void
  onStep?: (e: TrackStepEvent) => void
  resume?: {
    phase: 'forward' | 'backward'
    phaseIndex: number
    forward: RawFrame[]
    backward: RawFrame[]
  }
}): Promise<{ frames: FrameResult[]; tracks: LiveTrack[]; forward: RawFrame[]; backward: RawFrame[] }> {
  const fps = opts.fps ?? 6
  const maxEdge = opts.maxEdge ?? 960
  const video = await loadVideo(opts.videoUrl)
  const step = 1 / fps
  const ref = Math.max(0, Math.min(opts.duration, opts.startTime))
  const timesFwd = buildTimes(ref, opts.duration, step)
  const timesBak = buildTimes(0, ref, step).reverse()
  // One ETA across both passes so remaining work (fwd+bak) stays coherent
  const totalUnits = Math.max(1, timesFwd.length + timesBak.length)
  const sessionEta = new AdaptiveEta()
  let unitsDone = 0
  const stepEvt = (e: TrackStepEvent) => {
    opts.onStep?.(e)
    opts.onProgress?.({
      phase: e.step,
      current: e.current,
      total: e.total,
      message: e.message,
      eta: e.eta,
    })
  }

  {
    const warm = document.createElement('canvas')
    warm.width = 64
    warm.height = 64
    await detectPersons(warm, { conf: 0.99, maxDet: 1 }).catch(() => undefined)
  }

  let forward: RawFrame[] = opts.resume?.forward ?? []
  let backwardRaw: RawFrame[] = opts.resume?.backward ?? []
  const resumePhase = opts.resume?.phase
  const resumeIndex = opts.resume?.phaseIndex ?? 0

  if (!resumePhase || resumePhase === 'forward') {
    const fwdBase = resumePhase === 'forward' ? resumeIndex : 0
    unitsDone = fwdBase
    stepEvt({
      step: 'forward',
      current: forward.length,
      total: timesFwd.length,
      message: 'Following after your marker…',
      eta: sessionEta.update(unitsDone, totalUnits),
    })
    try {
      forward = await passTrack(video, timesFwd, opts.seeds, {
        phase: 'forward',
        startIndex: fwdBase,
        priorFrames: resumePhase === 'forward' ? forward : [],
        signal: opts.signal,
        pauseBag: { forward, backward: backwardRaw },
        maxEdge,
        onProgress: (c, t) => {
          unitsDone = c
          const eta = sessionEta.update(unitsDone, totalUnits)
          stepEvt({
            step: 'forward',
            current: c,
            total: t,
            message: 'Following after your marker…',
            eta,
          })
        },
      })
      unitsDone = timesFwd.length
    } catch (e) {
      if (e instanceof TrackPausedError) {
        e.partial.backward = backwardRaw
        throw e
      }
      throw e
    }
  } else {
    unitsDone = timesFwd.length
  }

  if (opts.signal?.aborted) {
    throw new TrackPausedError({
      phase: 'backward',
      phaseIndex: 0,
      forward,
      backward: backwardRaw,
    })
  }

  if (timesBak.length && (!resumePhase || resumePhase === 'forward' || resumePhase === 'backward')) {
    const bakStart = resumePhase === 'backward' ? resumeIndex : 0
    const bakPrior = resumePhase === 'backward' ? backwardRaw : []
    unitsDone = timesFwd.length + bakStart
    stepEvt({
      step: 'backward',
      current: bakPrior.length,
      total: timesBak.length,
      message: 'Following before your marker…',
      eta: sessionEta.update(unitsDone, totalUnits),
    })
    try {
      backwardRaw = await passTrack(video, timesBak, opts.seeds, {
        phase: 'backward',
        startIndex: bakStart,
        priorFrames: bakPrior,
        signal: opts.signal,
        pauseBag: { forward, backward: bakPrior },
        maxEdge,
        onProgress: (c, t) => {
          unitsDone = timesFwd.length + c
          const eta = sessionEta.update(unitsDone, totalUnits)
          stepEvt({
            step: 'backward',
            current: c,
            total: t,
            message: 'Following before your marker…',
            eta,
          })
        },
      })
    } catch (e) {
      if (e instanceof TrackPausedError) {
        e.partial.forward = forward
        throw e
      }
      throw e
    }
  }

  stepEvt({
    step: 'refine',
    current: 0,
    total: 1,
    message: 'Offline identity refine…',
  })

  const beforeRef: FrameResult[] = [...backwardRaw]
    .reverse()
    .map((f) => ({ time: f.time, detections: f.detections }))
  const afterRef: FrameResult[] = forward.map((f) => ({
    time: f.time,
    detections: f.detections,
  }))
  const merged = mergeBidirectional(beforeRef, afterRef)
  const withObs: RawFrame[] = merged.map((m) => {
    const fwd = forward.find((f) => Math.abs(f.time - m.time) < 1e-6)
    const bak = backwardRaw.find((f) => Math.abs(f.time - m.time) < 1e-6)
    const obs = [...(fwd?.observations ?? [])]
    for (const o of bak?.observations ?? []) {
      if (!obs.some((x) => iou(x.box, o.box) > 0.55)) obs.push(o)
    }
    return {
      time: m.time,
      detections: m.detections,
      observations: obs.length ? obs : (fwd?.observations ?? bak?.observations ?? []),
    }
  })
  const refined = refineOffline(withObs, opts.seeds)
  stepEvt({ step: 'refine', current: 1, total: 1, message: 'Refine complete' })

  return {
    frames: refined,
    tracks: opts.seeds.map((s) => enrollTrack(s, ref)),
    forward,
    backward: backwardRaw,
  }
}

/**
 * Accuracy probe — defaults to almost the full remaining clip after start.
 */
export async function probeIdentityAccuracy(opts: {
  videoUrl: string
  duration: number
  videoW: number
  videoH: number
  startTime: number
  endTime?: number
  castSize: number
  fps?: number
  onProgress?: (p: Progress) => void
}): Promise<{
  people: number
  framesChecked: number
  correct: number
  ambiguous: number
  missing: number
  swapSuspects: number
  detail: string
}> {
  const video = await loadVideo(opts.videoUrl)
  const enrollTimes = [
    opts.startTime,
    Math.max(0, opts.startTime - 0.35),
    Math.min(opts.duration, opts.startTime + 0.35),
  ]
  await seekVideo(video, enrollTimes[0])
  let { canvas, sx, sy } = drawVideoFrame(video, 960)
  let raw = await detectPersons(canvas, { conf: 0.25, maxDet: opts.castSize + 2 })
  raw = [...raw].sort((a, b) => a.x - b.x).slice(0, opts.castSize)
  const baseObs = await observeCanvas(canvas, raw)

  const bodies: number[][][] = baseObs.map(() => [])
  const faces: number[][][] = baseObs.map(() => [])
  const cloths: number[][][] = baseObs.map(() => [])
  const boxes = raw.map((b) => ({ ...b }))

  for (const t of enrollTimes) {
    await seekVideo(video, t)
    ;({ canvas, sx, sy } = drawVideoFrame(video, 960))
    const dets = await detectPersons(canvas, { conf: 0.22, maxDet: opts.castSize + 3 })
    const obs = await observeCanvas(canvas, dets)
    for (let i = 0; i < boxes.length; i++) {
      let best = -1
      let bestScore = -1
      dets.forEach((d, di) => {
        const cx = Math.abs(d.x + d.w / 2 - (boxes[i].x + boxes[i].w / 2))
        const score = 1 / (1 + cx / 40)
        if (score > bestScore) {
          bestScore = score
          best = di
        }
      })
      if (best < 0) continue
      bodies[i].push(obs[best].body)
      cloths[i].push(obs[best].clothing)
      if (obs[best].face && obs[best].faceQuality >= 0.3) faces[i].push(obs[best].face!)
    }
  }

  const seedCanvas: IdentitySeed[] = boxes.map((box, i) => ({
    id: `auto-${i + 1}`,
    name: `P${i + 1}`,
    color: ['#e11d48', '#2563eb', '#059669', '#d97706', '#7c3aed'][i % 5],
    face: faces[i].length ? avgVec(faces[i]) : baseObs[i].face,
    body: bodies[i].length ? avgVec(bodies[i]) : baseObs[i].body,
    clothing: cloths[i].length ? avgCloth(cloths[i]) : baseObs[i].clothing,
    enrollBox: { ...box },
    refCx: (box.x + box.w / 2) / Math.max(canvas.width, 1),
  }))

  const end = opts.endTime ?? opts.duration
  const { frames } = await trackIdentities({
    videoUrl: opts.videoUrl,
    duration: end,
    videoW: opts.videoW,
    videoH: opts.videoH,
    startTime: opts.startTime,
    seeds: seedCanvas,
    fps: opts.fps ?? 6,
    onProgress: opts.onProgress,
  })

  let correct = 0
  let ambiguous = 0
  let missing = 0
  let swapSuspects = 0
  let faceVerified = 0
  let faceCorrect = 0
  let framesChecked = 0
  const stride = Math.max(1, Math.round((opts.fps ?? 6) * 0.75))

  for (let i = 0; i < frames.length; i += stride) {
    const fr = frames[i]
    if (!fr.detections.length) {
      missing += seedCanvas.length
      framesChecked++
      continue
    }
    await seekVideo(video, fr.time)
    ;({ canvas, sx, sy } = drawVideoFrame(video, 960))
    const canvasBoxes = fr.detections.map((d) => ({
      x: d.box.x / sx,
      y: d.box.y / sy,
      w: d.box.w / sx,
      h: d.box.h / sy,
      score: d.box.score,
    }))
    const obs = await observeCanvas(canvas, canvasBoxes)
    framesChecked++
    for (let di = 0; di < fr.detections.length; di++) {
      const det = fr.detections[di]
      const o = obs[di]
      const faceScores = seedCanvas.map((s) =>
        o.face && s.face && o.faceQuality >= 0.35
          ? o.face.reduce((a, v, idx) => a + v * s.face![idx], 0)
          : 0,
      )
      const bodyScores = seedCanvas.map((s) =>
        o.body.reduce((a, v, idx) => a + v * s.body[idx], 0),
      )
      const assignedIdx = seedCanvas.findIndex((s) => s.id === det.id)

      const bestFace = Math.max(...faceScores)
      if (bestFace >= 0.55) {
        faceVerified++
        const faceIdx = faceScores.indexOf(bestFace)
        if (faceIdx === assignedIdx) faceCorrect++
        else swapSuspects++
        continue
      }

      const scores = seedCanvas.map((_, i) =>
        faceScores[i] >= 0.45 ? faceScores[i] * 0.75 + bodyScores[i] * 0.25 : bodyScores[i],
      )
      const best = scores.indexOf(Math.max(...scores))
      const second = [...scores].sort((a, b) => b - a)[1] ?? -1
      const bestScore = scores[best]
      if (bestScore < 0.48 || bestScore - second < 0.1) {
        ambiguous++
        continue
      }
      if (best !== assignedIdx) swapSuspects++
      else correct++
    }
    missing += Math.max(0, seedCanvas.length - fr.detections.length)
  }

  const decided = faceCorrect + correct + swapSuspects
  const facePct = faceVerified ? ((faceCorrect / faceVerified) * 100).toFixed(1) : 'n/a'
  const lockedPct = decided ? ((faceCorrect + correct) / decided) * 100 : 0
  const detail = `cast=${seedCanvas.length} full=${opts.startTime.toFixed(0)}s→${end.toFixed(0)}s frames=${framesChecked} faceOK=${faceCorrect}/${faceVerified} (${facePct}%) bodyOK=${correct} swaps=${swapSuspects} amb=${ambiguous} miss=${missing} · locked=${lockedPct.toFixed(1)}%`
  return {
    people: seedCanvas.length,
    framesChecked,
    correct: faceCorrect + correct,
    ambiguous,
    missing,
    swapSuspects,
    detail,
  }
}
