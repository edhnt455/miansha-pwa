import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
const root = dirname(fileURLToPath(import.meta.url))
export default defineConfig({
  root,
  plugins: [vue()],
  build: { outDir: resolve(root, 'dist'), emptyOutDir: true },
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:45321', '/ws': { target: 'ws://127.0.0.1:45321', ws: true }, '/media': 'http://127.0.0.1:45321' } },
})
