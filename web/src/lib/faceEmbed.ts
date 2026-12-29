import { FilesetResolver, FaceLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision'
import { l2Normalize, type BBox } from './math'
import { createSession, ort } from './ort'

const FACE_MODEL = `${import.meta.env.BASE_URL}models/mobilefacenet.onnx`
const SIZE = 112

let landmarkerPromise: Promise<FaceLandmarker | null> | null = null
let faceSessionPromise: Promise<ort.InferenceSession> | null = null

export async function getLandmarker(): Promise<FaceLandmarker | null> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      try {
        const vision = await FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/wasm',
        )
        return FaceLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
            delegate: 'GPU',
          },
          runningMode: 'IMAGE',
          numFaces: 10,
          minFaceDetectionConfidence: 0.35,
          minFacePresenceConfidence: 0.35,
          minTrackingConfidence: 0.35,
        })
      } catch (err) {
        console.warn('FaceLandmarker unavailable', err)
        return null
      }
    })()
  }
  return landmarkerPromise
}

export async function getFaceSession(): Promise<ort.InferenceSession> {
  if (!faceSessionPromise) {
    faceSessionPromise = createSession(FACE_MODEL).then((r) => r.session)
  }
  return faceSessionPromise
}

export type FaceHit = {
  box: BBox
  kps: { x: number; y: number }[]
  score: number
}

function landmarksToKps(
  lm: NormalizedLandmark[],
  w: number,
  h: number,
): { x: number; y: number }[] {
  const idxs = [33, 263, 1, 61, 291]
  return idxs.map((i) => ({ x: lm[i].x * w, y: lm[i].y * h }))
}

export async function detectFaces(canvas: HTMLCanvasElement): Promise<FaceHit[]> {
  const lm = await getLandmarker()
  if (!lm) return []
  const result = lm.detect(canvas)
  const faces: FaceHit[] = []
  for (const pts of result.faceLandmarks ?? []) {
    let minX = 1
    let minY = 1
    let maxX = 0
    let maxY = 0
    for (const p of pts) {
      minX = Math.min(minX, p.x)
      minY = Math.min(minY, p.y)
      maxX = Math.max(maxX, p.x)
      maxY = Math.max(maxY, p.y)
    }
    faces.push({
      box: {
        x: minX * canvas.width,
        y: minY * canvas.height,
        w: (maxX - minX) * canvas.width,
        h: (maxY - minY) * canvas.height,
        score: 1,
      },
      kps: landmarksToKps(pts, canvas.width, canvas.height),
      score: 1,
    })
  }
  return faces
}

function alignFace(source: HTMLCanvasElement, kps: { x: number; y: number }[]): HTMLCanvasElement {
  const dst = [
    { x: 38.3, y: 51.7 },
    { x: 73.5, y: 51.5 },
    { x: 56.0, y: 71.7 },
    { x: 41.5, y: 92.4 },
    { x: 70.7, y: 92.2 },
  ]
  const sdx = kps[1].x - kps[0].x
  const sdy = kps[1].y - kps[0].y
  const srcDist = Math.hypot(sdx, sdy) || 1
  const dstDist = Math.hypot(dst[1].x - dst[0].x, dst[1].y - dst[0].y)
  const scale = dstDist / srcDist
  const angle = Math.atan2(sdy, sdx) - Math.atan2(dst[1].y - dst[0].y, dst[1].x - dst[0].x)
  const cos = Math.cos(-angle) * scale
  const sin = Math.sin(-angle) * scale
  const cx = (kps[0].x + kps[1].x) / 2
  const cy = (kps[0].y + kps[1].y) / 2
  const dcx = (dst[0].x + dst[1].x) / 2
  const dcy = (dst[0].y + dst[1].y) / 2
  const tx = dcx - (cos * cx - sin * cy)
  const ty = dcy - (sin * cx + cos * cy)

  const out = document.createElement('canvas')
  out.width = SIZE
  out.height = SIZE
  const ctx = out.getContext('2d')!
  ctx.setTransform(cos, sin, -sin, cos, tx, ty)
  ctx.drawImage(source, 0, 0)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  return out
}

function toNhwcTensor(canvas: HTMLCanvasElement): ort.Tensor {
  const ctx = canvas.getContext('2d')!
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE)
  const floats = new Float32Array(SIZE * SIZE * 3)
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
    floats[j] = (data[i] - 127.5) / 128
    floats[j + 1] = (data[i + 1] - 127.5) / 128
    floats[j + 2] = (data[i + 2] - 127.5) / 128
  }
  return new ort.Tensor('float32', floats, [1, SIZE, SIZE, 3])
}

export async function embedAlignedFace(aligned: HTMLCanvasElement): Promise<number[]> {
  const session = await getFaceSession()
  const feeds: Record<string, ort.Tensor> = {
    [session.inputNames[0]]: toNhwcTensor(aligned),
  }
  if (session.inputNames.length > 1) {
    feeds[session.inputNames[1]] = new ort.Tensor('bool', [false], [])
  }
  const out = await session.run(feeds)
  return l2Normalize(Array.from(out[session.outputNames[0]].data as Float32Array))
}

export async function embedFaceFromHit(
  source: HTMLCanvasElement,
  hit: FaceHit,
): Promise<number[] | null> {
  try {
    return await embedAlignedFace(alignFace(source, hit.kps))
  } catch (err) {
    console.warn('face embed failed', err)
    return null
  }
}

export function faceQuality(hit: FaceHit): number {
  const [le, re, nose] = hit.kps
  const mid = (le.x + re.x) / 2
  const eyeW = Math.abs(re.x - le.x) || 1
  const offset = Math.abs(nose.x - mid) / eyeW
  const frontal = Math.max(0, 1 - offset * 2.2)
  const sizeScore = Math.min(1, (hit.box.w * hit.box.h) / (36 * 36))
  return frontal * 0.7 + sizeScore * 0.3
}

/**
 * Unique face→person assignment: each face goes to at most one person
 * (smallest containing box). Prefer faces in the upper 55% of the person box.
 */
export function assignFacesToPersons(
  faces: FaceHit[],
  persons: BBox[],
): (FaceHit | null)[] {
  type Cand = { fi: number; pi: number; area: number; inHead: boolean }
  const cands: Cand[] = []
  faces.forEach((f, fi) => {
    const cx = f.box.x + f.box.w / 2
    const cy = f.box.y + f.box.h / 2
    persons.forEach((p, pi) => {
      if (cx < p.x || cy < p.y || cx > p.x + p.w || cy > p.y + p.h) return
      const inHead = cy <= p.y + p.h * 0.55
      cands.push({ fi, pi, area: p.w * p.h, inHead })
    })
  })
  cands.sort((a, b) => {
    if (a.inHead !== b.inHead) return a.inHead ? -1 : 1
    return a.area - b.area
  })

  const out: (FaceHit | null)[] = persons.map(() => null)
  const usedFace = new Set<number>()
  const usedPerson = new Set<number>()
  for (const c of cands) {
    if (usedFace.has(c.fi) || usedPerson.has(c.pi)) continue
    usedFace.add(c.fi)
    usedPerson.add(c.pi)
    out[c.pi] = faces[c.fi]
  }
  return out
}
