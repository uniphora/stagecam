import { clampBox, type BBox } from './math'
import { createSessionFromSource, fetchModelBytes, ort } from './ort'

const MODEL = `${import.meta.env.BASE_URL}models/yolo11m.onnx`
const INPUT = 640
const PERSON_CLS = 0

let sessionPromise: Promise<ort.InferenceSession> | null = null
let bytesPromise: Promise<Uint8Array> | null = null

/** Download YOLO weights (with progress). Idempotent. */
export function preloadYolo(
  onProgress?: (loaded: number, total: number) => void,
): Promise<Uint8Array> {
  if (!bytesPromise) {
    bytesPromise = fetchModelBytes(MODEL, onProgress).catch((err) => {
      bytesPromise = null
      throw err
    })
  } else if (onProgress) {
    // Already cached / in flight — report complete so UI can advance
    void bytesPromise.then((b) => onProgress(b.byteLength, b.byteLength))
  }
  return bytesPromise
}

export async function getYolo(): Promise<ort.InferenceSession> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const bytes = await preloadYolo()
      const { session } = await createSessionFromSource(bytes, MODEL)
      return session
    })().catch((err) => {
      sessionPromise = null
      throw err
    })
  }
  return sessionPromise
}

function letterbox(
  source: HTMLCanvasElement,
  size: number,
): { canvas: HTMLCanvasElement; gain: number; padX: number; padY: number } {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#114'
  ctx.fillRect(0, 0, size, size)
  const gain = Math.min(size / source.width, size / source.height)
  const nw = source.width * gain
  const nh = source.height * gain
  const padX = (size - nw) / 2
  const padY = (size - nh) / 2
  ctx.drawImage(source, padX, padY, nw, nh)
  return { canvas, gain, padX, padY }
}

function toTensor(canvas: HTMLCanvasElement): ort.Tensor {
  const { width, height } = canvas
  const ctx = canvas.getContext('2d')!
  const { data } = ctx.getImageData(0, 0, width, height)
  const floats = new Float32Array(3 * width * height)
  const plane = width * height
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    floats[p] = data[i] / 255
    floats[p + plane] = data[i + 1] / 255
    floats[p + 2 * plane] = data[i + 2] / 255
  }
  return new ort.Tensor('float32', floats, [1, 3, height, width])
}

function nms(boxes: BBox[], iouThresh = 0.45): BBox[] {
  const sorted = [...boxes].sort((a, b) => b.score - a.score)
  const keep: BBox[] = []
  for (const b of sorted) {
    if (
      keep.every((k) => {
        const x1 = Math.max(k.x, b.x)
        const y1 = Math.max(k.y, b.y)
        const x2 = Math.min(k.x + k.w, b.x + b.w)
        const y2 = Math.min(k.y + k.h, b.y + b.h)
        const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1)
        const union = k.w * k.h + b.w * b.h - inter
        return union <= 0 || inter / union < iouThresh
      })
    ) {
      keep.push(b)
    }
  }
  return keep
}

/**
 * Detect persons. Boxes are in source-canvas pixel space.
 */
export async function detectPersons(
  source: HTMLCanvasElement,
  opts?: { conf?: number; maxDet?: number },
): Promise<BBox[]> {
  const session = await getYolo()
  const conf = opts?.conf ?? 0.25
  const maxDet = opts?.maxDet ?? 20
  const { canvas, gain, padX, padY } = letterbox(source, INPUT)
  const inputName = session.inputNames[0]
  const outputName = session.outputNames[0]
  const out = await session.run({ [inputName]: toTensor(canvas) })
  const tensor = out[outputName]
  const data = tensor.data as Float32Array
  const dims = tensor.dims
  // Ultralytics: [1, 84, 8400] → transpose to [8400, 84]
  const channels = dims[1]
  const anchors = dims[2]
  const boxes: BBox[] = []
  for (let i = 0; i < anchors; i++) {
    let bestCls = 0
    let bestScore = -Infinity
    for (let c = 4; c < channels; c++) {
      const s = data[c * anchors + i]
      if (s > bestScore) {
        bestScore = s
        bestCls = c - 4
      }
    }
    if (bestCls !== PERSON_CLS || bestScore < conf) continue
    const cx = data[i]
    const cy = data[1 * anchors + i]
    const w = data[2 * anchors + i]
    const h = data[3 * anchors + i]
    const x1 = (cx - w / 2 - padX) / gain
    const y1 = (cy - h / 2 - padY) / gain
    const bw = w / gain
    const bh = h / gain
    boxes.push(
      clampBox({ x: x1, y: y1, w: bw, h: bh, score: bestScore }, source.width, source.height),
    )
  }
  return nms(boxes).slice(0, maxDet)
}
