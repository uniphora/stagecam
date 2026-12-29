import { getBodyReid } from './bodyReid'
import { getFaceSession, getLandmarker } from './faceEmbed'
import { getYolo, preloadYolo } from './yolo'

export type ModelLoadProgress = {
  phase: 'yolo' | 'face' | 'reid' | 'done'
  message: string
  /** 0–1 within the current download, or null when initializing. */
  fraction: number | null
}

let warmPromise: Promise<void> | null = null

/**
 * Load detector + face + ReID once, with progress for the large YOLO download.
 * Safe to call repeatedly; concurrent callers share the same promise.
 */
export function ensureModels(
  onProgress?: (p: ModelLoadProgress) => void,
): Promise<void> {
  if (!warmPromise) {
    warmPromise = (async () => {
      onProgress?.({
        phase: 'yolo',
        message: 'Downloading detector…',
        fraction: 0,
      })
      await preloadYolo((loaded, total) => {
        if (total > 0) {
          onProgress?.({
            phase: 'yolo',
            message: 'Downloading detector…',
            fraction: loaded / total,
          })
        } else {
          onProgress?.({
            phase: 'yolo',
            message: 'Downloading detector…',
            fraction: null,
          })
        }
      })
      onProgress?.({
        phase: 'yolo',
        message: 'Initializing detector…',
        fraction: null,
      })
      await getYolo()

      onProgress?.({
        phase: 'face',
        message: 'Loading face models…',
        fraction: null,
      })
      await Promise.all([getFaceSession(), getLandmarker()])

      onProgress?.({
        phase: 'reid',
        message: 'Loading ReID model…',
        fraction: null,
      })
      await getBodyReid()

      onProgress?.({
        phase: 'done',
        message: 'Models ready',
        fraction: 1,
      })
    })().catch((err) => {
      warmPromise = null
      throw err
    })
  }
  return warmPromise
}
