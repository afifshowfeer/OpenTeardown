import { Color, CurvePath, InstancedMesh, LineCurve3, Mesh, MeshStandardMaterial, Object3D, SphereGeometry, TubeGeometry, Vector3 } from 'three'

export interface Pipe<T> {
  data: T
  path: CurvePath<Vector3>
  length: number
  /** Index of this pipe's first bead in the instanced mesh, and how many it has. */
  first: number
  count: number
  /** The fluid inside the pipe, coloured by whoever draws it. */
  fluid: MeshStandardMaterial
}

const dummy = new Object3D()

/**
 * Fluid drawn inside pipes: a core along each pipe, and beads that move with the fluid.
 * Built from polylines in model coordinates; add `group` to the scene.
 */
export class FluidPipes<T> {
  pipes: Pipe<T>[] = []
  cores: Mesh[]
  beads: InstancedMesh

  constructor(pipes: { data: T; points: number[][] }[], options: { core: number; bead: number; spacing: number; colour: Color }) {
    let total = 0
    for (const { data, points } of pipes) {
      const path = new CurvePath<Vector3>()
      const vectors = points.map((p) => new Vector3(...p))
      for (let i = 1; i < vectors.length; i++) path.add(new LineCurve3(vectors[i - 1], vectors[i]))
      const length = path.getLength()
      const count = Math.max(2, Math.floor(length / options.spacing))
      this.pipes.push({
        data, path, length, first: total, count,
        fluid: new MeshStandardMaterial({ color: options.colour, emissive: options.colour, emissiveIntensity: 0.4, roughness: 0.3 }),
      })
      total += count
    }
    this.cores = this.pipes.map((pipe) => {
      const mesh = new Mesh(new TubeGeometry(pipe.path, Math.ceil(pipe.length * 120), options.core, 8, false), pipe.fluid)
      mesh.raycast = () => {}
      return mesh
    })
    this.beads = new InstancedMesh(
      new SphereGeometry(options.bead, 10, 8),
      new MeshStandardMaterial({ color: '#ffffff', emissive: '#ffe9b8', emissiveIntensity: 0.6, roughness: 0.4 }),
      total,
    )
    this.beads.raycast = () => {}
    this.beads.frustumCulled = false
  }

  /** Places a pipe's beads, evenly spaced, shifted along it by `shift` metres (the fluid's travel). */
  place(pipe: Pipe<T>, shift: number) {
    const offset = ((shift % pipe.length) + pipe.length) % pipe.length
    for (let k = 0; k < pipe.count; k++) {
      pipe.path.getPointAt((((k * pipe.length) / pipe.count + offset) % pipe.length) / pipe.length, dummy.position)
      dummy.updateMatrix()
      this.beads.setMatrixAt(pipe.first + k, dummy.matrix)
    }
    this.beads.instanceMatrix.needsUpdate = true
  }

  /** Hides a pipe's beads (when nothing flows that way), until it is placed again. */
  hide(pipe: Pipe<T>) {
    dummy.position.set(0, 0, 0)
    dummy.scale.setScalar(0)
    dummy.updateMatrix()
    for (let k = 0; k < pipe.count; k++) this.beads.setMatrixAt(pipe.first + k, dummy.matrix)
    dummy.scale.setScalar(1)
    this.beads.instanceMatrix.needsUpdate = true
  }

  /** Colours one pipe's beads (they are white until a pipe is tinted). */
  tint(pipe: Pipe<T>, colour: Color) {
    for (let k = 0; k < pipe.count; k++) this.beads.setColorAt(pipe.first + k, colour)
    if (this.beads.instanceColor) this.beads.instanceColor.needsUpdate = true
  }

  dispose() {
    for (const mesh of this.cores) mesh.geometry.dispose()
    for (const pipe of this.pipes) pipe.fluid.dispose()
    this.beads.dispose()
  }
}
