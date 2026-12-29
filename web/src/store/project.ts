import { create } from 'zustand'
import {
  TrackPausedError,
  pickBestLabelTime,
  probeIdentityAccuracy,
  snapshotPeople,
  trackIdentities,
  type FrameResult,
  type Progress,
  type RawFrame,
} from '../lib/analyze'
import { probeCapability, refineTierWithBenchmark } from '../lib/capability'
import type { Aspect, Framing } from '../lib/camera'
import {
  applyStepEvent,
  downloadCheckpoint,
  emptyChecklist,
  readCheckpointFile,
  type ChecklistStep,
  type ChecklistStepId,
  type StagecamCheckpoint,
  type TrackPhase,
} from '../lib/checkpoint'
import {
  buildCheckQueue,
  pruneResolvedIssues,
  type CheckIssue,
} from '../lib/check'
import { excludeWithPropagate, reassignWithPropagate } from '../lib/correct'
import { AdaptiveEta } from '../lib/eta'
import { exportFancam, exportTrackingDemo, resolveExportSize, DEMO_EXPORT_ID, DEMO_BOX_COLORS, type ExportQuality } from '../lib/exportFancam'
import { avgCloth, avgVec, colorForIndex, type IdentitySeed, type Observation } from '../lib/identity'
import type { BBox } from '../lib/math'
import { observeCanvas } from '../lib/observe'
import {
  hitsFromFrames,
  smoothPersonPath,
  type KeyHit,
} from '../lib/smooth'
import { TIER_LIMITS, type CapabilityReport, type HardwareTier } from '../lib/tiers'
import { validateAgainstTier } from '../lib/validate'
import { ensureModels } from '../lib/models'
import { drawVideoFrame, loadVideo, probeVideoFps, seekVideo } from '../lib/video'
import { detectPersons } from '../lib/yolo'
import { guard } from '../lib/integrity'

export type Step = 'home' | 'label' | 'track' | 'check' | 'review' | 'previews'

type VideoMeta = {
  name: string
  objectUrl: string
  width: number
  height: number
  duration: number
  /** Source frame rate (probed). Used for export + path smoothing. */
  fps: number
}

export type RefSnap = {
  id: string
  time: number
  boxes: BBox[]
  observations: Observation[]
  /** Detection indices ignored (backup dancers / false positives). */
  excluded: number[]
  /** Reserved; auto-match disabled (manual naming only). */
  suggestions: Record<number, string>
}

type LabelDraft = {
  id: string
  name: string
  color: string
  box: BBox
  /** Reference snap this person was named on. */
  refId: string
  /** Time of that reference (kept for enroll / checkpoints). */
  time: number
  obsIndex: number
  faceThumb?: string
  /** Every reference moment for this person, treated equally (no "main"). */
  extraRefs?: { time: number; box: BBox; refId?: string; obsIndex?: number }[]
}

export type ExportJob = {
  personId: string
  name: string
  color: string
  progress: number
  eta?: string | null
  url?: string
  error?: string
}

type ResumePack = {
  phase: 'forward' | 'backward'
  phaseIndex: number
  forward: RawFrame[]
  backward: RawFrame[]
}

type State = {
  step: Step
  video: VideoMeta | null
  currentTime: number
  labelTime: number
  refSnaps: RefSnap[]
  activeRefId: string | null
  labelBoxes: BBox[]
  labelObs: Observation[]
  labels: LabelDraft[]
  frames: FrameResult[]
  paths: Record<string, KeyHit[]>
  analyzing: boolean
  /** True once track/detect/export has begun — arm refresh/close warnings. */
  guardUnload: boolean
  progress: Progress | null
  error: string | null
  probeResult: string | null
  selectedId: string | null
  filterSelected: boolean
  fixMode: boolean
  drawMode: boolean
  reviewBoxes: BBox[]
  reviewObs: Observation[]
  lastCorrectionNote: string | null
  checkIssues: CheckIssue[]
  checkIndex: number
  /** Fingerprints of spots already resolved/skipped — never re-queue. */
  dismissedCheckKeys: string[]
  correctionStack: FrameResult[][]
  /** Manual corrections since the last track run; suggests more references past 10. */
  correctionCount: number
  smoothStrength: number
  framing: Framing
  punchIn: number
  aspect: Aspect
  exportQuality: ExportQuality
  exports: Record<string, ExportJob>
  exportingAll: boolean
  exportPaused: boolean

  checklist: ChecklistStep[]
  trackPaused: boolean
  seeds: IdentitySeed[] | null
  resumePack: ResumePack | null

  capability: CapabilityReport | null
  tierOverride: HardwareTier | null
  validationWarnings: string[]

  initCapability: () => Promise<void>
  setTierOverride: (tier: HardwareTier | null) => void
  effectiveTier: () => HardwareTier
  loadFile: (file: File) => Promise<void>
  loadDemo: (url: string, name: string) => Promise<void>
  setTime: (t: number) => void
  setActiveRef: (id: string) => void
  scanLabelFrame: (time?: number, opts?: { reuseActive?: boolean }) => Promise<void>
  excludeDetection: (obsIndex: number) => void
  includeDetection: (obsIndex: number) => void
  addLabel: (obsIndex: number, name: string) => void
  /** Bind an existing cast member to a detection (override auto-match), or unlink with null. */
  bindDetection: (obsIndex: number, personId: string | null) => void
  /** Add the current reference box as an extra reference for an existing person. */
  addExtraRef: (personId: string, obsIndex: number) => void
  /** Remove one extra reference moment from a person. */
  removeExtraRef: (personId: string, time: number) => void
  renameLabel: (id: string, name: string) => void
  removeLabel: (id: string) => void
  runTrack: () => Promise<void>
  pauseTrack: () => void
  resumeTrack: () => Promise<void>
  cancelTrack: () => void
  saveCheckpoint: () => void
  loadCheckpoint: (file: File) => Promise<void>
  runProbe: () => Promise<void>
  setSelectedId: (id: string | null) => void
  setFilterSelected: (v: boolean) => void
  setFixMode: (v: boolean) => void
  setDrawMode: (v: boolean) => void
  scanReviewFrame: () => Promise<void>
  reassignPersonAtTime: (personId: string, box: BBox) => void
  excludePersonAtTime: (personId: string) => void
  undoCorrection: () => void
  refreshCheckIssues: () => void
  resolveCheckIssue: (choice: 'confirm' | 'skip', box?: BBox) => void
  advanceCheck: () => void
  goToReview: () => void
  setSmoothStrength: (v: number) => void
  setFraming: (v: Framing) => void
  setPunchIn: (v: number) => void
  setExportQuality: (v: ExportQuality) => void
  rebuildPaths: () => void
  generateAllPreviews: () => Promise<void>
  pauseExport: () => void
  downloadPerson: (personId: string) => void
  backToLabel: () => void
  backToCheck: () => void
  backToReview: () => void
  reset: () => void
}

function cloneFrames(frames: FrameResult[]): FrameResult[] {
  return frames.map((f) => ({
    time: f.time,
    detections: f.detections.map((d) => ({ ...d, box: { ...d.box } })),
  }))
}

let trackAbort: AbortController | null = null
let trackCancelRequested = false
let exportAbort: AbortController | null = null
let scanInFlight = false

async function metaFromUrl(url: string, name: string): Promise<VideoMeta> {
  const video = await loadVideo(url)
  const fps = await probeVideoFps(url)
  return {
    name,
    objectUrl: url,
    width: video.videoWidth,
    height: video.videoHeight,
    duration: video.duration,
    fps,
  }
}

function boxIou(a: BBox, b: BBox): number {
  const x1 = Math.max(a.x, b.x)
  const y1 = Math.max(a.y, b.y)
  const x2 = Math.min(a.x + a.w, b.x + b.w)
  const y2 = Math.min(a.y + a.h, b.y + b.h)
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1)
  const union = a.w * a.h + b.w * b.h - inter
  return union <= 0 ? 0 : inter / union
}

