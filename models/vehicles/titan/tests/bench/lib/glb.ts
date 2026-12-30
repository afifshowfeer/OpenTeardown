/**
 * Reads the triangles of model.glb's meshes in the truck frame (Node only): for blender/exportContacts.ts,
 * which samples the drawn parts' surfaces into the chassis's contact points, and for the test that every felt point lies on a
 * drawn part (drawn = felt). glTF 2.0 as blender/build.py leaves it: Draco-compressed (or not yet), float positions, any index
 * width, node transforms as TRS or matrices. Not for the physics step.
 */

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

/** The decoder of the site's compressed models (scripts/compress-model.mjs); it has no types of its own. */
const draco = await createRequire(import.meta.url)('draco3dgltf').createDecoderModule()

interface Node { name?: string; mesh?: number; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; matrix?: number[] }
interface Accessor { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string }
interface BufferView { byteOffset?: number; byteLength: number; byteStride?: number }
export interface Primitive {
  attributes: Record<string, number>
  indices?: number
  mode?: number
  extensions?: { KHR_draco_mesh_compression?: { bufferView: number; attributes: Record<string, number> } }
}
interface Buffers { accessors: Accessor[]; bufferViews: BufferView[] }
interface Gltf extends Buffers {
  nodes: Node[]
  scenes: { nodes: number[] }[]
  meshes: { name?: string; primitives: Primitive[] }[]
}

/** A primitive's points (x, y, z each) and its triangles' corners among them, compressed or plain. `bin` is the file's binary part. */
export function pointsOf(json: Buffers, bin: Buffer, p: Primitive): { positions: Float32Array; indices: Uint32Array } {
  const compressed = p.extensions?.KHR_draco_mesh_compression
  if (compressed) {
    const { byteOffset = 0, byteLength } = json.bufferViews[compressed.bufferView]
    return decode(bin.subarray(byteOffset, byteOffset + byteLength), compressed.attributes.POSITION)
  }
  const at = (a: Accessor) => {
    const view = json.bufferViews[a.bufferView!]
    return { start: (view.byteOffset ?? 0) + (a.byteOffset ?? 0), stride: view.byteStride ?? 12 }
  }
  const a = json.accessors[p.attributes.POSITION]
  if (a.componentType !== 5126 || a.type !== 'VEC3') throw new Error('positions must be float VEC3')
  const { start, stride } = at(a)
  const positions = new Float32Array(a.count * 3)
  for (let k = 0; k < a.count; k++) for (let c = 0; c < 3; c++) positions[3 * k + c] = bin.readFloatLE(start + k * stride + 4 * c)
  if (p.indices === undefined) return { positions, indices: Uint32Array.from({ length: a.count }, (_, k) => k) }
  const i = json.accessors[p.indices], from = at(i).start
  const indices = new Uint32Array(i.count)
  for (let k = 0; k < i.count; k++) {
    indices[k] = i.componentType === 5125 ? bin.readUInt32LE(from + 4 * k) : i.componentType === 5123 ? bin.readUInt16LE(from + 2 * k) : bin.readUInt8(from + k)
  }
  return { positions, indices }
}

function decode(bytes: Buffer, position: number) {
  const decoder = new draco.Decoder(), buffer = new draco.DecoderBuffer(), mesh = new draco.Mesh()
  try {
    buffer.Init(new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), bytes.byteLength)
    const status = decoder.DecodeBufferToMesh(buffer, mesh)
    if (!status.ok()) throw new Error(status.error_msg())
    /** Copies `count` four-byte numbers out of the decoder's memory. */
    const copy = <T>(count: number, fill: (at: number, bytes: number) => void, make: (memory: ArrayBuffer, at: number, count: number) => T): T => {
      const at = draco._malloc(count * 4)
      fill(at, count * 4)
      const out = make(draco.HEAPF32.buffer, at, count)
      draco._free(at)
      return out
    }
    const attribute = decoder.GetAttributeByUniqueId(mesh, position)
    return {
      positions: copy(mesh.num_points() * 3, (at, size) => decoder.GetAttributeDataArrayForAllPoints(mesh, attribute, draco.DT_FLOAT32, size, at),
        (memory, at, count) => new Float32Array(memory, at, count).slice()),
      indices: copy(mesh.num_faces() * 3, (at, size) => decoder.GetTrianglesUInt32Array(mesh, size, at),
        (memory, at, count) => new Uint32Array(memory, at, count).slice()),
    }
  } finally {
    for (const thing of [mesh, buffer, decoder]) draco.destroy(thing)
  }
}

/** One part's triangles, truck frame: 9 numbers a triangle (three corners). `group` is the moving body it rides on. */
export interface PartMesh {
  name: string
  /** The nearest ancestor that is a moving body: Frame, Axle_N, Beam_L / Beam_R (or the root). */
  body: string
  triangles: Float64Array
}

