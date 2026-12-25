import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { create } from 'zustand'
import {
  BufferAttribute, BufferGeometry, Color, Group, LineBasicMaterial, LineSegments, Points, PointsMaterial,
} from 'three'
import { currentGround, pageSim, useTestDrive } from '../sim/testDriveStore.ts'
import { HULL } from '../sim/vehicle.ts'
import type { Solid } from '@openteardown/drive/world/ground.ts'

/**
 * The collision overlay (task 10, phase 0, step 5): every solid the car can meet drawn as a wireframe over the island,
 * coloured by kind, and the car's contact points as dots, lit while they touch. F9 turns it on and off; `?debug=collision`
 * in the address starts with it on. Nothing is made until it is first shown.
 *
 * Colours: trunks and posts (cylinders) green, the short ones the bumper's lower edge meets light green; boxes (buildings,
 * signs, boards) orange; boulders (ellipsoids) yellow; walls, barriers and railings (polylines) red; cones and light props
 * (movables) cyan. Dots: wheels blue, body outline white, the hull's points (what meets solids) magenta; lit yellow when
 * touching.
 *
 * The solids are read from the terrain's own list, never through `solidsNear` (whose answer the car's physics keeps).
 */

export const useDebugView = create<{ collision: boolean; toggle: () => void }>((set) => ({
  collision: typeof location !== 'undefined' && new URLSearchParams(location.search).get('debug') === 'collision',
  toggle: () => set((s) => ({ collision: !s.collision })),
}))

export const KIND_COLOURS = {
  cylinder: 0x3fcf5a, low: 0xa8f0a0, box: 0xff9a2e, ellipsoid: 0xffe23a, wall: 0xff3030, hull: 0xd060ff, movable: 0x30e0ff,
}

const RING = 12

/** Build axes (x east, y north, z up) to the island's glTF axes. */
function put(out: number[], x: number, y: number, z: number) {
  out.push(x, z, -y)
}

function ring(out: number[], cx: number, cy: number, z: number, rx: number, ry: number, yaw = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  for (let k = 0; k < RING; k++) {
    const a0 = (k / RING) * 2 * Math.PI, a1 = ((k + 1) / RING) * 2 * Math.PI
    const x0 = rx * Math.cos(a0), y0 = ry * Math.sin(a0), x1 = rx * Math.cos(a1), y1 = ry * Math.sin(a1)
    put(out, cx + c * x0 - s * y0, cy + s * x0 + c * y0, z)
    put(out, cx + c * x1 - s * y1, cy + s * x1 + c * y1, z)
  }
}

/** The 12 edges of a box given its 8 corners (bottom four, then top four, each round in order). */
function boxEdges(out: number[], corners: [number, number, number][]) {
  for (let k = 0; k < 4; k++) {
    const a = corners[k], b = corners[(k + 1) % 4], c = corners[k + 4], d = corners[((k + 1) % 4) + 4]
    put(out, ...a); put(out, ...b)
    put(out, ...c); put(out, ...d)
    put(out, ...a); put(out, ...c)
  }
}

