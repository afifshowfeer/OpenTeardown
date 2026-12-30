import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { frameStep } from '@openteardown/core/frame-step'
import {
  AgXToneMapping, BackSide, BoxGeometry, CanvasTexture, Color, DataTexture, DataUtils, DirectionalLight, FrontSide, Group, HalfFloatType,
  HemisphereLight, LinearFilter, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, PMREMGenerator, PointLight, RepeatWrapping,
  RGBAFormat, Scene, SpotLight, SRGBColorSpace, type Material, type Side as FaceSide, type Texture, type WebGLRenderer,
} from 'three'
import { BEAM_CONE as CONE, beamPicture, dippedBeam, mainBeam } from '../sim/beams.ts'
import { lampOnBench, useLights } from '../sim/lightStore.ts'
import type { Circuit, LampOutput, Side } from '../sim/lights.ts'
import { lampLook } from './pose/lamps.ts'

/**
 * The lights view's place (docs/CAR_REVAMP.md 8.6): a garage with a plain wall 10 m ahead of the headlamps, marked in
 * heights as one is for setting them. Each headlamp throws its own beam on it, and the other lamps tint what is near
 * them. With the garage's own lights off, only the car lights it.
 */

/** The room, m: half its width, the wall behind the car, the wall ahead (10 m from the lamps), the ceiling. */
const ROOM = { side: 4.6, back: -6.2, front: 11.98, top: 3.4 }
/** Where the headlamps are, between the dipped and main lenses of each side. */
const LAMP = { x: 0.664, y: 0.6185, z: 2.0 }
/** The spot lights' strength, in the garage's light. */
const BEAM = 620
const PICTURE = 512

/** The garage's lights switched on, and off. */
const LIT = { sky: 1.5, lamp: 1.9, mirror: 0.55, strip: 1.6 }
const DARK = { sky: 0.16, lamp: 0.1, mirror: 0.05, strip: 0.03 }

type Throw = 'dipped' | 'main' | 'both'

function beamTexture(beam: (h: number, v: number) => number) {
  const picture = beamPicture(beam, CONE, PICTURE)
  const data = new Uint16Array(PICTURE * PICTURE * 4)
  const one = DataUtils.toHalfFloat(1)
  for (let i = 0; i < picture.length; i++) {
    const v = DataUtils.toHalfFloat(picture[i])
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v
    data[i * 4 + 3] = one
  }
  const t = new DataTexture(data, PICTURE, PICTURE, RGBAFormat, HalfFloatType)
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  return t
}

/** The wall ahead: pale paint, a line every half metre of height, and the marks the headlamps are set by. */
function wallTexture() {
  const c = document.createElement('canvas')
  const scale = 200
  c.width = ROOM.side * 2 * scale
  c.height = ROOM.top * scale
  const g = c.getContext('2d')!
  const y = (m: number) => c.height - m * scale
  g.fillStyle = '#c9ccd0'
  g.fillRect(0, 0, c.width, c.height)
  g.font = '600 26px sans-serif'
  g.textBaseline = 'middle'
  const line = (m: number, width: number, colour: string, from = 0, to = c.width) => {
    g.fillStyle = colour
    g.fillRect(from, y(m) - width / 2, to - from, width)
  }
  for (let m = 0.1; m < ROOM.top; m += 0.1) line(m, 2, '#a8adb4', 0, 34)
  for (let m = 0.5; m < ROOM.top; m += 0.5) {
    line(m, 2, '#a3a8af')
    g.fillStyle = '#4b525b'
    for (const x of [44, c.width - 120]) g.fillText(`${m.toFixed(1)} m`, x, y(m) - 17)
  }
  // The lamps' own height, and where their light should end: 1% lower for every metre ahead, so 10 cm at 10 m.
  line(LAMP.y, 5, '#2f6fb0')
  line(LAMP.y - 0.1, 5, '#b0402f')
  for (const side of [-1, 1]) {
    const x = c.width / 2 + side * LAMP.x * scale
    g.fillStyle = '#4b525b'
    g.fillRect(x - 1.5, y(1.25), 3, y(0.3) - y(1.25))
  }
  g.font = '600 20px sans-serif'
  g.fillStyle = '#2f6fb0'
  g.fillText('lamp height', c.width / 2 + 2.3 * scale, y(LAMP.y) - 16)
  g.fillStyle = '#b0402f'
  g.fillText('dipped beam ends: 10 cm lower', c.width / 2 + 2.3 * scale, y(LAMP.y - 0.1) + 18)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** Concrete: a little uneven, so the light across it has something to catch. */
function floorTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const image = g.createImageData(256, 256)
  for (let i = 0; i < 256 * 256; i++) {
    const v = 118 + Math.random() * 16 + 7 * Math.sin((i % 256) / 40.74) * Math.cos(Math.floor(i / 256) / 40.74)
    image.data.set([v, v * 1.01, v * 1.03, 255], i * 4)
  }
  g.putImageData(image, 0, 0)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.wrapS = t.wrapT = RepeatWrapping
  t.repeat.set(5, 10)
  t.anisotropy = 8
  return t
}

