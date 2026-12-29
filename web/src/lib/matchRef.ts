import type { Observation } from './identity'
import { cosine } from './math'
import { clothingSim } from './clothing'

export type LabelProbe = {
  id: string
  name: string
  face?: number[]
  body: number[]
  clothing: number[]
  faceThumb?: string
}

/** Score how well an observation matches an existing labeled identity. */
export function matchScore(obs: Observation, probe: LabelProbe): number {
  let face = 0
  if (obs.face && probe.face && obs.faceQuality >= 0.28) {
    face = cosine(obs.face, probe.face)
  }
  const body = cosine(obs.body, probe.body)
  const cloth = clothingSim(obs.clothing, probe.clothing)
  if (face >= 0.55) return face * 0.75 + body * 0.2 + cloth * 0.05
  return body * 0.7 + cloth * 0.3 + face * 0.15
}

/**
 * Greedy assign detections → existing labels for a new reference frame.
 * Returns map obsIndex → labelId for confident matches.
 */
export function suggestMatches(
  observations: Observation[],
  probes: LabelProbe[],
  excluded: number[],
  minScore = 0.58,
): Map<number, string> {
  const out = new Map<number, string>()
  if (!observations.length || !probes.length) return out
  const usedObs = new Set(excluded)
  const usedProbe = new Set<string>()

  type Pair = { oi: number; pid: string; score: number }
  const pairs: Pair[] = []
  for (let oi = 0; oi < observations.length; oi++) {
    if (usedObs.has(oi)) continue
    for (const p of probes) {
      const score = matchScore(observations[oi], p)
      if (score >= minScore) pairs.push({ oi, pid: p.id, score })
    }
  }
  pairs.sort((a, b) => b.score - a.score)
  for (const p of pairs) {
    if (usedObs.has(p.oi) || usedProbe.has(p.pid)) continue
    out.set(p.oi, p.pid)
    usedObs.add(p.oi)
    usedProbe.add(p.pid)
  }
  return out
}
