import {
  formatDurationLimit,
  TIER_LABELS,
  TIER_LIMITS,
  type HardwareTier,
  type TierLimits,
} from './tiers'

export type ValidationResult = {
  ok: boolean
  errors: string[]
  warnings: string[]
}

export function validateAgainstTier(
  meta: { duration: number; width: number; height: number },
  tier: HardwareTier,
  limitsOverride?: TierLimits,
): ValidationResult {
  const limits = limitsOverride ?? TIER_LIMITS[tier]
  const errors: string[] = []
  const warnings: string[] = []
  const label = TIER_LABELS[tier]

  if (!Number.isFinite(meta.duration) || meta.duration <= 0) {
    errors.push('Video duration looks invalid.')
  } else {
    const overSoft = meta.duration > limits.warnDurationSec
    const overHard =
      limits.maxDurationSec != null && meta.duration > limits.maxDurationSec

    if (overHard) {
      errors.push(
        `This clip is ${formatDurationLimit(meta.duration)}. On ${label}, keep it under ${formatDurationLimit(limits.maxDurationSec!)} — trim first or pick a higher performance level.`,
      )
    } else if (overSoft) {
      if (limits.maxDurationSec == null) {
        warnings.push(
          `Long clip (${formatDurationLimit(meta.duration)}). ${label} allows it, but tracking/export may take a while and use a lot of memory.`,
        )
      } else {
        warnings.push(
          `Clip is ${formatDurationLimit(meta.duration)} (guideline ≤${formatDurationLimit(limits.warnDurationSec)} on ${label}). It can run, but expect a longer wait.`,
        )
      }
    }
  }

  if (meta.width < 640 || meta.height < 360) {
    warnings.push('Very low resolution — the follow crop may look soft.')
  }

  if (meta.width > 0 && meta.height > 0 && meta.width / meta.height < 1.2) {
    warnings.push('This isn’t a wide shot. Fancam crops need room to pan — results may feel tight.')
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
  }
}