/** Line segments for each kind of solid. */
export function solidLines(solids: readonly Solid[]): Record<string, number[]> {
  const out: Record<string, number[]> = { cylinder: [], low: [], box: [], ellipsoid: [], wall: [], hull: [] }
  for (const s of solids) {
    if (s.shape === 'cylinder') {
      const o = s.low ? out.low : out.cylinder
      ring(o, s.x, s.y, s.z0, s.radius, s.radius)
      ring(o, s.x, s.y, s.z1, s.radius, s.radius)
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * 2 * Math.PI
        put(o, s.x + s.radius * Math.cos(a), s.y + s.radius * Math.sin(a), s.z0)
        put(o, s.x + s.radius * Math.cos(a), s.y + s.radius * Math.sin(a), s.z1)
      }
    } else if (s.shape === 'box') {
      const [bx, by, bz] = s.centre, [sx, sy, sz] = s.size
      const c = Math.cos(s.yaw), n = Math.sin(s.yaw)
      const corner = (u: number, v: number, w: number): [number, number, number] => [bx + c * u * sx / 2 - n * v * sy / 2, by + n * u * sx / 2 + c * v * sy / 2, bz + w * sz / 2]
      boxEdges(out.box, [corner(-1, -1, -1), corner(1, -1, -1), corner(1, 1, -1), corner(-1, 1, -1), corner(-1, -1, 1), corner(1, -1, 1), corner(1, 1, 1), corner(-1, 1, 1)])
    } else if (s.shape === 'ellipsoid') {
      const [ex, ey, ez] = s.centre, [a, b, c] = s.radii
      ring(out.ellipsoid, ex, ey, ez, a, b, s.yaw)
      for (const t of [-0.6, 0.6]) ring(out.ellipsoid, ex, ey, ez + t * c, a * Math.sqrt(1 - t * t), b * Math.sqrt(1 - t * t), s.yaw)
      // Two upright rings.
      const cy = Math.cos(s.yaw), sy = Math.sin(s.yaw)
      for (const [ux, uy, r] of [[cy, sy, a], [-sy, cy, b]] as const) {
        for (let k = 0; k < RING; k++) {
          const a0 = (k / RING) * 2 * Math.PI, a1 = ((k + 1) / RING) * 2 * Math.PI
          put(out.ellipsoid, ex + ux * r * Math.cos(a0), ey + uy * r * Math.cos(a0), ez + c * Math.sin(a0))
          put(out.ellipsoid, ex + ux * r * Math.cos(a1), ey + uy * r * Math.cos(a1), ez + c * Math.sin(a1))
        }
      }
    } else if (s.shape === 'hull') {
      // Bottom and top outlines, and an upright at each corner.
      const n = s.points.length
      for (let i = 0; i < n; i++) {
        const [x0, y0] = s.points[i], [x1, y1] = s.points[(i + 1) % n]
        put(out.hull, x0, y0, s.z0); put(out.hull, x1, y1, s.z0)
        put(out.hull, x0, y0, s.z1); put(out.hull, x1, y1, s.z1)
        put(out.hull, x0, y0, s.z0); put(out.hull, x0, y0, s.z1)
      }
    } else {
      const half = s.thickness / 2
      for (let i = 0; i + 1 < s.points.length; i++) {
        const [x0, y0, z0] = s.points[i], [x1, y1, z1] = s.points[i + 1]
        const l = Math.hypot(x1 - x0, y1 - y0) || 1
        const nx = (-(y1 - y0) / l) * half, ny = ((x1 - x0) / l) * half
        boxEdges(out.wall, [
          [x0 - nx, y0 - ny, z0], [x1 - nx, y1 - ny, z1], [x1 + nx, y1 + ny, z1], [x0 + nx, y0 + ny, z0],
          [x0 - nx, y0 - ny, z0 + s.height], [x1 - nx, y1 - ny, z1 + s.height], [x1 + nx, y1 + ny, z1 + s.height], [x0 + nx, y0 + ny, z0 + s.height],
        ])
      }
    }
  }
  return out
}

