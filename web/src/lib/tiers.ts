export type HardwareTier = 'lite' | 'simple' | 'medium' | 'high' | 'max'

/** Ascending order, weakest first. */
export const TIER_ORDER: HardwareTier[] = ['lite', 'simple', 'medium', 'high', 'max']

export type TierLimits = {
  /** Soft guideline — always warn when exceeded. */
  warnDurationSec: number
  /**
   * Hard reject above this. `null` = no hard length cap (max performance).
   */
  maxDurationSec: number | null
  maxInputEdge: number
  analysisFps: number
}

export type CapabilityReport = {
  tier: HardwareTier
  /** Tier from simple static checks, before benchmarking. */
  heuristicTier: HardwareTier
  /** Whether the short on-load benchmark has finished. */
  benchmarked: boolean
  /** Rough CPU throughput score (higher is faster), if benchmarked. */
  benchmarkScore: number | null
  webgpu: boolean
  webcodecs: boolean
  isMobile: boolean
  deviceMemoryGb: number | null
  hardwareConcurrency: number
  reasons: string[]
}

export const TIER_LIMITS: Record<HardwareTier, TierLimits> = {
  max: {
    warnDurationSec: 15 * 60,
    maxDurationSec: null,
    maxInputEdge: 1024,
    analysisFps: 6,
  },
  high: {
    warnDurationSec: 10 * 60,
    maxDurationSec: null,
    maxInputEdge: 896,
    analysisFps: 5,
  },
  medium: {
    warnDurationSec: 3 * 60,
    maxDurationSec: 5 * 60,
    maxInputEdge: 768,
    analysisFps: 4,
  },
  simple: {
    warnDurationSec: 90,
    maxDurationSec: 3 * 60,
    maxInputEdge: 704,
    analysisFps: 3,
  },
  lite: {
    warnDurationSec: 60,
    maxDurationSec: 90,
    maxInputEdge: 640,
    analysisFps: 3,
  },
}

export const TIER_LABELS: Record<HardwareTier, string> = {
  lite: 'Lite',
  simple: 'Simple',
  medium: 'Medium',
  high: 'High',
  max: 'Max',
}

/** What each level is for (not a restatement of the limits). */
export const TIER_BLURBS: Record<HardwareTier, string> = {
  lite: 'Best for phones and low-power laptops when you just need a quick pass.',
  simple: 'Everyday tracking on modest hardware — short clips, steady and safe.',
  medium: 'The balanced default: dependable results without taxing the device.',
  high: 'For desktop machines with a real GPU — longer sets and denser tracking.',
  max: 'Headroom for heavy workstations and long multi-song footage.',
}

export function formatDurationLimit(sec: number): string {
  if (sec < 60) return `${Math.round(sec)}s`
  const m = Math.floor(sec / 60)
  const r = Math.round(sec % 60)
  return r > 0 ? `${m}m ${r}s` : `${m}m`
}
