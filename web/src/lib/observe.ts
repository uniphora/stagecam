import { embedBodies } from './bodyReid'
import { clothingSignature } from './clothing'
import {
  assignFacesToPersons,
  detectFaces,
  embedFaceFromHit,
  faceQuality,
} from './faceEmbed'
import type { Observation } from './identity'
import type { BBox } from './math'

export type ObserveOptions = {
  /** Skip per-person head-crop face retries (much faster during tracking). */
  light?: boolean
  /** Skip generating face thumbnail data-URLs. */
  skipThumbs?: boolean
  /** Body + clothing only — used on stable track frames for speed. */
  skipFace?: boolean
}

const cropScratch = document.createElement('canvas')

/** Detect faces + body ReID + clothing for person boxes on a canvas. */
export async function observeCanvas(
  canvas: HTMLCanvasElement,
  boxes: BBox[],
  opts: ObserveOptions = {},
): Promise<Observation[]> {
  if (!boxes.length) return []
  const light = Boolean(opts.light)
  const skipFace = Boolean(opts.skipFace)
  const skipThumbs = Boolean(opts.skipThumbs ?? (light || skipFace))
  const bodies = await embedBodies(canvas, boxes)

  if (skipFace) {
    return boxes.map((box, i) => ({
      box,
      body: bodies[i],
      clothing: clothingSignature(canvas, box),
      face: undefined,
      faceQuality: 0,
      faceThumb: undefined,
    }))
  }

  const faces = await detectFaces(canvas)
  const assigned = assignFacesToPersons(faces, boxes)
  const out: Observation[] = []
  for (let i = 0; i < boxes.length; i++) {
    let hit = assigned[i]
    // Fallback: run face landmarker on the head crop for distant stage faces
    if (!light && (!hit || faceQuality(hit) < 0.35)) {
      const p = boxes[i]
      const hx = Math.max(0, p.x + p.w * 0.15)
      const hy = Math.max(0, p.y)
      const hw = Math.max(8, p.w * 0.7)
      const hh = Math.max(8, p.h * 0.4)
      cropScratch.width = Math.max(64, Math.round(hw))
      cropScratch.height = Math.max(64, Math.round(hh))
      const ctx = cropScratch.getContext('2d')!
      ctx.drawImage(canvas, hx, hy, hw, hh, 0, 0, cropScratch.width, cropScratch.height)
      const local = await detectFaces(cropScratch)
      if (local[0]) {
        const scaleX = hw / cropScratch.width
        const scaleY = hh / cropScratch.height
        hit = {
          box: {
            x: hx + local[0].box.x * scaleX,
            y: hy + local[0].box.y * scaleY,
            w: local[0].box.w * scaleX,
            h: local[0].box.h * scaleY,
            score: 1,
          },
          kps: local[0].kps.map((p) => ({ x: hx + p.x * scaleX, y: hy + p.y * scaleY })),
          score: 1,
        }
      }
    }
    let face: number[] | undefined
    let fq = 0
    let faceThumb: string | undefined
    if (hit) {
      fq = faceQuality(hit)
      if (fq >= 0.28) {
        face = (await embedFaceFromHit(canvas, hit)) ?? undefined
      }
      if (!skipThumbs && fq >= 0.25) {
        faceThumb = cropFaceThumb(canvas, hit.box) ?? undefined
      }
    }
    out.push({
      box: boxes[i],
      body: bodies[i],
      clothing: clothingSignature(canvas, boxes[i]),
      face,
      faceQuality: fq,
      faceThumb,
    })
  }
  return out
}

/** Square-ish face thumbnail for UI avatars. */
function cropFaceThumb(canvas: HTMLCanvasElement, box: BBox): string | null {
  const pad = Math.max(box.w, box.h) * 0.35
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  const side = Math.max(box.w, box.h) + pad * 2
  let x = cx - side / 2
  let y = cy - side / 2
  let s = side
  x = Math.max(0, Math.min(canvas.width - 2, x))
  y = Math.max(0, Math.min(canvas.height - 2, y))
  s = Math.min(s, canvas.width - x, canvas.height - y)
  if (s < 8) return null
  const out = document.createElement('canvas')
  out.width = 96
  out.height = 96
  const ctx = out.getContext('2d')
  if (!ctx) return null
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(canvas, x, y, s, s, 0, 0, 96, 96)
  try {
    return out.toDataURL('image/jpeg', 0.85)
  } catch {
    return null
  }
}
