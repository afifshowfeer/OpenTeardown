// Draco-compresses the world's glb files (world step 7), with task 1's pipeline (gltf-transform + draco3dgltf,
// as scripts/compress-model.mjs). Node names, transforms and extras are kept.
//
//   node models/vehicles/aster-a1/world/bake_compress.mjs jobs.json report.json
//
// jobs.json: {"jobs": [{"path": "...glb", "bits": {"POSITION": 16, ...}, "volume": "mesh" | {"min": [...], "max": [...]},
//              "exact": true}]}
// Each file is compressed in place. With "exact", every decoded position is checked to be one of the original
// positions and the other way round (terrain chunks are written in whole quantisation units, so Draco must give
// them back unchanged). With "count", the report has each mesh's vertices as they are decoded (Draco splits some). The report lists sizes before and after, and the check's result.
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions'
import draco3d from 'draco3dgltf'

const [jobsPath, reportPath] = process.argv.slice(2)
if (!jobsPath || !reportPath) throw new Error('Usage: node bake_compress.mjs jobs.json report.json')
const { jobs } = JSON.parse(readFileSync(jobsPath, 'utf8'))

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(),
  'draco3d.decoder': await draco3d.createDecoderModule(),
})

function positionKeys(document) {
  const keys = []
  for (const mesh of document.getRoot().listMeshes()) {
    mesh.listPrimitives().forEach((prim, p) => {
      const a = prim.getAttribute('POSITION').getArray()
      const set = new Set()
      for (let i = 0; i < a.length; i += 3) set.add(`${a[i]},${a[i + 1]},${a[i + 2]}`)
      keys.push({ name: `${mesh.getName()}#${p}`, set })
    })
  }
  return keys
}

const report = []
for (const job of jobs) {
  const before = statSync(job.path).size
  const document = await io.read(job.path)
  const original = job.exact ? positionKeys(document) : null
  document.createExtension(KHRDracoMeshCompression).setRequired(true).setEncoderOptions({
    method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER,
    quantizationBits: job.bits,
    quantizationVolume: job.volume ?? 'mesh',
  })
  await io.write(job.path, document)
  const entry = { path: job.path, before, after: statSync(job.path).size }
  if (original) {
    const decoded = positionKeys(await io.read(job.path))
    let missing = 0, extra = 0
    decoded.forEach((d, k) => {
      for (const key of d.set) if (!original[k].set.has(key)) extra++
      for (const key of original[k].set) if (!d.set.has(key)) missing++
    })
    entry.exact = { primitives: decoded.length, extra, missing }
  }
  if (job.count) {
    entry.vertices = Object.fromEntries((await io.read(job.path)).getRoot().listMeshes()
      .map((m) => [m.getName(), m.listPrimitives()[0].getAttribute('POSITION').getCount()]))
  }
  report.push(entry)
}
writeFileSync(reportPath, JSON.stringify(report, null, 1))
console.log(`compressed ${report.length} files: ${(report.reduce((s, r) => s + r.before, 0) / 1e6).toFixed(1)} MB -> ` +
  `${(report.reduce((s, r) => s + r.after, 0) / 1e6).toFixed(1)} MB`)
