// Makes the world's textures KTX2 (Basis Universal): they stay compressed on the graphics chip, a quarter of the
// memory or less. The encoder is WebAssembly from npm (ktx2-encoder), so a fresh checkout can build.
//
//   node models/vehicles/aster-a1/world/bake_textures.mjs jobs.json report.json
//
// jobs.json: {"jobs": {"out": export folder, "cache": folder,
//   "textures": [{"name", "source": raw file, "kind", "file": "textures/x.ktx2"}]}}
// A raw file is the width and height (uint32), then RGBA8 rows from the top. Each texture is written whole and, under
// textures/half/, at half size (small ones, 256 or less, the same). Encoded files are kept in the cache by content.
// kind: "colour", "cutout" (colour, its alpha a cut-out), "normal", "data", or a layer of the ground, its alpha a map
// of its own: "layer_colour" (height), "layer_normal" (roughness).
//
// ETC1S at its highest quality for every kind. Measured on the ground textures (2026-12-19): colour 36 dB at 230 KB;
// normals 28 dB at 275 KB against UASTC's 37 dB at 1330 KB, with no difference to be seen on rough ground; x and y
// in separate channels gained nothing.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, join } from 'node:path'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'

/** Change when the settings below change, so cached files are made again. */
const RECIPE = 'etc1s-255-2-v1'
const SMALL = 256
const COLOUR = new Set(['colour', 'cutout', 'layer_colour'])

function readRaw(path) {
  const b = readFileSync(path)
  return { width: b.readUInt32LE(0), height: b.readUInt32LE(4), data: new Uint8Array(b.subarray(8)) }
}

/** Half size by averaging each 2 x 2, in linear light for colour; a cut-out's colour is weighted by its alpha. */
function halve({ width, height, data }, kind) {
  const w = width >> 1, h = height >> 1
  const out = new Uint8Array(w * h * 4)
  const colour = COLOUR.has(kind)
  const toLinear = Float64Array.from({ length: 256 }, (_, i) => (colour ? (i / 255) ** 2.2 : i / 255))
  const back = (v) => Math.round((colour ? v ** (1 / 2.2) : v) * 255)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = [0, 4, width * 4, width * 4 + 4].map((d) => (y * 2 * width + x * 2) * 4 + d)
      const weight = at.map((i) => (kind === 'cutout' ? data[i + 3] + 1 : 1))
      const sum = weight[0] + weight[1] + weight[2] + weight[3]
      const o = (y * w + x) * 4
      for (let c = 0; c < 3; c++) out[o + c] = back(at.reduce((s, i, k) => s + toLinear[data[i + c]] * weight[k], 0) / sum)
      out[o + 3] = Math.round(at.reduce((s, i) => s + data[i + 3], 0) / 4)
    }
  }
  return { width: w, height: h, data: out }
}

async function encode(image, kind) {
  const { encodeToKTX2 } = await import('ktx2-encoder')
  const colour = COLOUR.has(kind)
  return encodeToKTX2(image.data, {
    isUASTC: false, qualityLevel: 255, compressionLevel: 2, isKTX2File: true, generateMipmap: true,
    isPerceptual: colour, isSetKTX2SRGBTransferFunc: colour, isNormalMap: kind === 'normal' || kind === 'layer_normal',
    imageDecoder: async () => image,
  })
}

if (isMainThread) {
  const [jobsPath, reportPath] = process.argv.slice(2)
  if (!jobsPath || !reportPath) throw new Error('Usage: node bake_textures.mjs jobs.json report.json')
  const { out, cache, textures } = JSON.parse(readFileSync(jobsPath, 'utf8')).jobs
  mkdirSync(cache, { recursive: true })
  mkdirSync(join(out, 'textures', 'half'), { recursive: true })
  const queue = textures.flatMap((t) => [{ ...t, half: false }, { ...t, half: true }])
  const report = { count: textures.length, bytes: 0, half_bytes: 0, gpu_mb: 0, gpu_half_mb: 0, encoded: 0 }
  const workers = Math.min(queue.length, Math.max(1, availableParallelism() - 2), 12)
  await Promise.all(Array.from({ length: workers }, () => new Promise((resolve, reject) => {
    // The encoder prints a page for every image: not passed on.
    const worker = new Worker(new URL(import.meta.url), { workerData: { out, cache }, stdout: true })
    const next = () => { const job = queue.shift(); if (job) worker.postMessage(job); else worker.terminate().then(resolve) }
    worker.on('message', (r) => {
      report[r.half ? 'half_bytes' : 'bytes'] += r.bytes
      // 4 x 4 blocks of 16 bytes (BC7, ASTC, ETC2 with alpha), mipmaps included.
      report[r.half ? 'gpu_half_mb' : 'gpu_mb'] += (r.width * r.height * 4) / 3 / 1e6
      if (r.encoded) report.encoded++
      next()
    })
    worker.on('error', reject)
    next()
  })))
  writeFileSync(reportPath, JSON.stringify(report))
  console.log(`${report.count} textures (${report.encoded} files encoded, the rest from the cache)`)
} else {
  const { out, cache } = workerData
  parentPort.on('message', async (job) => {
    const source = readRaw(job.source)
    const image = job.half && Math.max(source.width, source.height) > SMALL ? halve(source, job.kind) : source
    if (image.width % 4 || image.height % 4) throw new Error(`${job.name}: ${image.width} x ${image.height} is not a multiple of 4`)
    const key = createHash('sha256').update(`${RECIPE}:${job.kind}:${image.width}x${image.height}:`).update(image.data).digest('hex')
    const kept = join(cache, `${key}.ktx2`)
    const encoded = !existsSync(kept)
    if (encoded) writeFileSync(kept, await encode(image, job.kind))
    const bytes = readFileSync(kept)
    const file = join(out, job.half ? job.file.replace('textures/', 'textures/half/') : job.file)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, bytes)
    parentPort.postMessage({ half: job.half, bytes: bytes.length, width: image.width, height: image.height, encoded })
  })
}
