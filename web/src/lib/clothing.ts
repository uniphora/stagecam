import type { BBox } from './math'

/** Compact torso color signature for soft identity gating. */
export function clothingSignature(
  canvas: HTMLCanvasElement,
  box: BBox,
): number[] {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const x = Math.max(0, Math.floor(box.x + box.w * 0.15))
  const y = Math.max(0, Math.floor(box.y + box.h * 0.12))
  const w = Math.max(1, Math.min(canvas.width - x, Math.floor(box.w * 0.7)))
  const h = Math.max(1, Math.min(canvas.height - y, Math.floor(box.h * 0.45)))
  const { data } = ctx.getImageData(x, y, w, h)
  const hue = new Array(12).fill(0)
  const sat = new Array(6).fill(0)
  const val = new Array(6).fill(0)
  let n = 0
  const step = Math.max(1, Math.floor((w * h) / 1600))
  for (let i = 0; i < data.length; i += 4 * step) {
    const r = data[i] / 255
    const g = data[i + 1] / 255
    const b = data[i + 2] / 255
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const d = max - min
    let hh = 0
    if (d > 1e-6) {
      if (max === r) hh = ((g - b) / d) % 6
      else if (max === g) hh = (b - r) / d + 2
      else hh = (r - g) / d + 4
      hh /= 6
      if (hh < 0) hh += 1
    }
    const ss = max <= 1e-6 ? 0 : d / max
    if (max < 0.12 || ss < 0.08) continue
    hue[Math.min(11, Math.floor(hh * 12))]++
    sat[Math.min(5, Math.floor(ss * 6))]++
    val[Math.min(5, Math.floor(max * 6))]++
    n++
  }
  const out = [...hue, ...sat, ...val]
  if (!n) return out
  for (let i = 0; i < out.length; i++) out[i] /= n
  return out
}

export function clothingSim(a?: number[], b?: number[]): number {
  if (!a?.length || !b?.length || a.length !== b.length) return 0.5
  let s = 0
  for (let i = 0; i < a.length; i++) s += Math.min(a[i], b[i])
  return s
}
