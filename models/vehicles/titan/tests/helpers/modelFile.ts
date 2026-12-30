/** The exported model without a browser: its glTF tree as three.js objects (extras as userData), and its meshes' vertices. */
import { readFileSync } from 'node:fs'
import { Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three'
import { pointsOf, type Primitive } from '../bench/lib/glb.ts'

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
  meshes: { name: string; extras?: { targetNames?: string[] }; primitives: (Primitive & { targets?: unknown[] })[] }[]
  accessors: { count: number; bufferView?: number; byteOffset?: number; componentType: number; type: string }[]
  bufferViews: { byteOffset?: number; byteLength: number; byteStride?: number }[]
  extensionsUsed?: string[]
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

const primitivesOf = ({ gltf, bin }: ReturnType<typeof readGlb>, name: string) =>
  gltf.meshes[gltf.nodes.find((n) => n.name === name)!.mesh!].primitives.map((p) => pointsOf(gltf, bin, p))

/** A node's own vertices, in its axes. */
export function verticesOf(file: ReturnType<typeof readGlb>, name: string) {
  return primitivesOf(file, name).flatMap(({ positions }) => Array.from({ length: positions.length / 3 }, (_, k) => new Vector3().fromArray(positions, 3 * k)))
}

/** A node's triangles, three vertices each, in its axes. */
export function trianglesOf(file: ReturnType<typeof readGlb>, name: string) {
  return primitivesOf(file, name).flatMap(({ positions, indices }) => Array.from(indices, (k) => new Vector3().fromArray(positions, 3 * k)))
}
