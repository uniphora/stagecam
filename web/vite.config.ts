import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// GitHub Pages project sites need a non-root base, e.g. /stagecam/
const base = process.env.VITE_BASE ?? '/'

export default defineConfig({
  base,
  plugins: [react()],
  resolve: {
    // Load ORT builds that expect wasm from wasmPaths instead of bundling 30MB+ .wasm
    conditions: ['onnxruntime-web-use-extern-wasm', 'import', 'module', 'browser', 'default'],
  },
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('onnxruntime-web')) return 'ort'
          if (id.includes('mediabunny')) return 'mediabunny'
        },
      },
    },
  },
})