export default function CollisionOverlay({ island }: { island: Group }) {
  const on = useDebugView((s) => s.collision)
  const ready = useTestDrive((s) => s.world.state === 'ready')
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'F9') {
        e.preventDefault()
        useDebugView.getState().toggle()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  // Made only once switched on: making three.js objects at all moves the ids every later object and material gets, and
  // three.js breaks ties in its drawing order by them, so the picture would change by a leaf's pixel here and there.
  const dots = useRef<Points | null>(null)

  useEffect(() => {
    if (!on || !ready) return
    const ground = currentGround() as { solids?: Solid[]; movables?: { x: number; y: number; z: number; height: number }[] } | null
    if (!ground?.solids) return
    const group = new Group()
    group.name = 'CollisionOverlay'
    const made: { dispose(): void }[] = []
    const lines = solidLines(ground.solids)
    for (const [kind, pts] of Object.entries(lines)) {
      if (!pts.length) continue
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3))
      const material = new LineBasicMaterial({ color: KIND_COLOURS[kind as keyof typeof KIND_COLOURS], depthTest: true, transparent: true, opacity: 0.9 })
      const l = new LineSegments(geometry, material)
      l.name = `Collision_${kind}`
      l.frustumCulled = false
      group.add(l)
      made.push(geometry, material)
    }
    const mv: number[] = []
    for (const m of ground.movables ?? []) {
      put(mv, m.x, m.y, m.z); put(mv, m.x, m.y, m.z + m.height)
      put(mv, m.x - 0.2, m.y, m.z + 0.05); put(mv, m.x + 0.2, m.y, m.z + 0.05)
      put(mv, m.x, m.y - 0.2, m.z + 0.05); put(mv, m.x, m.y + 0.2, m.z + 0.05)
    }
    if (mv.length) {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(mv), 3))
      const material = new LineBasicMaterial({ color: KIND_COLOURS.movable })
      const l = new LineSegments(geometry, material)
      l.frustumCulled = false
      group.add(l)
      made.push(geometry, material)
    }
    // The car's dots: wheels, body outline, hull. Rebuilt in place each frame.
    const geometry = new BufferGeometry()
    const material = new PointsMaterial({ size: 6, sizeAttenuation: false, vertexColors: true, depthTest: false, transparent: true })
    const p = new Points(geometry, material)
    p.name = 'ContactPoints'
    p.renderOrder = 10
    p.frustumCulled = false
    made.push(geometry, material)
    group.add(p)
    dots.current = p
    island.add(group)
    return () => {
      dots.current = null
      island.remove(group)
      for (const m of made) m.dispose()
    }
  }, [on, ready, island])

  useFrame(() => {
    const d = dots.current
    if (!on || !d) return
    // The contact dots need the simulation's insides: shown with the physics on the page (`?physics=main`).
    const sim = pageSim()
    if (!sim) return
    const v = sim.vehicle
    const pts = v.points
    const n = 4 + pts.length + HULL.length
    let pos = d.geometry.getAttribute('position') as BufferAttribute | undefined
    if (!pos || pos.count !== n) {
      pos = new BufferAttribute(new Float32Array(3 * n), 3)
      d.geometry.setAttribute('position', pos)
      d.geometry.setAttribute('color', new BufferAttribute(new Float32Array(3 * n), 3))
    }
    const col = d.geometry.getAttribute('color') as BufferAttribute
    const R = v.R, p = v.pos, cg = v.cg
    const f = sim.frame
    let k = 0
    const set = (x: number, y: number, z: number, c: Color) => {
      pos!.setXYZ(k, x, z, -y)
      col.setXYZ(k, c.r, c.g, c.b)
      k++
    }
    for (let i = 0; i < 4; i++) set(f.contact[3 * i], f.contact[3 * i + 1], f.contact[3 * i + 2], f.load[i] > 0 ? LIT : WHEEL)
    const at = (q: readonly number[], c: Color) => {
      const bx = q[0] - cg[0], by = q[1] - cg[1], bz = q[2] - cg[2]
      set(p[0] + R[0] * bx + R[1] * by + R[2] * bz, p[1] + R[3] * bx + R[4] * by + R[5] * bz, p[2] + R[6] * bx + R[7] * by + R[8] * bz, c)
    }
    for (let j = 0; j < pts.length; j++) at(pts[j].point, v.underbodyLoad[j] > 0 ? LIT : BODY)
    for (const h of HULL) at(h, f.solidForce > 0 ? LIT : HULL_COLOUR)
    pos.needsUpdate = true
    col.needsUpdate = true
  })
  return null
}

const LIT = new Color(0xfff020)
const WHEEL = new Color(0x3080ff)
const BODY = new Color(0xffffff)
const HULL_COLOUR = new Color(0xff40ff)