const SIDES = [['left', 1], ['right', -1]] as const

/** The garage, its lights and the car's, made once and only dimmed afterwards: adding a light would rebuild every shader. */
function build() {
  const group = new Group()
  group.name = 'Light_Garage'
  const gone: { dispose: () => void }[] = []
  const keep = <T extends { dispose: () => void }>(x: T) => {
    gone.push(x)
    return x
  }
  const add = (mesh: Mesh) => {
    mesh.raycast = () => {}
    keep(mesh.geometry)
    keep(mesh.material as Material)
    group.add(mesh)
    return mesh
  }
  const depth = ROOM.front - ROOM.back
  const middle = (ROOM.front + ROOM.back) / 2
  // The walls are drawn from inside only, so a camera that backs out through one still sees in.
  const walls = add(new Mesh(new BoxGeometry(ROOM.side * 2, ROOM.top, depth), new MeshStandardMaterial({ color: '#8d939b', roughness: 0.92, side: BackSide })))
  walls.position.set(0, ROOM.top / 2, middle)
  const floor = add(new Mesh(new PlaneGeometry(ROOM.side * 2, depth), new MeshStandardMaterial({ map: keep(floorTexture()), roughness: 0.55 })))
  floor.rotation.x = -Math.PI / 2
  floor.position.set(0, 0.002, middle)
  const wall = add(new Mesh(new PlaneGeometry(ROOM.side * 2, ROOM.top), new MeshStandardMaterial({ map: keep(wallTexture()), roughness: 0.95 })))
  wall.rotation.y = Math.PI
  wall.position.set(0, ROOM.top / 2, ROOM.front - 0.01)
  // What the "Beam on the wall" look frames: the part of it the beams light.
  const lit = add(new Mesh(new PlaneGeometry(6.2, 2.1), new MeshBasicMaterial()))
  lit.name = 'Garage_Wall'
  lit.position.set(0, 1.05, ROOM.front)
  lit.visible = false
  const glow = new MeshBasicMaterial()
  for (const z of [-2.6, 2.4, 7.4]) {
    const strip = add(new Mesh(new BoxGeometry(0.16, 0.05, 2.6), glow))
    strip.position.set(0, ROOM.top - 0.06, z)
  }

  const sky = new HemisphereLight('#e6eefb', '#6d7178')
  const lamp = new DirectionalLight('#f3f7ff')
  lamp.position.set(1.2, 6, 1.5)
  group.add(sky, lamp)

  // One real beam for each headlamp.
  const pictures: Record<Throw, Texture> = {
    dipped: keep(beamTexture(dippedBeam)),
    main: keep(beamTexture(mainBeam)),
    both: keep(beamTexture((h, v) => dippedBeam(h, v) + mainBeam(h, v))),
  }
  const beams = SIDES.map(([side, sign]) => {
    const spot = new SpotLight(new Color(0.95, 0.97, 1), 0, 40, (CONE * Math.PI) / 180, 0.15, 2)
    spot.map = pictures.dipped
    spot.position.set(sign * LAMP.x, LAMP.y, LAMP.z)
    spot.target.position.set(sign * LAMP.x, LAMP.y, LAMP.z + 10)
    // A card on a stand, held in front of the lamp.
    const card = add(new Mesh(new BoxGeometry(0.44, 0.3, 0.012), new MeshStandardMaterial({ color: '#2a2d31', roughness: 0.9 })))
    card.position.set(sign * LAMP.x, LAMP.y + 0.005, LAMP.z + 0.26)
    const stand = add(new Mesh(new BoxGeometry(0.025, LAMP.y - 0.14, 0.025), new MeshStandardMaterial({ color: '#2a2d31', roughness: 0.6 })))
    stand.position.set(sign * LAMP.x, (LAMP.y - 0.14) / 2, LAMP.z + 0.27)
    group.add(spot, spot.target)
    return { side: side as Side, spot, card, stand }
  })

  // What the other lamps throw on the floor and walls near them: a light at each corner, and one in the cabin.
  const near = (x: number, y: number, z: number, reach: number) => {
    const p = new PointLight('#ffffff', 0, reach, 2)
    p.position.set(x, y, z)
    group.add(p)
    return p
  }
  const corners = SIDES.map(([side, sign]) => ({ side: side as Side, front: near(sign * 0.75, 0.72, 2.45, 6), rear: near(sign * 0.72, 0.8, -2.45, 7) }))
  const cabin = near(0, 1.28, -0.1, 2.6)
  return { group, glow, sky, lamp, beams, pictures, corners, cabin, dispose: () => gone.forEach((x) => x.dispose()) }
}

