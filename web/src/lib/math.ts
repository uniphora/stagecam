export type BBox = { x: number; y: number; w: number; h: number; score: number }

export function iou(a: BBox, b: BBox): number {
  const x1 = Math.max(a.x, b.x)
  const y1 = Math.max(a.y, b.y)
  const x2 = Math.min(a.x + a.w, b.x + b.w)
  const y2 = Math.min(a.y + a.h, b.y + b.h)
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1)
  const union = a.w * a.h + b.w * b.h - inter
  return union <= 0 ? 0 : inter / union
}

export function centerDist(a: BBox, b: BBox): number {
  return Math.hypot(a.x + a.w / 2 - (b.x + b.w / 2), a.y + a.h / 2 - (b.y + b.h / 2))
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0
  let na = 0
  let nb = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  const d = Math.sqrt(na) * Math.sqrt(nb)
  return d <= 1e-12 ? 0 : dot / d
}

export function l2Normalize(v: number[]): number[] {
  let s = 0
  for (const x of v) s += x * x
  const n = Math.sqrt(s) || 1
  return v.map((x) => x / n)
}

export function clampBox(b: BBox, w: number, h: number): BBox {
  let x = Math.max(0, b.x)
  let y = Math.max(0, b.y)
  let bw = Math.min(w - x, Math.max(1, b.w))
  let bh = Math.min(h - y, Math.max(1, b.h))
  return { x, y, w: bw, h: bh, score: b.score }
}

/** Hungarian (Kuhn–Munkres). Minimizes cost. Returns row → col (-1 if none). */
export function hungarian(cost: number[][]): number[] {
  const nRows = cost.length
  if (!nRows) return []
  const nCols = cost[0]?.length ?? 0
  if (!nCols) return Array(nRows).fill(-1)

  const n = Math.max(nRows, nCols)
  const BIG = 1e6
  const a: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i < nRows && j < nCols ? cost[i][j] : BIG)),
  )

  const u = Array(n + 1).fill(0)
  const v = Array(n + 1).fill(0)
  const p = Array(n + 1).fill(0)
  const way = Array(n + 1).fill(0)

  for (let i = 1; i <= n; i++) {
    p[0] = i
    let j0 = 0
    const minv = Array(n + 1).fill(Infinity)
    const used = Array(n + 1).fill(false)
    do {
      used[j0] = true
      const i0 = p[j0]
      let delta = Infinity
      let j1 = 0
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue
        const cur = a[i0 - 1][j - 1] - u[i0] - v[j]
        if (cur < minv[j]) {
          minv[j] = cur
          way[j] = j0
        }
        if (minv[j] < delta) {
          delta = minv[j]
          j1 = j
        }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j]] += delta
          v[j] -= delta
        } else {
          minv[j] -= delta
        }
      }
      j0 = j1
    } while (p[j0] !== 0)

    do {
      const j1 = way[j0]
      p[j0] = p[j1]
      j0 = j1
    } while (j0 !== 0)
  }

  const assignment = Array(nRows).fill(-1)
  for (let j = 1; j <= n; j++) {
    if (p[j] === 0) continue
    const row = p[j] - 1
    const col = j - 1
    if (row < nRows && col < nCols && cost[row][col] < BIG / 2) assignment[row] = col
  }
  return assignment
}
