/** Format remaining seconds as `MM:SS left`, or placeholder while warming up. */
export function formatEta(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '--:-- left'
  const total = Math.max(0, Math.ceil(seconds))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')} left`
}

type RateSample = { atMs: number; rate: number }

/**
 * Adaptive ETA from a rolling window of instantaneous rates.
 * - First 5s of wall time: returns "--:-- left"
 * - First 10s: average of all samples so far
 * - After 10s: average of samples from the last 10 seconds
 */
export class AdaptiveEta {
  private readonly startedAtMs: number
  private lastDone = 0
  private lastAt = 0
  private samples: RateSample[] = []

  constructor(startedAtMs = performance.now()) {
    this.startedAtMs = startedAtMs
  }

  /** Call whenever progress advances. Always returns a display string. */
  update(done: number, total: number, nowMs = performance.now()): string {
    if (done <= 0 || total <= 0) return formatEta(null)

    const elapsed = (nowMs - this.startedAtMs) / 1000
    if (elapsed < 5) {
      this.record(done, nowMs)
      return formatEta(null)
    }

    this.record(done, nowMs)
    const rate = this.averageRate(nowMs, elapsed)
    if (rate <= 1e-6) return formatEta(null)

    const remainUnits = Math.max(0, total - done)
    // Mild pessimism so ETA doesn’t under-promise
    return formatEta((remainUnits / rate) * 1.06)
  }

  private record(done: number, nowMs: number) {
    if (this.lastAt > 0 && done > this.lastDone) {
      const dt = (nowMs - this.lastAt) / 1000
      const dDone = done - this.lastDone
      if (dt > 0.04 && dDone > 0) {
        const inst = dDone / dt
        const overall = done / Math.max((nowMs - this.startedAtMs) / 1000, 1e-3)
        const capped = Math.min(inst, Math.max(overall * 4, 0.05))
        this.samples.push({ atMs: nowMs, rate: capped })
        // Keep a little more than 10s so the window can trim cleanly
        const cutoff = nowMs - 14_000
        while (this.samples.length > 2 && this.samples[0].atMs < cutoff) {
          this.samples.shift()
        }
      }
    }
    this.lastDone = done
    this.lastAt = nowMs
  }

  private averageRate(nowMs: number, elapsedSec: number): number {
    if (!this.samples.length) {
      return this.lastDone / Math.max(elapsedSec, 1e-3)
    }
    const windowMs = elapsedSec < 10 ? Infinity : 10_000
    const recent = this.samples.filter((s) => nowMs - s.atMs <= windowMs)
    const pool = recent.length ? recent : this.samples
    const sum = pool.reduce((a, s) => a + s.rate, 0)
    return sum / pool.length
  }
}

/**
 * One-shot helper for callers that don't keep AdaptiveEta state.
 * Prefer AdaptiveEta for tracking/export loops.
 */
export function etaFromRate(
  done: number,
  total: number,
  startedAtMs: number,
  nowMs = performance.now(),
): string {
  const eta = new AdaptiveEta(startedAtMs)
  return eta.update(done, total, nowMs)
}
