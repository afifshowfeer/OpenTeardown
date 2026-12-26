/** The exported model without a browser: its glTF tree as three.js objects (extras as userData), and its meshes' vertices. */
import { readFileSync } from 'node:fs'
import { Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three'

export interface GltfNode {
  name: string
  mesh?: number
  children?: number[]
  extras?: Record<string, any>
  translation?: [number, number, number]
  rotation?: [number, number, number, number]
  scale?: [number, number, number]
}
export interface Gltf {
  scenes: { nodes: number[] }[]
  nodes: GltfNode[]
  meshes: { name: string; extras?: { targetNames?: string[] }; primitives: { indices?: number; attributes: Record<string, number>; targets?: unknown[] }[] }[]
  accessors: { count: number; bufferView: number; byteOffset?: number; componentType: number }[]
  bufferViews: { byteOffset?: number; byteStride?: number }[]
}

export const packDir = new URL('../../', import.meta.url)

export function readGlb(name: string) {
  const buffer = readFileSync(new URL(name, packDir))
  if (buffer.toString('utf8', 0, 4) !== 'glTF') throw new Error(`${name} is not a glb`)
  const jsonLength = buffer.readUInt32LE(12)
  const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength)) as Gltf
  return { gltf, bin: buffer.subarray(20 + jsonLength + 8) }
}

/** The scene's tree; each mesh node an empty Mesh, so its transforms and rigs are the browser's. */
export function sceneOf(gltf: Gltf) {
  const make = (i: number): Object3D => {
    const n = gltf.nodes[i]
    const o = n.mesh === undefined ? new Object3D() : new Mesh(undefined, new MeshStandardMaterial())
    o.name = n.name
    o.userData = structuredClone(n.extras ?? {})
    if (n.translation) o.position.fromArray(n.translation)
    if (n.rotation) o.quaternion.fromArray(n.rotation)
    if (n.scale) o.scale.fromArray(n.scale)
    for (const c of n.children ?? []) o.add(make(c))
    return o
  }
  const root = new Object3D()
  for (const i of gltf.scenes[0].nodes) root.add(make(i))
  root.updateMatrixWorld(true)
  return root
}

/** A node's own vertices, in its axes. */
export function verticesOf({ gltf, bin }: ReturnType<typeof readGlb>, name: string) {
  const out: Vector3[] = []
  for (const p of gltf.meshes[gltf.nodes.find((n) => n.name === name)!.mesh!].primitives) {
    const a = gltf.accessors[p.attributes.POSITION], view = gltf.bufferViews[a.bufferView]
    if (a.componentType !== 5126) throw new Error(`${name}: positions are not floats`)
    const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = view.byteStride ?? 12
    for (let k = 0; k < a.count; k++) out.push(new Vector3(...[0, 4, 8].map((b) => bin.readFloatLE(start + k * stride + b)) as [number, number, number]))
  }
  return out
}

/** A node's triangles, three vertices each, in its axes. */
export function trianglesOf(file: ReturnType<typeof readGlb>, name: string) {
  const { gltf, bin } = file, out: Vector3[] = []
  for (const p of gltf.meshes[gltf.nodes.find((n) => n.name === name)!.mesh!].primitives) {
    const read = (i: number, size: number) => {
      const a = gltf.accessors[i], view = gltf.bufferViews[a.bufferView]
      return { ...a, start: (view.byteOffset ?? 0) + (a.byteOffset ?? 0), stride: view.byteStride ?? size }
    }
    const pos = read(p.attributes.POSITION, 12)
    if (pos.componentType !== 5126) throw new Error(`${name}: positions are not floats`)
    const at = (k: number) => new Vector3(...[0, 4, 8].map((b) => bin.readFloatLE(pos.start + k * pos.stride + b)) as [number, number, number])
    const wide = gltf.accessors[p.indices!].componentType === 5125
    const idx = read(p.indices!, wide ? 4 : 2)
    for (let k = 0; k < idx.count; k++) out.push(at(wide ? bin.readUInt32LE(idx.start + k * 4) : bin.readUInt16LE(idx.start + k * 2)))
  }
  return out
}
