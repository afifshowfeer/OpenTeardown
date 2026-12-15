// Draco-compresses a model pack's model.glb in place. Node names, transforms and extras are kept, which the
// parts list and the working views rely on. Run it after rebuilding a model:
//   npm run compress-model -- models/vehicles/aster-a1/model.glb
import { statSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions'
import draco3d from 'draco3dgltf'

const path = process.argv[2]
if (!path) throw new Error('Usage: npm run compress-model -- <model.glb>')

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(),
  'draco3d.decoder': await draco3d.createDecoderModule(),
})
const before = statSync(path).size
const document = await io.read(path)
if (document.getRoot().listExtensionsUsed().some((e) => e.extensionName === 'KHR_draco_mesh_compression')) {
  console.log(`${path} is already compressed.`)
} else {
  document.createExtension(KHRDracoMeshCompression).setRequired(true).setEncoderOptions({
    method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER,
    quantizationBits: { POSITION: 14, NORMAL: 10 },
  })
  await io.write(path, document)
  console.log(`${path}: ${(before / 1e6).toFixed(1)} MB -> ${(statSync(path).size / 1e6).toFixed(1)} MB`)
}
