import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { worldAssets } from './worldAssets.ts'
import { serviceWorker } from './pwa.ts'
import { devReports } from './devReports.ts'

/** The test drive's world; WORLD_EXPORT serves a trial build of it from another folder instead. */
const world = process.env.WORLD_EXPORT ?? fileURLToPath(new URL('../../models/vehicles/aster-a1/world/export', import.meta.url))
/** Where phone reports and bug recordings sent back to the dev server are written (devReports.ts). */
const docs = fileURLToPath(new URL('../../models/vehicles/aster-a1/docs', import.meta.url))
/** The truck's reports go to its own pack's docs (task 12). */
const titanDocs = fileURLToPath(new URL('../../models/vehicles/titan/docs', import.meta.url))

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  // Relative asset paths, so the built site works from any folder (GitHub Pages serves it from /<repo>/).
  base: './',
  // The test drive's island, fetched only when that view opens (see worldAssets.ts).
  plugins: [react(), serviceWorker(), worldAssets({ 'worlds/aster-a1': world }), devReports(docs, { titan: titanDocs })],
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
