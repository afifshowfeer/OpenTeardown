import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { worldAssets } from './worldAssets.ts'
import { serviceWorker } from './pwa.ts'

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  // Relative asset paths, so the built site works from any folder (GitHub Pages serves it from /<repo>/).
  base: './',
  // The test drive's island, fetched only when that view opens (see worldAssets.ts).
  plugins: [react(), serviceWorker(), worldAssets({ 'worlds/aster-a1': fileURLToPath(new URL('../../models/vehicles/aster-a1/world/export', import.meta.url)) })],
  assetsInclude: ['**/*.glb'],
  server: { port: 5173, strictPort: true },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
    // three.js and React change far less often than the app, so browsers can keep them cached between releases.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 2 },
            { name: 'three', test: /node_modules[\\/]/, priority: 1 },
          ],
        },
      },
    },
  },
})