function buildPaths(
  frames: FrameResult[],
  labels: LabelDraft[],
  video: VideoMeta,
  strength: number,
): Record<string, KeyHit[]> {
  const out: Record<string, KeyHit[]> = {}
  for (const l of labels) {
    const hits = hitsFromFrames(frames, l.id)
    out[l.id] = smoothPersonPath(hits, 0, video.duration, video.fps || 30, {
      strength,
      maxGapSec: 4,
      videoW: video.width,
      videoH: video.height,
    })
  }
  return out
}

function revokeExports(exports: Record<string, ExportJob>) {
  for (const j of Object.values(exports)) {
    if (j.url) URL.revokeObjectURL(j.url)
  }
}

function stripObservations(frames: RawFrame[] | FrameResult[]): FrameResult[] {
  return frames.map((f) => ({
    time: f.time,
    detections: f.detections,
  }))
}

function stripRaw(frames: RawFrame[]): RawFrame[] {
  return frames.map((f) => ({
    time: f.time,
    detections: f.detections,
    observations: [],
  }))
}

function videoMatchesCheckpoint(video: VideoMeta, cp: StagecamCheckpoint): boolean {
  const nameOk = video.name === cp.video.name
  const durOk = Math.abs(video.duration - cp.video.duration) < 0.35
  const sizeOk =
    video.width === cp.video.width && video.height === cp.video.height
  return nameOk && durOk && sizeOk
}

function markChecklistDone(steps: ChecklistStep[]): ChecklistStep[] {
  return steps.map((s) => ({
    ...s,
    status: 'done' as const,
    current: Math.max(s.total, 1),
    total: Math.max(s.total, 1),
  }))
}

function pauseActiveChecklist(steps: ChecklistStep[]): ChecklistStep[] {
  return steps.map((s) =>
    s.status === 'active' ? { ...s, status: 'paused' as const } : s,
  )
}

async function enrollOneLabel(
  videoEl: HTMLVideoElement,
  label: LabelDraft,
  duration: number,
  signal?: AbortSignal,
): Promise<IdentitySeed> {
  // Each sampled moment pairs with the reference box it belongs to. The anchor
  // and every extra reference are treated the same way.
  type Probe = { time: number; box: BBox }
  const refs: Probe[] = [
    { time: label.time, box: label.box },
    ...(label.extraRefs ?? []).map((r) => ({ time: r.time, box: r.box })),
  ]
  const probes: Probe[] = []
  for (const r of refs) {
    probes.push(r)
    if (r.time - 0.3 >= 0) probes.push({ time: r.time - 0.3, box: r.box })
    if (r.time + 0.3 <= duration) probes.push({ time: r.time + 0.3, box: r.box })
  }
  type Acc = { face: number[][]; body: number[][]; cloth: number[][]; box: BBox }
  let acc: Acc | null = null
  let canvasW = 1280

  for (const probe of probes) {
    const t = probe.time
    if (signal?.aborted) {
      throw new TrackPausedError({ phase: 'forward', phaseIndex: 0, forward: [], backward: [] })
    }
    await seekVideo(videoEl, t)
    const { canvas, sx, sy } = drawVideoFrame(videoEl, 960)
    canvasW = canvas.width
    const raw = await detectPersons(canvas, { conf: 0.2, maxDet: 12 })
    const obs = await observeCanvas(canvas, raw)
    let best = -1
    let bestScore = -1
    raw.forEach((b, i) => {
      const vb: BBox = {
        x: b.x * sx,
        y: b.y * sy,
        w: b.w * sx,
        h: b.h * sy,
        score: b.score,
      }
      const v = boxIou(vb, probe.box)
      if (v > bestScore) {
        bestScore = v
        best = i
      }
    })
    if (best < 0 || bestScore < 0.12) continue
    const o = obs[best]
    if (!acc) {
      acc = {
        face: o.face && o.faceQuality >= 0.3 ? [o.face] : [],
        body: [o.body],
        cloth: [o.clothing],
        box: { ...o.box },
      }
    } else {
      acc.body.push(o.body)
      acc.cloth.push(o.clothing)
      if (o.face && o.faceQuality >= 0.3) acc.face.push(o.face)
    }
  }

  if (!acc) {
    // Fall back to the labeled box itself with a blankish body from that crop seek
    await seekVideo(videoEl, label.time)
    const { canvas } = drawVideoFrame(videoEl, 960)
    canvasW = canvas.width
    const obs = await observeCanvas(canvas, [label.box])
    const o = obs[0]
    if (!o) throw new Error(`Could not lock ${label.name} at ${label.time.toFixed(1)}s`)
    acc = {
      face: o.face && o.faceQuality >= 0.3 ? [o.face] : [],
      body: [o.body],
      cloth: [o.clothing],
      box: { ...o.box },
    }
  }

  const refTimes = [label.time, ...(label.extraRefs ?? []).map((r) => r.time)].sort(
    (a, b) => a - b,
  )
  // All references are equal: anchor the seed on the middle moment.
  const mid = refTimes[Math.floor(refTimes.length / 2)]
  const midBox =
    Math.abs(mid - label.time) < 0.12
      ? label.box
      : (label.extraRefs?.find((r) => Math.abs(r.time - mid) < 0.12)?.box ?? label.box)
  return {
    id: label.id,
    name: label.name,
    color: label.color,
    face: acc.face.length ? avgVec(acc.face) : undefined,
    body: avgVec(acc.body),
    clothing: avgCloth(acc.cloth),
    enrollBox: { ...midBox },
    refCx: (midBox.x + midBox.w / 2) / Math.max(canvasW, 1),
    time: mid,
    times: refTimes,
  }
}

async function enrollSeeds(
  video: VideoMeta,
  labels: LabelDraft[],
  onStep: (id: ChecklistStepId, current: number, total: number, message: string) => void,
  signal?: AbortSignal,
): Promise<IdentitySeed[]> {
  onStep('enroll', 0, labels.length, 'Locking identities…')
  const videoEl = await loadVideo(video.objectUrl)
  const seeds: IdentitySeed[] = []
  for (let i = 0; i < labels.length; i++) {
    if (signal?.aborted) {
      throw new TrackPausedError({ phase: 'forward', phaseIndex: 0, forward: [], backward: [] })
    }
    seeds.push(await enrollOneLabel(videoEl, labels[i], video.duration, signal))
    onStep('enroll', i + 1, labels.length, `Locking ${labels[i].name}…`)
  }
  onStep('enroll', labels.length, labels.length, 'Identities locked')
  return seeds
}

function primaryLabelTime(labels: LabelDraft[], fallback: number): number {
  if (!labels.length) return fallback
  const times = labels
    .flatMap((l) => [l.time, ...(l.extraRefs ?? []).map((r) => r.time)])
    .sort((a, b) => a - b)
  return times[Math.floor(times.length / 2)] ?? fallback
}

function applyActiveRef(
  snaps: RefSnap[],
  activeRefId: string | null,
): Pick<State, 'labelBoxes' | 'labelObs' | 'labelTime' | 'activeRefId'> {
  const snap = snaps.find((s) => s.id === activeRefId) ?? snaps[snaps.length - 1] ?? null
  if (!snap) {
    return { labelBoxes: [], labelObs: [], labelTime: 0, activeRefId: null }
  }
  return {
    activeRefId: snap.id,
    labelTime: snap.time,
    labelBoxes: snap.boxes,
    labelObs: snap.observations,
  }
}