type Mat = Float64Array

function compose(n: Node): Mat {
  const m = new Float64Array(16)
  if (n.matrix) {
    m.set(n.matrix)
    return m
  }
  const [tx, ty, tz] = n.translation ?? [0, 0, 0]
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1]
  const [sx, sy, sz] = n.scale ?? [1, 1, 1]
  // Column-major, as glTF.
  m[0] = (1 - 2 * (y * y + z * z)) * sx; m[1] = 2 * (x * y + z * w) * sx; m[2] = 2 * (x * z - y * w) * sx
  m[4] = 2 * (x * y - z * w) * sy; m[5] = (1 - 2 * (x * x + z * z)) * sy; m[6] = 2 * (y * z + x * w) * sy
  m[8] = 2 * (x * z + y * w) * sz; m[9] = 2 * (y * z - x * w) * sz; m[10] = (1 - 2 * (x * x + y * y)) * sz
  m[12] = tx; m[13] = ty; m[14] = tz; m[15] = 1
  return m
}

function mul(a: Mat, b: Mat): Mat {
  const o = new Float64Array(16)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]
    o[c * 4 + r] = s
  }
  return o
}

const BODIES = /^(Frame|Axle_\d|Beam_[LR])$/

/** Every mesh part of the model with its triangles in the truck frame, the model at rest. */
export function readParts(path: string): PartMesh[] {
  const buf = readFileSync(path)
  if (buf.toString('utf8', 0, 4) !== 'glTF') throw new Error(`${path} is not a glb`)
  const jsonLength = buf.readUInt32LE(12)
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLength)) as Gltf
  const bin = buf.subarray(20 + jsonLength + 8)
  const parts: PartMesh[] = []
  const visit = (index: number, parent: Mat, body: string) => {
    const n = json.nodes[index]
    const world = mul(parent, compose(n))
    const name = n.name ?? `node${index}`
    const here = BODIES.test(name) ? name : body
    if (n.mesh !== undefined) {
      const tris: number[] = []
      for (const p of json.meshes[n.mesh].primitives) {
        if ((p.mode ?? 4) !== 4) continue
        const { positions: pos, indices: idx } = pointsOf(json, bin, p)
        for (let k = 0; k < idx.length; k++) {
          const v = idx[k] * 3
          const x = pos[v], y = pos[v + 1], z = pos[v + 2]
          tris.push(world[0] * x + world[4] * y + world[8] * z + world[12], world[1] * x + world[5] * y + world[9] * z + world[13], world[2] * x + world[6] * y + world[10] * z + world[14])
        }
      }
      parts.push({ name, body: here, triangles: Float64Array.from(tris) })
    }
    for (const c of n.children ?? []) visit(c, world, here)
  }
  const identity = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  for (const r of json.scenes[0].nodes) visit(r, identity, 'root')
  return parts
}

/** Distance from (px, py, pz) to the nearest of a mesh's triangles, m. */
export function distanceToMesh(t: Float64Array, px: number, py: number, pz: number): number {
  let best = Infinity
  for (let k = 0; k < t.length; k += 9) {
    const d = pointTriangle(px, py, pz, t[k], t[k + 1], t[k + 2], t[k + 3], t[k + 4], t[k + 5], t[k + 6], t[k + 7], t[k + 8])
    if (d < best) best = d
  }
  return Math.sqrt(best)
}

/** Squared distance from p to triangle abc (Ericson, Real-Time Collision Detection 5.1.5). */
function pointTriangle(px: number, py: number, pz: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) {
  const abx = bx - ax, aby = by - ay, abz = bz - az
  const acx = cx - ax, acy = cy - ay, acz = cz - az
  const apx = px - ax, apy = py - ay, apz = pz - az
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz
  const sq = (x: number, y: number, z: number) => x * x + y * y + z * z
  if (d1 <= 0 && d2 <= 0) return sq(apx, apy, apz)
  const bpx = px - bx, bpy = py - by, bpz = pz - bz
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz
  if (d3 >= 0 && d4 <= d3) return sq(bpx, bpy, bpz)
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3)
    return sq(apx - v * abx, apy - v * aby, apz - v * abz)
  }
  const cpx = px - cx, cpy = py - cy, cpz = pz - cz
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz
  if (d6 >= 0 && d5 <= d6) return sq(cpx, cpy, cpz)
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6)
    return sq(apx - w * acx, apy - w * acy, apz - w * acz)
  }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6))
    // Closest is b + w (c − b).
    return sq(bpx - w * (cx - bx), bpy - w * (cy - by), bpz - w * (cz - bz))
  }
  const denom = 1 / (va + vb + vc)
  const v = vb * denom, w = vc * denom
  return sq(apx - abx * v - acx * w, apy - aby * v - acy * w, apz - abz * v - acz * w)
}
