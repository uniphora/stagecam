import type { FrameResult } from './analyze'
import type { Framing } from './camera'
import type { ExportQuality } from './exportFancam'
import type { IdentitySeed } from './identity'
import type { BBox } from './math'
import type { KeyHit } from './smooth'

export const CHECKPOINT_VERSION = 1 as const

export type TrackPhase = 'enroll' | 'forward' | 'backward' | 'refine' | 'smooth' | 'done'

export type ChecklistStepId = 'enroll' | 'forward' | 'backward' | 'refine' | 'smooth'

export type ChecklistStep = {
  id: ChecklistStepId
  label: string
  status: 'pending' | 'active' | 'done' | 'paused'
  current: number
  total: number
}

export type StagecamCheckpoint = {
  version: typeof CHECKPOINT_VERSION
  kind: 'stagecam-checkpoint'
  savedAt: string
  video: {
    name: string
    width: number
    height: number
    duration: number
  }
  labelTime: number
  labels: {
    id: string
    name: string
    color: string
    box: BBox
    obsIndex: number
    faceThumb?: string
    refId?: string
    time?: number
    extraRefs?: { time: number; box: BBox; refId?: string; obsIndex?: number }[]
  }[]
  seeds: IdentitySeed[]
  /** Lightweight: detections only (no per-frame observation embeddings). */
  frames: FrameResult[]
  paths?: Record<string, KeyHit[]>
  trackPhase: TrackPhase
  phaseIndex: number
  /** Sparse resume payloads (detections only). */
  resumeForward?: FrameResult[]
  resumeBackward?: FrameResult[]
  smoothStrength: number
  framing: Framing
  punchIn: number
  exportQuality: ExportQuality
}

export function emptyChecklist(): ChecklistStep[] {
  return [
    { id: 'enroll', label: 'Locking identities', status: 'pending', current: 0, total: 1 },
    { id: 'forward', label: 'Following after your marker', status: 'pending', current: 0, total: 1 },
    { id: 'backward', label: 'Following before your marker', status: 'pending', current: 0, total: 1 },
    { id: 'refine', label: 'Cleaning up swaps', status: 'pending', current: 0, total: 1 },
    { id: 'smooth', label: 'Smoothing the camera path', status: 'pending', current: 0, total: 1 },
  ]
}

export function applyStepEvent(
  steps: ChecklistStep[],
  stepId: ChecklistStepId,
  current: number,
  total: number,
  paused = false,
): ChecklistStep[] {
  const order = steps.map((s) => s.id)
  const activeIdx = order.indexOf(stepId)
  return steps.map((s, i) => {
    if (s.id === stepId) {
      return {
        ...s,
        status: paused ? 'paused' : 'active',
        current,
        total: Math.max(1, total),
      }
    }
    if (activeIdx >= 0 && i < activeIdx) {
      return { ...s, status: 'done', current: Math.max(s.total, 1), total: Math.max(s.total, 1) }
    }
    if (s.status === 'done') return s
    return { ...s, status: 'pending' }
  })
}

export function downloadCheckpoint(cp: StagecamCheckpoint) {
  const blob = new Blob([JSON.stringify(cp)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  const base = cp.video.name.replace(/\.[^.]+$/, '') || 'project'
  a.download = `stagecam-checkpoint-${base}.json`
  a.click()
  URL.revokeObjectURL(url)
}

export async function readCheckpointFile(file: File): Promise<StagecamCheckpoint> {
  const text = await file.text()
  const data = JSON.parse(text) as StagecamCheckpoint
  if (data?.kind !== 'stagecam-checkpoint' || data.version !== CHECKPOINT_VERSION) {
    throw new Error('Not a valid Stagecam checkpoint')
  }
  return data
}
