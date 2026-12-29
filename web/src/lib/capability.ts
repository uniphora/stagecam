import { TIER_ORDER, type CapabilityReport, type HardwareTier } from './tiers'

const BENCH_CACHE_KEY = 'stagecam.bench.v1'

function detectWebgpu(): Promise<boolean> {
  return (async () => {
    try {
      if (typeof navigator === 'undefined' || !('gpu' in navigator)) return false
      const adapter = await (
        navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }
      ).gpu?.requestAdapter()
      return Boolean(adapter)
    } catch {
      return false
    }
  })()
}

/**
 * Very short CPU throughput probe (~0.5s total, no models, no downloads).
 * Score = synthetic ops per second; used only to nudge the tier up or down.
 */
export function runBenchmark(msPerRun = 160): number {
  const measure = () => {
    const t0 = performance.now()
    let ops = 0
    let acc = 1.0001
    while (performance.now() - t0 < msPerRun) {
      for (let i = 0; i < 20000; i++) acc = Math.sqrt(acc * 1.0000001 + i * 1e-9) + 0.1
      ops += 20000
    }
    const elapsed = performance.now() - t0
    if (!Number.isFinite(acc)) return 0
    return ops / (elapsed / 1000)
  }
  // Warm up once, then take the best of three short runs.
  measure()
  let best = 0
  for (let i = 0; i < 3; i++) best = Math.max(best, measure())
  return best
}

/** Scores are CPU-only; re-measure after this long instead of trusting them forever. */
const BENCH_TTL_MS = 14 * 24 * 60 * 60 * 1000

function readCachedBench(): number | null {
  try {
    const raw = localStorage.getItem(BENCH_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { score?: number; at?: number }
    if (typeof parsed.at === 'number' && Date.now() - parsed.at > BENCH_TTL_MS) return null
    return typeof parsed.score === 'number' && parsed.score > 0 ? parsed.score : null
  } catch {
    return null
  }
}

function writeCachedBench(score: number) {
  try {
    localStorage.setItem(BENCH_CACHE_KEY, JSON.stringify({ score, at: Date.now() }))
  } catch {
    /* storage may be unavailable */
  }
}

/**
 * Map a benchmark score onto a tier. The score only measures raw CPU JS math,
 * so it may refine the heuristic by at most one step and can never raise the
 * tier past hard hardware ceilings (a fast CPU on a phone or a low-memory
 * machine is still a phone or a low-memory machine).
 */
function tierForScore(
  score: number,
  heuristicTier: HardwareTier,
  webgpu: boolean,
  isMobile: boolean,
  deviceMemoryGb: number | null,
  hardwareConcurrency: number,
): HardwareTier {
  // Reference: a mid-range laptop scores around 2e8 ops/s.
  let idx: number
  if (score >= 4.5e8) idx = 4
  else if (score >= 2.8e8) idx = 3
  else if (score >= 1.6e8) idx = 2
  else if (score >= 0.9e8) idx = 1
  else idx = 0
  if (webgpu && !isMobile) idx += 1
  if (isMobile) idx -= 1

  const hIdx = TIER_ORDER.indexOf(heuristicTier)
  idx = Math.max(hIdx - 1, Math.min(hIdx + 1, idx))

  // Ceilings the benchmark must never lift.
  const ceiling = (n: number) => {
    idx = Math.min(idx, n)
  }
  if (isMobile) ceiling(2) // phones never above medium
  if (deviceMemoryGb !== null && deviceMemoryGb <= 4) ceiling(1)
  if (deviceMemoryGb !== null && deviceMemoryGb <= 2) ceiling(0)
  if (hardwareConcurrency <= 2) ceiling(0)

  return TIER_ORDER[Math.max(0, Math.min(TIER_ORDER.length - 1, idx))]
}

function heuristic(
  webgpu: boolean,
  isMobile: boolean,
  deviceMemoryGb: number | null,
  hardwareConcurrency: number,
): HardwareTier {
  if ((deviceMemoryGb !== null && deviceMemoryGb <= 2) || hardwareConcurrency <= 2) return 'lite'
  if (isMobile && (!webgpu || (deviceMemoryGb !== null && deviceMemoryGb <= 4))) return 'simple'
  if (isMobile || !webgpu) return 'medium'
  if (hardwareConcurrency >= 8 && (deviceMemoryGb === null || deviceMemoryGb >= 8)) return 'max'
  return 'high'
}

export async function probeCapability(): Promise<CapabilityReport> {
  const reasons: string[] = []
  // Device class is inferred from the primary input mechanism, never from
  // viewport width: a large touchscreen is still a touch device, and a small
  // window on a desktop with a mouse is still a desktop.
  const coarsePointer =
    window.matchMedia?.('(pointer: coarse)').matches ?? navigator.maxTouchPoints > 0
  const isMobile = coarsePointer

  const hardwareConcurrency = navigator.hardwareConcurrency || 2
  const deviceMemoryGb =
    'deviceMemory' in navigator
      ? Number((navigator as Navigator & { deviceMemory?: number }).deviceMemory)
      : null

  const webgpu = await detectWebgpu()
  const webcodecs =
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoDecoder !== 'undefined' &&
    typeof AudioEncoder !== 'undefined'

  if (!webgpu) reasons.push('WebGPU unavailable — using WASM (slower).')
  if (!webcodecs) reasons.push('WebCodecs missing — export may be limited.')
  if (isMobile) reasons.push('Mobile device — tighter clip limits for stability.')
  if (deviceMemoryGb !== null && deviceMemoryGb <= 4) reasons.push('Limited device memory detected.')
  if (hardwareConcurrency <= 4) reasons.push('Fewer CPU cores — analysis paced for stability.')
  if (reasons.length === 0) reasons.push('This device looks ready for full-quality local processing.')

  const heuristicTier = heuristic(webgpu, isMobile, deviceMemoryGb, hardwareConcurrency)
  const cached = readCachedBench()

  return {
    tier: cached
      ? tierForScore(cached, heuristicTier, webgpu, isMobile, deviceMemoryGb, hardwareConcurrency)
      : heuristicTier,
    heuristicTier,
    benchmarked: cached !== null,
    benchmarkScore: cached,
    webgpu,
    webcodecs,
    isMobile,
    deviceMemoryGb,
    hardwareConcurrency,
    reasons,
  }
}

/**
 * Runs the short benchmark (cached per device) and refines the tier.
 * Never downloads anything; resolves in well under 3 seconds.
 */
export async function refineTierWithBenchmark(
  report: CapabilityReport,
): Promise<CapabilityReport> {
  if (report.benchmarked) return report
  const score = runBenchmark()
  if (!(score > 0)) return report
  writeCachedBench(score)
  return {
    ...report,
    tier: tierForScore(
      score,
      report.heuristicTier,
      report.webgpu,
      report.isMobile,
      report.deviceMemoryGb,
      report.hardwareConcurrency,
    ),
    benchmarked: true,
    benchmarkScore: score,
  }
}
