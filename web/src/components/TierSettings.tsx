import { Clock, FrameCorners } from '@phosphor-icons/react'
import { useRef, useState } from 'react'
import { TIER_BLURBS, TIER_LABELS, TIER_LIMITS, TIER_ORDER, formatDurationLimit } from '../lib/tiers'
import type { useProject } from '../store/project'

type TierSettingsProps = {
  capability: ReturnType<typeof useProject.getState>['capability']
  tier: (typeof TIER_ORDER)[number]
  setTierOverride: (tier: (typeof TIER_ORDER)[number]) => void
}

export function TierSettings({ capability, tier, setTierOverride }: TierSettingsProps) {
  const tierTrackRef = useRef<HTMLDivElement>(null)
  const [dragTier, setDragTier] = useState<number | null>(null)

  const lastIndex = TIER_ORDER.length - 1
  const activeIndex = TIER_ORDER.indexOf(tier)
  const recommendIndex = capability ? TIER_ORDER.indexOf(capability.tier) : null
  const tierPos = dragTier ?? activeIndex
  const shownTier = TIER_ORDER[Math.round(tierPos)]
  const pct = (tierPos / lastIndex) * 100
  const limits = TIER_LIMITS[shownTier]

  const tierFromPointer = (clientX: number) => {
    const el = tierTrackRef.current
    if (!el) return 0
    const r = el.getBoundingClientRect()
    return Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width))) * lastIndex
  }

  const commitTier = (value: number) => {
    setDragTier(null)
    setTierOverride(TIER_ORDER[Math.round(value)])
  }

  return (
    <div className="tier-slider">
      <div className="tier-scale">
        {TIER_ORDER.map((t, i) => (
          <button
            key={t}
            type="button"
            className={`tier-stop${shownTier === t ? ' current' : ''}${i === 0 ? ' edge-start' : ''}${i === lastIndex ? ' edge-end' : ''}`}
            style={{ left: `${(i / lastIndex) * 100}%` }}
            onClick={() => setTierOverride(t)}
            aria-pressed={shownTier === t}
          >
            <span className="tier-stop-label">{TIER_LABELS[t]}</span>
          </button>
        ))}
      </div>
      <div
        className={`tier-track${dragTier != null ? ' dragging' : ''}`}
        ref={tierTrackRef}
        role="slider"
        tabIndex={0}
        aria-label="Performance mode"
        aria-valuemin={0}
        aria-valuemax={lastIndex}
        aria-valuenow={Math.round(tierPos)}
        aria-valuetext={TIER_LABELS[shownTier]}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          setDragTier(tierFromPointer(e.clientX))
        }}
        onPointerMove={(e) => {
          if (dragTier != null) setDragTier(tierFromPointer(e.clientX))
        }}
        onPointerUp={(e) => {
          e.currentTarget.releasePointerCapture(e.pointerId)
          commitTier(tierFromPointer(e.clientX))
        }}
        onPointerCancel={() => setDragTier(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault()
            setTierOverride(TIER_ORDER[Math.min(lastIndex, activeIndex + 1)])
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault()
            setTierOverride(TIER_ORDER[Math.max(0, activeIndex - 1)])
          }
        }}
      >
        <span className="tier-track-line" aria-hidden />
        <span className="tier-fill" style={{ width: `${pct}%` }} aria-hidden />
        {TIER_ORDER.map((t, i) => (
          <span key={t} className="tier-notch" style={{ left: `${(i / lastIndex) * 100}%` }} aria-hidden />
        ))}
        <span className="tier-thumb" style={{ left: `${pct}%` }} aria-hidden />
      </div>
      <div className="tier-detail" aria-live="polite">
        <strong className="tier-detail-title">
          {TIER_LABELS[shownTier]}
          {recommendIndex === Math.round(tierPos) && <span className="tier-badge">Recommended</span>}
        </strong>
        <p className="muted tiny">{TIER_BLURBS[shownTier]}</p>
        <ul className="tier-limits">
          <li>
            <Clock size={14} aria-hidden />
            {limits.maxDurationSec == null
              ? 'No hard length cap'
              : `Clips up to ${formatDurationLimit(limits.maxDurationSec)}`}
          </li>
          <li>
            <FrameCorners size={14} aria-hidden />
            Analysis at {limits.maxInputEdge}px · {limits.analysisFps} fps
          </li>
          <li>
            <span className={capability?.webgpu ? 'ok' : 'bad'} aria-hidden>
              {capability?.webgpu ? '✓' : '×'}
            </span>
            {capability?.webgpu ? 'WebGPU available' : 'WebGPU unavailable'}
          </li>
        </ul>
      </div>
    </div>
  )
}
