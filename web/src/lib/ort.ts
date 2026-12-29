import * as ort from 'onnxruntime-web/webgpu'

/**
 * Load ORT wasm/jsep from the matching npm CDN so WebGPU + WASM backends
 * initialize reliably under Vite (no dedicated worker).
 */
ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/'
ort.env.wasm.numThreads = 1
ort.env.wasm.simd = true
ort.env.logLevel = 'warning'

let webgpuOk: boolean | null = null

export async function hasWebGpu(): Promise<boolean> {
  if (webgpuOk != null) return webgpuOk
  try {
    const gpu = (navigator as Navigator & { gpu?: GPU }).gpu
    if (!gpu) {
      webgpuOk = false
      return false
    }
    const adapter = await gpu.requestAdapter()
    webgpuOk = Boolean(adapter)
  } catch {
    webgpuOk = false
  }
  return webgpuOk
}

export async function createSession(
  modelUrl: string,
  opts?: { preferWebGpu?: boolean },
): Promise<{ session: ort.InferenceSession; ep: 'webgpu' | 'wasm' }> {
  return createSessionFromSource(modelUrl, modelUrl, opts)
}

/** Build a session from a URL or already-fetched bytes (for download progress). */
export async function createSessionFromSource(
  source: string | ArrayBuffer | Uint8Array,
  label: string,
  opts?: { preferWebGpu?: boolean },
): Promise<{ session: ort.InferenceSession; ep: 'webgpu' | 'wasm' }> {
  const prefer = opts?.preferWebGpu !== false
  const tryGpu = prefer && (await hasWebGpu())
  const providers: Array<'webgpu' | 'wasm'> = tryGpu ? ['webgpu', 'wasm'] : ['wasm']
  const name = label.split('/').pop() ?? label

  let lastErr: unknown
  for (const ep of providers) {
    try {
      const session = await ort.InferenceSession.create(source as Uint8Array, {
        executionProviders: [ep],
        graphOptimizationLevel: 'all',
      })
      console.info(`[ort] ${name} → ${ep}`)
      return { session, ep }
    } catch (err) {
      lastErr = err
      console.warn(`ORT ${ep} failed for ${name}`, err)
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error(`Failed to load ${name}: ${String(lastErr)}`)
}

/** Fetch a model with optional byte progress (Content-Length when available). */
export async function fetchModelBytes(
  url: string,
  onProgress?: (loaded: number, total: number) => void,
): Promise<Uint8Array> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Failed to download model (${res.status})`)
  const total = Number(res.headers.get('content-length')) || 0
  if (!res.body || !onProgress) {
    const buf = new Uint8Array(await res.arrayBuffer())
    onProgress?.(buf.byteLength, total || buf.byteLength)
    return buf
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.byteLength
    onProgress(loaded, total)
  }
  const out = new Uint8Array(loaded)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.byteLength
  }
  return out
}

export { ort }
