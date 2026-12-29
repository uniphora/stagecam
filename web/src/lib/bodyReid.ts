import { l2Normalize, type BBox } from './math'
import { createSession, ort } from './ort'

const MODEL = `${import.meta.env.BASE_URL}models/osnet_ain_x1_0_msmt17.onnx`
const H = 256
const W = 128
const MEAN = [0.485, 0.456, 0.406]
const STD = [0.229, 0.224, 0.225]

let sessionPromise: Promise<ort.InferenceSession> | null = null

export async function getBodyReid(): Promise<ort.InferenceSession> {
  if (!sessionPromise) {
    sessionPromise = createSession(MODEL).then((r) => r.session)
  }
  return sessionPromise
}

function cropPerson(source: HTMLCanvasElement, box: BBox): Float32Array {
  const tmp = document.createElement('canvas')
  tmp.width = W
  tmp.height = H
  const ctx = tmp.getContext('2d')!
  ctx.drawImage(
    source,
    Math.max(0, box.x),
    Math.max(0, box.y),
    Math.max(1, box.w),
    Math.max(1, box.h),
    0,
    0,
    W,
    H,
  )
  const { data } = ctx.getImageData(0, 0, W, H)
  const out = new Float32Array(3 * W * H)
  const plane = W * H
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    out[p] = (data[i] / 255 - MEAN[0]) / STD[0]
    out[p + plane] = (data[i + 1] / 255 - MEAN[1]) / STD[1]
    out[p + 2 * plane] = (data[i + 2] / 255 - MEAN[2]) / STD[2]
  }
  return out
}

/** Embed one or more person crops → L2-normalized 512-d vectors. */
export async function embedBodies(
  source: HTMLCanvasElement,
  boxes: BBox[],
): Promise<number[][]> {
  if (!boxes.length) return []
  const session = await getBodyReid()
  const batch = boxes.length
  const floats = new Float32Array(batch * 3 * H * W)
  boxes.forEach((b, i) => {
    floats.set(cropPerson(source, b), i * 3 * H * W)
  })
  const inputName = session.inputNames[0]
  const outputName = session.outputNames[0]
  const tensor = new ort.Tensor('float32', floats, [batch, 3, H, W])
  const out = await session.run({ [inputName]: tensor })
  const data = out[outputName].data as Float32Array
  const dim = out[outputName].dims[1] as number
  const embs: number[][] = []
  for (let i = 0; i < batch; i++) {
    const slice = Array.from(data.subarray(i * dim, (i + 1) * dim))
    embs.push(l2Normalize(slice))
  }
  return embs
}