/** The room for the car's paint to mirror: grey, with strip lights along it. */
function roomMirror(gl: WebGLRenderer) {
  const room = new Scene()
  const box = new BoxGeometry(1, 1, 1)
  const made: Material[] = []
  const put = (colour: string, bright: number, at: [number, number, number], size: [number, number, number], side: FaceSide = FrontSide) => {
    const m = new MeshBasicMaterial({ color: new Color(colour).multiplyScalar(bright), side })
    made.push(m)
    const mesh = new Mesh(box, m)
    mesh.position.set(...at)
    mesh.scale.set(...size)
    room.add(mesh)
  }
  put('#5a6068', 1, [0, 1.2, 0], [9.2, 3.8, 18], BackSide)
  put('#4a4d52', 0.8, [0, -0.6, 0], [9, 0.05, 18])
  for (const x of [-1.6, 1.6]) put('#ffffff', 5, [x, 2.9, 0], [0.5, 0.05, 14])
  const pmrem = new PMREMGenerator(gl)
  const target = pmrem.fromScene(room, 0.02)
  pmrem.dispose()
  box.dispose()
  made.forEach((m) => m.dispose())
  return target
}

type Parts = readonly (readonly [Circuit, number])[]
const FRONT: Record<Side, Parts> = { left: [['LitBladeL', 1.6], ['LitTurnL', 0.4]], right: [['LitBladeR', 1.6], ['LitTurnR', 0.4]] }
const BOTH: Parts = [['LitTail', 0.3], ['LitBrake', 2], ['LitReverse', 2.4], ['LitPlate', 0.06]]
// The one fog lamp is on the right.
const REAR: Record<Side, Parts> = { left: [['LitTurnL', 2.2], ...BOTH], right: [['LitTurnR', 2.2], ['LitFog', 1.4], ...BOTH] }

const sum = new Color()
/** The light of several circuits together, into a point light. */
function shine(light: PointLight, out: LampOutput, parts: Parts, dead: Circuit | null) {
  sum.setRGB(0, 0, 0)
  for (const [c, power] of parts) {
    if (c === dead) continue
    const k = out[c] * power
    const { colour } = lampLook(c, out)
    sum.r += colour.r * k
    sum.g += colour.g * k
    sum.b += colour.b * k
  }
  const most = Math.max(sum.r, sum.g, sum.b)
  light.intensity = most
  if (most > 0) light.color.copy(sum).multiplyScalar(1 / most)
}

export default function LightGarage() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const garage = useMemo(build, [])
  const dim = useMemo(() => ({ ...DARK, ready: false }), [])

  useEffect(() => {
    gl.toneMapping = AgXToneMapping
    gl.toneMappingExposure = 1
    scene.background = new Color('#07090c')
    const mirror = roomMirror(gl)
    scene.environment = mirror.texture
    const before = scene.environmentIntensity
    return () => {
      scene.environmentIntensity = before
      mirror.dispose()
    }
  }, [gl, scene])
  useEffect(() => () => garage.dispose(), [garage])

  useFrame((_, delta) => {
    const { night, covered, failed } = useLights.getState()
    const out = lampOnBench()
    // The garage's own lights fade rather than snap.
    const to = night ? DARK : LIT
    const k = dim.ready ? 1 - Math.exp(-5 * frameStep(delta)) : 1
    dim.ready = true
    for (const key of ['sky', 'lamp', 'mirror', 'strip'] as const) dim[key] += (to[key] - dim[key]) * k
    garage.sky.intensity = dim.sky
    garage.lamp.intensity = dim.lamp
    scene.environmentIntensity = dim.mirror
    garage.glow.color.setRGB(0.93 * dim.strip, 0.96 * dim.strip, dim.strip)
    for (const { side, spot, card, stand } of garage.beams) {
      const hidden = covered[side]
      card.visible = stand.visible = hidden
      spot.map = garage.pictures[out.LitDipped && out.LitMain ? 'both' : out.LitMain ? 'main' : 'dipped']
      spot.intensity = hidden ? 0 : BEAM * Math.max(out.LitDipped, out.LitMain)
    }
    for (const c of garage.corners) {
      shine(c.front, out, FRONT[c.side], null)
      shine(c.rear, out, REAR[c.side], failed === c.side ? (c.side === 'left' ? 'LitTurnL' : 'LitTurnR') : null)
    }
    garage.cabin.intensity = out.LitCabin * 3.2
    garage.cabin.color.copy(lampLook('LitCabin', out).colour)
  })

  return <primitive object={garage.group} />
}