export const useProject = create<State>((set, get) => {
  const syncChecklist = (
    stepId: ChecklistStepId,
    current: number,
    total: number,
    message: string,
    paused = false,
    eta?: string | null,
  ) => {
    set({
      checklist: applyStepEvent(get().checklist, stepId, current, total, paused),
      progress: {
        phase: stepId,
        current,
        total: Math.max(1, total),
        message,
        eta: eta ?? null,
      },
    })
  }

  const enterLabelWithBestFrame = async (video: VideoMeta, warnings: string[]) => {
    set({
      video,
      step: 'label',
      currentTime: 0,
      labelTime: 0,
      refSnaps: [],
      activeRefId: null,
      labelBoxes: [],
      labelObs: [],
      labels: [],
      frames: [],
      paths: {},
      exports: {},
      error: null,
      probeResult: null,
      validationWarnings: warnings,
      checklist: emptyChecklist(),
      trackPaused: false,
      seeds: null,
      resumePack: null,
      exportingAll: false,
      exportPaused: false,
      fixMode: false,
      drawMode: false,
      reviewBoxes: [],
      reviewObs: [],
      lastCorrectionNote: null,
      checkIssues: [],
      checkIndex: 0,
      dismissedCheckKeys: [],
      correctionStack: [],
      correctionCount: 0,
      analyzing: true,
      progress: {
        phase: 'loading',
        current: 0,
        total: 1,
        message: 'Preparing models…',
      },
    })
    try {
      await ensureModels((p) => {
        const pct =
          p.fraction != null ? Math.round(p.fraction * 100) : p.phase === 'done' ? 100 : 0
        set({
          progress: {
            phase: 'loading',
            current: pct,
            total: 100,
            message: p.message,
          },
        })
      })
      set({
        progress: {
          phase: 'detect',
          current: 0,
          total: 10,
          message: 'Picking a clear starting frame…',
        },
      })
      const t = await pickBestLabelTime(video.objectUrl, video.duration, {
        samples: 10,
        onProgress: (current, total, message) => {
          set({
            progress: {
              phase: 'detect',
              current,
              total,
              message,
            },
          })
        },
      })
      set({ currentTime: t })
      // Detect at the chosen frame before revealing the player, so the user
      // starts from ready-to-name boxes instead of dragging the scan away.
      await get().scanLabelFrame(t)
    } catch {
      // Models / scan failed — stay at 00:00 so labeling still works
      set({
        currentTime: 0,
        analyzing: false,
        progress: null,
      })
    }
  }

  const finishTrack = (
    frames: FrameResult[],
    seeds: IdentitySeed[],
    forward: RawFrame[],
    backward: RawFrame[],
  ) => {
    const { labels, video, smoothStrength } = get()
    if (!video) return
    const doneBefore = get().checklist.filter((c) => c.status === 'done').length
    syncChecklist('smooth', 0, 1, 'Smoothing paths…')
    const paths = buildPaths(frames, labels, video, smoothStrength)
    syncChecklist('smooth', 1, 1, 'Smooth complete')
    trackAbort = null
    const issues = buildCheckQueue(
      frames,
      labels.map((l) => l.id),
      video.width,
      video.height,
      [],
    )
    const t0 = issues[0]?.time ?? primaryLabelTime(labels, get().labelTime)
    // Always land on Checking so boxes can be inspected/fixed, even when clean.
    const nextStep = 'check'
    set({
      frames,
      paths,
      seeds,
      resumePack: {
        phase: 'backward',
        phaseIndex: backward.length,
        forward,
        backward,
      },
      checklist: markChecklistDone(get().checklist),
      analyzing: false,
      trackPaused: false,
      progress: null,
      step: 'track',
      checkIssues: issues,
      checkIndex: 0,
      dismissedCheckKeys: [],
      correctionStack: [],
      correctionCount: 0,
      currentTime: t0,
      selectedId: issues[0]?.personId ?? labels[0]?.id ?? null,
      fixMode: false,
      drawMode: false,
      reviewBoxes: [],
      reviewObs: [],
      lastCorrectionNote: issues.length
        ? `${issues.length} soft spot${issues.length === 1 ? '' : 's'} (preview only)`
        : null,
    })
    // Let the final checklist steps play out (min display time) before moving on.
    const remaining = Math.max(1, 5 - doneBefore)
    window.setTimeout(
      () => {
        if (get().step === 'track') set({ step: nextStep })
      },
      remaining * 1450 + 150,
    )
  }

  const runTrackFrom = async (opts: {
    seeds?: IdentitySeed[] | null
    resume?: ResumePack | null
    fresh?: boolean
  }) => {
    if (guard() !== 1) throw new Error('StageCam integrity check failed')
    const { video, labels } = get()
    if (!video || !labels.length) return
    const labelTime = primaryLabelTime(labels, get().labelTime)

    const gate = validateAgainstTier(video, get().effectiveTier())
    if (!gate.ok) {
      set({
        error: gate.errors[0] ?? 'Video not allowed on this tier',
        validationWarnings: gate.warnings,
      })
      return
    }
    set({ validationWarnings: gate.warnings, labelTime })

    const ac = new AbortController()
    trackAbort = ac
    trackCancelRequested = false

    set({
      step: 'track',
      analyzing: true,
      guardUnload: true,
      trackPaused: false,
      error: null,
      progress: { phase: 'loading', current: 0, total: 1, message: 'Preparing models…' },
      ...(opts.fresh
        ? {
            frames: [],
            paths: {},
            exports: (() => {
              revokeExports(get().exports)
              return {}
            })(),
            checklist: emptyChecklist(),
            seeds: null,
            resumePack: null,
          }
        : {}),
    })

    try {
      await ensureModels((p) => {
        const pct =
          p.fraction != null ? Math.round(p.fraction * 100) : p.phase === 'done' ? 100 : 0
        set({
          progress: {
            phase: 'loading',
            current: pct,
            total: 100,
            message: p.message,
          },
        })
      })

      let seeds = opts.seeds ?? get().seeds
      if (!seeds?.length) {
        seeds = await enrollSeeds(
          video,
          labels,
          (id, current, total, message) => syncChecklist(id, current, total, message),
          ac.signal,
        )
        set({ seeds })
      } else {
        // Resume after enroll — mark enroll done
        set({
          checklist: applyStepEvent(get().checklist, 'enroll', 1, 1),
        })
      }

      const tier = get().effectiveTier()
      const limits = TIER_LIMITS[tier]
      const { frames, forward, backward } = await trackIdentities({
        videoUrl: video.objectUrl,
        duration: video.duration,
        videoW: video.width,
        videoH: video.height,
        startTime: labelTime,
        seeds,
        fps: limits.analysisFps,
        maxEdge: limits.maxInputEdge,
        signal: ac.signal,
        resume: opts.resume ?? undefined,
        onStep: (e) => syncChecklist(e.step, e.current, e.total, e.message, false, e.eta),
        onProgress: (progress) => set({ progress }),
      })

      finishTrack(frames, seeds, forward, backward)
    } catch (e) {
      if (e instanceof TrackPausedError) {
        trackAbort = null
        if (trackCancelRequested) {
          trackCancelRequested = false
          const hasFrames = get().frames.length > 0
          set({
            analyzing: false,
            trackPaused: false,
            progress: null,
            step: hasFrames ? 'check' : 'label',
            checklist: emptyChecklist(),
          })
          return
        }
        set({
          analyzing: false,
          trackPaused: true,
          step: 'track',
          seeds: get().seeds,
          resumePack: {
            phase: e.partial.phase,
            phaseIndex: e.partial.phaseIndex,
            forward: e.partial.forward,
            backward: e.partial.backward,
          },
          checklist: pauseActiveChecklist(get().checklist),
          progress: {
            phase: e.partial.phase,
            current: e.partial.phaseIndex,
            total: Math.max(1, e.partial.phaseIndex),
            message: 'Paused — resume or save checkpoint',
          },
        })
        return
      }
      trackAbort = null
      trackCancelRequested = false
      const hasFrames = get().frames.length > 0
      set({
        analyzing: false,
        trackPaused: false,
        progress: null,
        step: hasFrames ? 'check' : 'label',
        error: e instanceof Error ? e.message : 'Tracking failed',
      })
    }
  }

  return {
    step: 'home',
    video: null,
    currentTime: 0,
    labelTime: 0,
    refSnaps: [],
    activeRefId: null,
    labelBoxes: [],
    labelObs: [],
    labels: [],
    frames: [],
    paths: {},
    analyzing: false,
    guardUnload: false,
    progress: null,
    error: null,
    probeResult: null,
    selectedId: null,
    filterSelected: false,
    fixMode: false,
    drawMode: false,
    reviewBoxes: [],
    reviewObs: [],
    lastCorrectionNote: null,
    checkIssues: [],
    checkIndex: 0,
    dismissedCheckKeys: [],
    correctionStack: [],
    correctionCount: 0,
    smoothStrength: 0.75,
    framing: 'full_body',
    punchIn: 1.1,
    aspect: '9:16',
    exportQuality: 'source',
    exports: {},
    exportingAll: false,
    exportPaused: false,
    checklist: emptyChecklist(),
    trackPaused: false,
    seeds: null,
    resumePack: null,
    capability: null,
    tierOverride: null,
    validationWarnings: [],

    initCapability: async () => {
      if (get().capability) return
      const capability = await probeCapability()
      set({ capability })
      // Silent, cached micro-benchmark; updates the recommendation when done.
      const refined = await refineTierWithBenchmark(capability)
      if (refined !== capability) {
        set({ capability: refined })
        const video = get().video
        if (video) {
          const result = validateAgainstTier(video, get().effectiveTier())
          set({
            validationWarnings: result.warnings,
            error: result.ok ? null : result.errors[0] ?? 'Video not allowed on this tier',
          })
        }
      }
    },

    setTierOverride: (tier) => {
      set({ tierOverride: tier })
      const video = get().video
      if (!video) {
        set({ validationWarnings: [], error: null })
        return
      }
      const result = validateAgainstTier(video, get().effectiveTier())
      set({
        validationWarnings: result.warnings,
        error: result.ok ? null : result.errors[0] ?? 'Video not allowed on this tier',
      })
    },

    effectiveTier: () => get().tierOverride ?? get().capability?.tier ?? 'medium',

    loadFile: async (file) => {
      if (!get().capability) await get().initCapability()
      const url = URL.createObjectURL(file)
      const video = await metaFromUrl(url, file.name)
      const result = validateAgainstTier(video, get().effectiveTier())
      if (!result.ok) {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url)
        set({
          error: result.errors[0] ?? 'Video not allowed on this tier',
          validationWarnings: result.warnings,
        })
        return
      }
      revokeExports(get().exports)
      trackAbort?.abort()
      trackAbort = null
      exportAbort?.abort()
      exportAbort = null
      await enterLabelWithBestFrame(video, result.warnings)
    },

    loadDemo: async (url, name) => {
      if (!get().capability) await get().initCapability()
      const video = await metaFromUrl(url, name)
      const result = validateAgainstTier(video, get().effectiveTier())
      if (!result.ok) {
        set({
          error: result.errors[0] ?? 'Demo not allowed on this tier',
          validationWarnings: result.warnings,
        })
        return
      }
      revokeExports(get().exports)
      trackAbort?.abort()
      trackAbort = null
      exportAbort?.abort()
      exportAbort = null
      await enterLabelWithBestFrame(video, result.warnings)
    },

    setTime: (t) => set({ currentTime: t }),

    setActiveRef: (id) => {
      const { refSnaps } = get()
      if (!refSnaps.some((s) => s.id === id)) return
      set(applyActiveRef(refSnaps, id))
    },

    scanLabelFrame: async (time, opts) => {
      const { video, currentTime, refSnaps } = get()
      if (!video) return
      const at = Math.max(0, Math.min(video.duration, time ?? currentTime))
      if (scanInFlight) return
      scanInFlight = true
      set({
        analyzing: true,
        guardUnload: true,
        error: null,
        progress: { phase: 'loading', current: 0, total: 1, message: 'Preparing models…' },
      })
      try {
        await ensureModels((p) => {
          const pct =
            p.fraction != null ? Math.round(p.fraction * 100) : p.phase === 'done' ? 100 : 0
          set({
            progress: {
              phase: 'loading',
              current: pct,
              total: 100,
              message: p.message,
            },
          })
        })
        set({
          progress: { phase: 'detect', current: 0, total: 1, message: 'Finding people…' },
        })
        const snap = await snapshotPeople(video.objectUrl, at, video.width, video.height)
        // Re-detecting the same moment keeps the existing snapshot (and its
        // names) instead of replacing it with fresh unlabeled boxes.
        const near = refSnaps.find((s) => Math.abs(s.time - at) < 0.08)
        if (near && opts?.reuseActive) {
          set({
            analyzing: false,
            progress: null,
            ...applyActiveRef(refSnaps, near.id),
          })
          return
        }
        // A new moment gets a new snapshot id, so names from another frame are
        // never carried over onto these boxes.
        const id = near?.id ?? `ref-${at.toFixed(2)}-${Date.now().toString(36)}`
        // Re-linking: references tagged at this moment keep their color when
        // the user comes back to it. Only exact placements (same moment) are
        // matched, and only by overlapping the freshly detected box.
        const relink = (box: BBox): { obsIndex: number; box: BBox; faceThumb?: string } | null => {
          let best = -1
          let bestIou = 0.5
          snap.boxes.forEach((b, i) => {
            const v = boxIou(b, box)
            if (v > bestIou) {
              bestIou = v
              best = i
            }
          })
          if (best < 0) return null
          return {
            obsIndex: best,
            box: snap.boxes[best],
            faceThumb: snap.observations[best]?.faceThumb,
          }
        }
        const labels = get().labels.map((l) => {
          let next = l
          if (Math.abs(l.time - at) < 0.12 && l.refId !== id) {
            const hit = relink(l.box)
            if (hit) {
              next = {
                ...next,
                refId: id,
                obsIndex: hit.obsIndex,
                box: hit.box,
                faceThumb: hit.faceThumb ?? next.faceThumb,
              }
            }
          }
          if ((next.extraRefs ?? []).some((r) => Math.abs(r.time - at) < 0.12 && r.refId !== id)) {
            next = {
              ...next,
              extraRefs: next.extraRefs!.map((r) => {
                if (Math.abs(r.time - at) >= 0.12 || r.refId === id) return r
                const hit = relink(r.box)
                return hit ? { ...r, refId: id, obsIndex: hit.obsIndex, box: hit.box } : r
              }),
            }
          }
          return next
        })
        const nextSnap: RefSnap = {
          id,
          time: at,
          boxes: snap.boxes,
          observations: snap.observations,
          // Excluded indices belong to a specific detection set; only carry
          // them when the snapshot is the same one.
          excluded: near && near.id === id ? near.excluded : [],
          suggestions: {},
        }
        // One live snapshot only: named people keep their own frame, box and
        // face, so dragging around never piles up reference entries.
        const nextSnaps = [nextSnap]
        set({
          refSnaps: nextSnaps,
          labels,
          analyzing: false,
          progress: null,
          lastCorrectionNote: null,
          ...applyActiveRef(nextSnaps, id),
        })
      } catch (e) {
        set({
          analyzing: false,
          progress: null,
          error: e instanceof Error ? e.message : 'Detection failed',
        })
      } finally {
        scanInFlight = false
      }
    },

    excludeDetection: (obsIndex) => {
      const { refSnaps, activeRefId, labels } = get()
      const snap = refSnaps.find((s) => s.id === activeRefId)
      if (!snap) return
      if (snap.excluded.includes(obsIndex)) return
      const nextSuggestions = { ...snap.suggestions }
      delete nextSuggestions[obsIndex]
      const nextSnaps = refSnaps.map((s) =>
        s.id === snap.id
          ? {
              ...s,
              excluded: [...s.excluded, obsIndex],
              suggestions: nextSuggestions,
            }
          : s,
      )
      set({
        refSnaps: nextSnaps,
        labels: labels.filter((l) => !(l.refId === snap.id && l.obsIndex === obsIndex)),
        ...applyActiveRef(nextSnaps, snap.id),
      })
    },

    includeDetection: (obsIndex) => {
      const { refSnaps, activeRefId } = get()
      const snap = refSnaps.find((s) => s.id === activeRefId)
      if (!snap) return
      const nextSnaps = refSnaps.map((s) =>
        s.id === snap.id ? { ...s, excluded: s.excluded.filter((i) => i !== obsIndex) } : s,
      )
      set({
        refSnaps: nextSnaps,
        ...applyActiveRef(nextSnaps, snap.id),
      })
    },

    addLabel: (obsIndex, name) => {
      const { labelObs, labels, activeRefId, labelTime, refSnaps } = get()
      const obs = labelObs[obsIndex]
      if (!obs || !activeRefId) return
      const snap = refSnaps.find((s) => s.id === activeRefId)
      if (!snap || snap.excluded.includes(obsIndex)) return
      if (labels.some((l) => l.refId === activeRefId && l.obsIndex === obsIndex)) return
      const id = `p-${labels.length + 1}`
      const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
      const fallback = letters[labels.length % letters.length]
      set({
        labels: [
          ...labels,
          {
            id,
            name: name.trim() || fallback,
            color: colorForIndex(labels.length),
            box: obs.box,
            refId: activeRefId,
            time: labelTime,
            obsIndex,
            faceThumb: obs.faceThumb,
          },
        ],
        selectedId: id,
      })
    },

    bindDetection: (obsIndex, personId) => {
      const { labelObs, labels, activeRefId, labelTime, refSnaps } = get()
      if (!activeRefId) return
      const snap = refSnaps.find((s) => s.id === activeRefId)
      const obs = labelObs[obsIndex]
      if (!snap || !obs || snap.excluded.includes(obsIndex)) return

      const clearSuggestion = () => {
        const nextSuggestions = { ...snap.suggestions }
        delete nextSuggestions[obsIndex]
        return refSnaps.map((s) =>
          s.id === snap.id ? { ...s, suggestions: nextSuggestions } : s,
        )
      }

      if (personId == null) {
        set({
          refSnaps: clearSuggestion(),
          labels: labels.filter((l) => !(l.refId === activeRefId && l.obsIndex === obsIndex)),
          lastCorrectionNote: 'Unlinked detection',
        })
        return
      }

      const person = labels.find((l) => l.id === personId)
      if (!person) return
      // Assigning a box to someone adds that moment as one of their references
      // (all references are equal); the same moment is never stored twice.
      const extra = person.extraRefs ?? []
      const already =
        Math.abs(person.time - labelTime) < 0.12 ||
        extra.some((r) => Math.abs(r.time - labelTime) < 0.12)
      const next = labels
        .filter((l) => !(l.refId === activeRefId && l.obsIndex === obsIndex && l.id !== personId))
        .map((l) => {
          if (l.id !== personId) return l
          if (already) return { ...l, faceThumb: obs.faceThumb ?? l.faceThumb }
          return {
            ...l,
            faceThumb: obs.faceThumb ?? l.faceThumb,
            extraRefs: [
              ...extra,
              { time: labelTime, box: obs.box, refId: activeRefId ?? undefined, obsIndex },
            ],
          }
        })
      const nextSnaps = clearSuggestion()
      // Persist confirmed match so the box stays labeled on this frame
      const withConfirm = nextSnaps.map((s) =>
        s.id === snap.id
          ? { ...s, suggestions: { ...s.suggestions, [obsIndex]: personId } }
          : s,
      )
      set({
        refSnaps: withConfirm,
        labels: next,
        selectedId: personId,
        lastCorrectionNote: `Confirmed as ${person.name}`,
      })
    },

    addExtraRef: (personId, obsIndex) => {
      const { labelObs, labels, labelTime, activeRefId } = get()
      const obs = labelObs[obsIndex]
      const person = labels.find((l) => l.id === personId)
      if (!obs || !person) return
      const extra = person.extraRefs ?? []
      // Every reference is equal: just don't store the same moment twice.
      const already =
        Math.abs(person.time - labelTime) < 0.12 ||
        extra.some((r) => Math.abs(r.time - labelTime) < 0.12)
      if (already) return
      set({
        labels: labels.map((l) =>
          l.id === personId
            ? {
                ...l,
                extraRefs: [
                  ...extra,
                  { time: labelTime, box: obs.box, refId: activeRefId ?? undefined, obsIndex },
                ],
              }
            : l,
        ),
        lastCorrectionNote: `Added reference for ${person.name} at ${labelTime.toFixed(1)}s`,
      })
    },

    removeExtraRef: (personId, time) => {
      const { labels } = get()
      set({
        labels: labels.flatMap((l) => {
          if (l.id !== personId) return [l]
          const extra = l.extraRefs ?? []
          if (Math.abs(l.time - time) >= 0.12) {
            return [{ ...l, extraRefs: extra.filter((r) => Math.abs(r.time - time) >= 0.12) }]
          }
          // Removing the person's anchor moment: promote another reference,
          // or drop the person if none is left.
          const [next, ...rest] = extra
          if (!next) return []
          return [
            {
              ...l,
              time: next.time,
              box: next.box,
              refId: next.refId ?? l.refId,
              obsIndex: next.obsIndex ?? l.obsIndex,
              extraRefs: rest,
            },
          ]
        }),
      })
    },

    renameLabel: (id, name) => {
      set({ labels: get().labels.map((l) => (l.id === id ? { ...l, name } : l)) })
    },

    removeLabel: (id) => {
      set({ labels: get().labels.filter((l) => l.id !== id) })
    },

    setFixMode: (v) => {
      set({
        fixMode: v,
        drawMode: v ? get().drawMode : false,
        reviewBoxes: v ? get().reviewBoxes : [],
        reviewObs: v ? get().reviewObs : [],
        lastCorrectionNote: v ? get().lastCorrectionNote : null,
      })
    },

    setDrawMode: (v) => set({ drawMode: v, fixMode: v ? true : get().fixMode }),

    scanReviewFrame: async () => {
      if (guard() !== 1) throw new Error('StageCam integrity check failed')
      const { video, currentTime } = get()
      if (!video) return
      set({
        analyzing: true,
        guardUnload: true,
        error: null,
        progress: { phase: 'detect', current: 0, total: 1, message: 'Finding people…' },
        fixMode: true,
      })
      try {
        const snap = await snapshotPeople(video.objectUrl, currentTime, video.width, video.height)
        set({
          reviewBoxes: snap.boxes,
          reviewObs: snap.observations,
          analyzing: false,
          progress: null,
          lastCorrectionNote: `Found ${snap.boxes.length} — click a box, or draw one`,
        })
      } catch (e) {
        set({
          analyzing: false,
          progress: null,
          error: e instanceof Error ? e.message : 'Detection failed',
        })
      }
    },

    reassignPersonAtTime: (personId, box) => {
      const {
        frames,
        labels,
        video,
        currentTime,
        smoothStrength,
        correctionStack,
        correctionCount,
      } = get()
      if (!video || !frames.length) return
      const person = labels.find((l) => l.id === personId)
      if (!person) return
      const { frames: next, touched } = reassignWithPropagate(
        frames,
        personId,
        { name: person.name, color: person.color },
        currentTime,
        box,
        video.width,
        video.height,
      )
      revokeExports(get().exports)
      const stack = [...correctionStack, cloneFrames(frames)].slice(-12)
      const count = correctionCount + 1
      set({
        frames: next,
        paths: buildPaths(next, labels, video, smoothStrength),
        exports: {},
        correctionStack: stack,
        correctionCount: count,
        lastCorrectionNote: `Updated ${person.name} on ${touched} frame${touched === 1 ? '' : 's'}${
          count >= 10 ? ' · many fixes: consider re-running with more references for accuracy' : ''
        }`,
        reviewBoxes: [],
        reviewObs: [],
        drawMode: false,
      })
    },

    excludePersonAtTime: (personId) => {
      const {
        frames,
        labels,
        video,
        currentTime,
        smoothStrength,
        correctionStack,
        correctionCount,
      } = get()
      if (!video || !frames.length) return
      const person = labels.find((l) => l.id === personId)
      if (!person) return
      const { frames: next, touched } = excludeWithPropagate(
        frames,
        personId,
        currentTime,
        video.width,
        video.height,
      )
      revokeExports(get().exports)
      const stack = [...correctionStack, cloneFrames(frames)].slice(-12)
      set({
        frames: next,
        paths: buildPaths(next, labels, video, smoothStrength),
        exports: {},
        correctionStack: stack,
        correctionCount: correctionCount + 1,
        lastCorrectionNote: `Cleared ${person.name} on ${touched} frame${touched === 1 ? '' : 's'}`,
        reviewBoxes: [],
        reviewObs: [],
      })
    },

    undoCorrection: () => {
      const {
        correctionStack,
        correctionCount,
        labels,
        video,
        smoothStrength,
        dismissedCheckKeys,
      } = get()
      if (!video || !correctionStack.length) return
      const prev = correctionStack[correctionStack.length - 1]
      revokeExports(get().exports)
      set({
        frames: prev,
        paths: buildPaths(prev, labels, video, smoothStrength),
        exports: {},
        correctionStack: correctionStack.slice(0, -1),
        correctionCount: Math.max(0, correctionCount - 1),
        lastCorrectionNote: 'Reverted last correction',
        checkIssues: buildCheckQueue(
          prev,
          labels.map((l) => l.id),
          video.width,
          video.height,
          dismissedCheckKeys,
        ),
      })
    },

    refreshCheckIssues: () => {
      const { frames, labels, video, checkIndex, dismissedCheckKeys } = get()
      if (!video) return
      const issues = buildCheckQueue(
        frames,
        labels.map((l) => l.id),
        video.width,
        video.height,
        dismissedCheckKeys,
      )
      const idx = Math.min(checkIndex, Math.max(0, issues.length - 1))
      set({
        checkIssues: issues,
        checkIndex: idx,
        currentTime: issues[idx]?.time ?? get().currentTime,
        selectedId: issues[idx]?.personId ?? get().selectedId,
      })
    },

    resolveCheckIssue: (choice, box) => {
      const {
        checkIssues,
        checkIndex,
        labels,
        frames,
        video,
        smoothStrength,
        correctionStack,
        dismissedCheckKeys,
      } = get()
      const issue = checkIssues[checkIndex]
      if (!issue || !video) return
      const person = labels.find((l) => l.id === issue.personId)
      if (!person) return

      if (choice === 'skip') {
        const { remaining, dismissedKeys } = pruneResolvedIssues(checkIssues, issue)
        const nextIdx = Math.min(checkIndex, Math.max(0, remaining.length - 1))
        set({
          checkIssues: remaining,
          checkIndex: nextIdx,
          dismissedCheckKeys: [...new Set([...dismissedCheckKeys, ...dismissedKeys])],
          currentTime: remaining[nextIdx]?.time ?? get().currentTime,
          selectedId: remaining[nextIdx]?.personId ?? person.id,
          lastCorrectionNote: 'Skipped',
        })
        return
      }

      const useBox = box ?? issue.guess
      if (!useBox) {
        set({
          lastCorrectionNote: 'Pick a person in frame or draw a box',
          fixMode: true,
        })
        return
      }

      const stack = [...correctionStack, cloneFrames(frames)].slice(-12)
      const { frames: next, touched } = reassignWithPropagate(
        frames,
        person.id,
        { name: person.name, color: person.color },
        issue.time,
        useBox,
        video.width,
        video.height,
      )
      revokeExports(get().exports)
      const { dismissedKeys } = pruneResolvedIssues(checkIssues, issue, 6)
      const nextDismissed = [...new Set([...dismissedCheckKeys, ...dismissedKeys])]
      // Regenerate with longer-gap rules; never re-queue dismissed spots
      const remaining = buildCheckQueue(
        next,
        labels.map((l) => l.id),
        video.width,
        video.height,
        nextDismissed,
      )
      const nextIdx = Math.min(checkIndex, Math.max(0, remaining.length - 1))
      set({
        frames: next,
        paths: buildPaths(next, labels, video, smoothStrength),
        exports: {},
        correctionStack: stack,
        correctionCount: get().correctionCount + 1,
        checkIssues: remaining,
        checkIndex: nextIdx,
        dismissedCheckKeys: nextDismissed,
        currentTime: remaining[nextIdx]?.time ?? issue.time,
        selectedId: remaining[nextIdx]?.personId ?? person.id,
        lastCorrectionNote: remaining.length
          ? `Fixed ${person.name} · ${touched} frames · ${remaining.length} left`
          : `Fixed ${person.name} · ${touched} frames · all clear`,
        reviewBoxes: [],
        reviewObs: [],
        drawMode: false,
        fixMode: false,
      })
    },

    advanceCheck: () => {
      const { checkIssues, checkIndex } = get()
      if (!checkIssues.length) {
        get().goToReview()
        return
      }
      const next = (checkIndex + 1) % checkIssues.length
      set({
        checkIndex: next,
        currentTime: checkIssues[next].time,
        selectedId: checkIssues[next].personId,
      })
    },

    goToReview: () => {
      const { labels } = get()
      set({
        step: 'review',
        fixMode: false,
        drawMode: false,
        selectedId: labels[0]?.id ?? null,
        currentTime: primaryLabelTime(labels, get().labelTime),
      })
    },

    runTrack: async () => {
      await runTrackFrom({ fresh: true })
    },

    pauseTrack: () => {
      if (!get().analyzing || get().trackPaused) return
      trackAbort?.abort()
    },

    resumeTrack: async () => {
      const { trackPaused, seeds, resumePack, analyzing } = get()
      if (analyzing) return
      if (!trackPaused && !resumePack) {
        await runTrackFrom({ fresh: true })
        return
      }
      // Paused before enroll finished — re-enroll then continue
      if (!seeds?.length) {
        await runTrackFrom({ fresh: false, resume: null })
        return
      }
      await runTrackFrom({ seeds, resume: resumePack })
    },

    cancelTrack: () => {
      const wasRunning = Boolean(trackAbort) && get().analyzing
      trackCancelRequested = true
      trackAbort?.abort()
      trackAbort = null
      // If already paused (no in-flight promise), navigate immediately
      if (!wasRunning) {
        trackCancelRequested = false
        const { frames } = get()
        set({
          analyzing: false,
          trackPaused: false,
          progress: null,
          step: frames.length ? 'review' : 'label',
          checklist: emptyChecklist(),
        })
      }
    },

    saveCheckpoint: () => {
      const s = get()
      if (!s.video || !s.seeds?.length) {
        set({ error: 'Nothing to checkpoint yet — enroll first' })
        return
      }
      const active = s.checklist.find((c) => c.status === 'active' || c.status === 'paused')
      const phase: TrackPhase =
        s.step === 'review' || s.checklist.every((c) => c.status === 'done')
          ? 'done'
          : ((active?.id as TrackPhase) ?? s.resumePack?.phase ?? 'forward')

      const cp: StagecamCheckpoint = {
        version: 1,
        kind: 'stagecam-checkpoint',
        savedAt: new Date().toISOString(),
        video: {
          name: s.video.name,
          width: s.video.width,
          height: s.video.height,
          duration: s.video.duration,
        },
        labelTime: s.labelTime,
        labels: s.labels.map((l) => ({
          id: l.id,
          name: l.name,
          color: l.color,
          box: l.box,
          obsIndex: l.obsIndex,
          faceThumb: l.faceThumb,
          refId: l.refId,
          time: l.time,
          extraRefs: l.extraRefs,
        })),
        seeds: s.seeds,
        frames: stripObservations(s.frames),
        paths: s.paths,
        trackPhase: phase,
        phaseIndex: s.resumePack?.phaseIndex ?? 0,
        resumeForward: s.resumePack ? stripRaw(s.resumePack.forward) : undefined,
        resumeBackward: s.resumePack ? stripRaw(s.resumePack.backward) : undefined,
        smoothStrength: s.smoothStrength,
        framing: s.framing,
        punchIn: s.punchIn,
        exportQuality: s.exportQuality,
      }
      downloadCheckpoint(cp)
    },

    loadCheckpoint: async (file) => {
      const video = get().video
      if (!video) {
        set({ error: 'Load the same video first, then load the checkpoint' })
        return
      }
      try {
        const cp = await readCheckpointFile(file)
        if (!videoMatchesCheckpoint(video, cp)) {
          set({
            error: `Checkpoint video mismatch. Need “${cp.video.name}” (${cp.video.width}×${cp.video.height}, ${cp.video.duration.toFixed(1)}s)`,
          })
          return
        }

        const labels = cp.labels.map((l) => ({
          ...l,
          refId: l.refId ?? 'checkpoint',
          time: l.time ?? cp.labelTime,
          extraRefs: l.extraRefs ?? [],
        }))
        const frames = cp.frames ?? []
        const paths =
          cp.paths && Object.keys(cp.paths).length
            ? cp.paths
            : frames.length
              ? buildPaths(frames, labels, video, cp.smoothStrength)
              : {}

        let checklist = emptyChecklist()
        if (cp.trackPhase === 'done') {
          checklist = markChecklistDone(checklist)
        } else if (cp.trackPhase !== 'enroll') {
          const stepId = (cp.trackPhase === 'forward' ||
          cp.trackPhase === 'backward' ||
          cp.trackPhase === 'refine' ||
          cp.trackPhase === 'smooth'
            ? cp.trackPhase
            : 'forward') as ChecklistStepId
          checklist = applyStepEvent(checklist, stepId, cp.phaseIndex, Math.max(1, cp.phaseIndex), true)
          // Mark enroll done when we have seeds past enroll
          checklist = checklist.map((s) =>
            s.id === 'enroll' ? { ...s, status: 'done' as const, current: 1, total: 1 } : s,
          )
        } else {
          checklist = applyStepEvent(checklist, 'enroll', 0, 1, true)
        }

        const canResume =
          cp.trackPhase === 'forward' ||
          cp.trackPhase === 'backward' ||
          (cp.resumeForward?.length ?? 0) > 0 ||
          (cp.resumeBackward?.length ?? 0) > 0

        const resumePack: ResumePack | null =
          canResume && cp.trackPhase !== 'done'
            ? {
                phase: cp.trackPhase === 'backward' ? 'backward' : 'forward',
                phaseIndex: cp.phaseIndex,
                forward: (cp.resumeForward ?? []).map((f) => ({ ...f, observations: [] })),
                backward: (cp.resumeBackward ?? []).map((f) => ({ ...f, observations: [] })),
              }
            : null

        set({
          labels,
          labelTime: cp.labelTime,
          seeds: cp.seeds,
          frames,
          paths,
          smoothStrength: cp.smoothStrength,
          framing: cp.framing,
          punchIn: cp.punchIn,
          exportQuality: cp.exportQuality,
          checklist,
          resumePack,
          trackPaused: Boolean(resumePack),
          analyzing: false,
          error: null,
          selectedId: labels[0]?.id ?? null,
          currentTime: cp.labelTime,
          step: cp.trackPhase === 'done' && frames.length ? 'check' : 'track',
          progress: resumePack
            ? {
                phase: resumePack.phase,
                current: resumePack.phaseIndex,
                total: Math.max(1, resumePack.phaseIndex),
                message: 'Checkpoint loaded — resume tracking',
              }
            : null,
        })
      } catch (e) {
        set({ error: e instanceof Error ? e.message : 'Failed to load checkpoint' })
      }
    },

    rebuildPaths: () => {
      const { frames, labels, video, smoothStrength } = get()
      if (!video || !frames.length) return
      set({ paths: buildPaths(frames, labels, video, smoothStrength) })
    },

    setSelectedId: (id) => set({ selectedId: id }),
    setFilterSelected: (v) => set({ filterSelected: v }),
    setSmoothStrength: (v) => {
      set({ smoothStrength: v })
      get().rebuildPaths()
    },
    setFraming: (v) => set({ framing: v }),
    setPunchIn: (v) => set({ punchIn: v }),
    setExportQuality: (v) => set({ exportQuality: v }),

    generateAllPreviews: async () => {
      if (guard() !== 1) throw new Error('StageCam integrity check failed')
      const { video, paths, framing, punchIn, aspect, labels, exportQuality } = get()
      if (!video || !labels.length) return

      exportAbort?.abort()
      const ac = new AbortController()
      exportAbort = ac

      const existing = get().exports
      const resuming = get().exportPaused
      const demoMode = exportQuality === 'demo'
      const seed: Record<string, ExportJob> = {}
      if (resuming) {
        if (demoMode) {
          const prev = existing[DEMO_EXPORT_ID]
          seed[DEMO_EXPORT_ID] = prev?.url
            ? { ...prev }
            : { personId: DEMO_EXPORT_ID, name: 'Tracking demo', color: '#111827', progress: 0 }
        } else {
          for (const l of labels) {
            const prev = existing[l.id]
            seed[l.id] = prev?.url
              ? { ...prev }
              : { personId: l.id, name: l.name, color: l.color, progress: 0 }
          }
        }
      } else {
        revokeExports(existing)
        if (demoMode) {
          seed[DEMO_EXPORT_ID] = {
            personId: DEMO_EXPORT_ID,
            name: 'Tracking demo',
            color: '#111827',
            progress: 0,
          }
        } else {
          for (const l of labels) {
            seed[l.id] = { personId: l.id, name: l.name, color: l.color, progress: 0 }
          }
        }
      }

      set({
        exportingAll: true,
        guardUnload: true,
        exportPaused: false,
        analyzing: false,
        exports: seed,
        step: 'previews',
        error: null,
        progress: null,
      })

      try {
        if (demoMode) {
          const exportEta = new AdaptiveEta()
          const tracks = labels
            .map((l, i) => ({
              path: paths[l.id] ?? [],
              color: DEMO_BOX_COLORS[i % DEMO_BOX_COLORS.length],
            }))
            .filter((t) => t.path.length)

          if (!tracks.length) {
            set({
              exportingAll: false,
              exports: {
                [DEMO_EXPORT_ID]: {
                  personId: DEMO_EXPORT_ID,
                  name: 'Tracking demo',
                  color: '#111827',
                  progress: 0,
                  error: 'No track paths yet',
                },
              },
            })
            exportAbort = null
            return
          }

          try {
            const blob = await exportTrackingDemo({
              videoUrl: video.objectUrl,
              tracks,
              videoW: video.width,
              videoH: video.height,
              aspect,
              framing,
              punchIn,
              startTime: 0,
              frameRate: video.fps || 30,
              signal: ac.signal,
              onProgress: (p) => {
                const prog = Math.max(0.01, Math.min(1, p.progress))
                set({
                  exports: {
                    ...get().exports,
                    [DEMO_EXPORT_ID]: {
                      personId: DEMO_EXPORT_ID,
                      name: 'Tracking demo',
                      color: '#111827',
                      progress: prog,
                      eta: exportEta.update(prog * 100, 100),
                    },
                  },
                })
              },
            })
            set({
              exports: {
                ...get().exports,
                [DEMO_EXPORT_ID]: {
                  personId: DEMO_EXPORT_ID,
                  name: 'Tracking demo',
                  color: '#111827',
                  progress: 1,
                  url: URL.createObjectURL(blob),
                },
              },
            })
            set({ exportingAll: false, analyzing: false, progress: null, step: 'previews' })
            exportAbort = null
          } catch (e) {
            if (ac.signal.aborted || (e instanceof DOMException && e.name === 'AbortError')) {
              set({ exportingAll: false, exportPaused: true })
              exportAbort = null
              return
            }
            set({
              exportingAll: false,
              exports: {
                ...get().exports,
                [DEMO_EXPORT_ID]: {
                  personId: DEMO_EXPORT_ID,
                  name: 'Tracking demo',
                  color: '#111827',
                  progress: 0,
                  error: e instanceof Error ? e.message : 'Export failed',
                },
              },
            })
          }
          return
        }

        for (let i = 0; i < labels.length; i++) {
          if (ac.signal.aborted) {
            set({ exportingAll: false, exportPaused: true })
            exportAbort = null
            return
          }

          const l = labels[i]
          const current = get().exports[l.id]
          if (current?.url) continue

          const path = paths[l.id]
          set({
            exports: {
              ...get().exports,
              [l.id]: { ...get().exports[l.id], progress: 0.01, error: undefined },
            },
          })

          if (!path?.length) {
            set({
              exports: {
                ...get().exports,
                [l.id]: {
                  personId: l.id,
                  name: l.name,
                  color: l.color,
                  progress: 0,
                  error: 'No track path for this person',
                },
              },
            })
            continue
          }

          try {
            const exportEta = new AdaptiveEta()
            const size = resolveExportSize(exportQuality, video.width, video.height)
            const blob = await exportFancam({
              videoUrl: video.objectUrl,
              path,
              videoW: video.width,
              videoH: video.height,
              startTime: 0,
              aspect,
              framing,
              punchIn,
              quality: exportQuality,
              outW: size.outW,
              outH: size.outH,
              frameRate: video.fps || 30,
              signal: ac.signal,
              onProgress: (p) => {
                const prog = Math.max(0.01, Math.min(1, p.progress))
                const eta = exportEta.update(prog * 100, 100)
                set({
                  exports: {
                    ...get().exports,
                    [l.id]: {
                      personId: l.id,
                      name: l.name,
                      color: l.color,
                      progress: prog,
                      eta,
                    },
                  },
                })
              },
            })
            const url = URL.createObjectURL(blob)
            set({
              exports: {
                ...get().exports,
                [l.id]: {
                  personId: l.id,
                  name: l.name,
                  color: l.color,
                  progress: 1,
                  url,
                },
              },
            })
          } catch (e) {
            if (ac.signal.aborted || (e instanceof DOMException && e.name === 'AbortError')) {
              set({
                exportingAll: false,
                exportPaused: true,
                exports: {
                  ...get().exports,
                  [l.id]: {
                    personId: l.id,
                    name: l.name,
                    color: l.color,
                    progress: get().exports[l.id]?.progress ?? 0,
                  },
                },
              })
              exportAbort = null
              return
            }
            set({
              exports: {
                ...get().exports,
                [l.id]: {
                  personId: l.id,
                  name: l.name,
                  color: l.color,
                  progress: 0,
                  error: e instanceof Error ? e.message : 'Export failed',
                },
              },
            })
          }
        }
        exportAbort = null
        set({
          exportingAll: false,
          exportPaused: false,
          analyzing: false,
          progress: null,
          step: 'previews',
        })
      } catch (e) {
        exportAbort = null
        set({
          exportingAll: false,
          analyzing: false,
          progress: null,
          error: e instanceof Error ? e.message : 'Preview generation failed',
        })
      }
    },

    pauseExport: () => {
      if (!get().exportingAll) return
      exportAbort?.abort()
    },

    downloadPerson: (personId) => {
    const job = get().exports[personId]
    if (!job?.url) return
    const a = document.createElement('a')
    a.href = job.url
    a.download =
      personId === DEMO_EXPORT_ID
        ? 'stagecam-tracking-demo.mp4'
        : `stagecam-${job.name.replace(/\s+/g, '-').toLowerCase()}-9x16.mp4`
    a.click()
    },

    backToLabel: () => {
      trackAbort?.abort()
      trackAbort = null
      set({
        step: 'label',
        analyzing: false,
        trackPaused: false,
        progress: null,
      })
    },

    backToCheck: () => {
      exportAbort?.abort()
      exportAbort = null
      const { frames, labels, video, dismissedCheckKeys, checkIssues } = get()
      if (video && frames.length && !checkIssues.length) {
        const issues = buildCheckQueue(
          frames,
          labels.map((l) => l.id),
          video.width,
          video.height,
          dismissedCheckKeys,
        )
        set({
          step: 'check',
          exportingAll: false,
          exportPaused: false,
          checkIssues: issues,
          checkIndex: 0,
          currentTime: issues[0]?.time ?? get().currentTime,
          selectedId: issues[0]?.personId ?? labels[0]?.id ?? null,
        })
        return
      }
      set({ step: 'check', exportingAll: false, exportPaused: false })
    },

    backToReview: () => {
      exportAbort?.abort()
      exportAbort = null
      set({
        step: 'review',
        exportingAll: false,
        exportPaused: false,
      })
    },

    runProbe: async () => {
      if (guard() !== 1) throw new Error('StageCam integrity check failed')
      set({
        analyzing: true,
        guardUnload: true,
        probeResult: null,
        error: null,
        progress: { phase: 'probe', current: 0, total: 1, message: 'Accuracy probe on full sample…' },
      })
      try {
        const video = get().video
        if (!video) throw new Error('Load a video before running the accuracy probe.')
        const result = await probeIdentityAccuracy({
          videoUrl: video.objectUrl,
          duration: video.duration,
          videoW: video.width,
          videoH: video.height,
          startTime: 8,
          endTime: video.duration,
          castSize: 5,
          fps: 5,
          onProgress: (progress) => set({ progress }),
        })
        set({ analyzing: false, progress: null, probeResult: result.detail, step: 'home' })
      } catch (e) {
        set({
          analyzing: false,
          progress: null,
          error: e instanceof Error ? e.message : 'Probe failed',
          step: 'home',
        })
      }
    },

    reset: () => {
      const { video, exports } = get()
      trackAbort?.abort()
      trackAbort = null
      exportAbort?.abort()
      exportAbort = null
      if (video?.objectUrl.startsWith('blob:')) URL.revokeObjectURL(video.objectUrl)
      revokeExports(exports)
      set({
        step: 'home',
        video: null,
        currentTime: 0,
        labelTime: 0,
        refSnaps: [],
        activeRefId: null,
        labelBoxes: [],
        labelObs: [],
        labels: [],
        frames: [],
        paths: {},
        exports: {},
        analyzing: false,
        guardUnload: false,
        exportingAll: false,
        exportPaused: false,
        progress: null,
        error: null,
        probeResult: null,
        selectedId: null,
        filterSelected: false,
        fixMode: false,
        drawMode: false,
        reviewBoxes: [],
        reviewObs: [],
        lastCorrectionNote: null,
        checkIssues: [],
        checkIndex: 0,
        dismissedCheckKeys: [],
        correctionStack: [],
        correctionCount: 0,
        checklist: emptyChecklist(),
        trackPaused: false,
        seeds: null,
        resumePack: null,
        validationWarnings: [],
      })
    },
  }
})
