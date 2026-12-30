// Draco-compresses a model pack's .glb files in place. Node names, transforms, extras and shape keys are kept, which the
// parts list and the working views rely on; no vertex ends more than 0.2 mm from where it was. Run it after rebuilding a model
// (the Titan's blender/build.py does so itself):
//   npm run compress-model -- models/vehicles/aster-a1/model.glb
import { statSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions'
import draco3d from 'draco3dgltf'

/** Positions are stored in steps, so many to the length of the longest part: a step is a quarter of a millimetre at most. */
const STEP = 0.00025
const LEAST_BITS = 14

const paths = process.argv.slice(2)
if (!paths.length) throw new Error('Usage: npm run compress-model -- <model.glb> [<insides.glb> ...]')

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(),
  'draco3d.decoder': await draco3d.createDecoderModule(),
})
for (const path of paths) {
  const before = statSync(path).size
  const document = await io.read(path)
  if (document.getRoot().listExtensionsUsed().some((e) => e.extensionName === 'KHR_draco_mesh_compression')) {
    console.log(`${path} is already compressed.`)
    continue
  }
  const lengths = document.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives()).map((primitive) => {
    const position = primitive.getAttribute('POSITION'), low = position.getMin([]), high = position.getMax([])
    return Math.max(...low.map((v, i) => high[i] - v))
  })
  const bits = Math.max(LEAST_BITS, Math.ceil(Math.log2(Math.max(...lengths) / STEP)))
  document.createExtension(KHRDracoMeshCompression).setRequired(true).setEncoderOptions({
    method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER,
    quantizationBits: { POSITION: bits, NORMAL: 10 },
  })
  await io.write(path, document)
  console.log(`${path}: ${(before / 1e6).toFixed(1)} MB -> ${(statSync(path).size / 1e6).toFixed(1)} MB, positions in ${bits} bits`)
}
