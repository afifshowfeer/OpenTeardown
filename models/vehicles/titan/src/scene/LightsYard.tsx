import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { frameStep } from '@openteardown/core/frame-step'
import {
  AgXToneMapping, BoxGeometry, CanvasTexture, Color, DataTexture, DataUtils, DirectionalLight, Group, HalfFloatType, HemisphereLight, LinearFilter, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, PMREMGenerator, PointLight, RepeatWrapping, RGBAFormat, Scene, SpotLight, SRGBColorSpace, BackSide, type Material, type WebGLRenderer,
} from 'three'
import { BEAM_CONE, beamPicture, dippedBeam, mainBeam } from '../../../aster-a1/src/sim/beams.ts'
import { newLevels, truckLevels } from '../sim/lamps.ts'
import { lightsView } from '../sim/viewStores.ts'

/**
 * The Lights view's place: a yard with a wall 10 m ahead of the headlamps, marked in heights, as one is for setting them. The dipped
 * and main beams throw the car's beam pictures (aster-a1 src/sim/beams.ts) from the truck's own lamps; the driving, roof, fog
 * and work lamps have a plain cone each; what is left tints the ground near it. Every light is made once and only dimmed, as adding
 * one would rebuild the shaders.
 */

const LAMP = { x: 0.985, y: 1.33, z: 4.36 }
const WALL_Z = LAMP.z + 10
const ROOM = { side: 9, back: -13, top: 5.5 }
const LIT = { sky: 1.4, sun: 1.8, mirror: 0.55 }
const DARK = { sky: 0.3, sun: 0.22, mirror: 0.13 }
const WHITE = new Color(0.95, 0.97, 1), RED = new Color(1, 0.05, 0.03), AMBER = new Color(1, 0.42, 0.05)

function beamTexture(beam: (h: number, v: number) => number, size = 256) {
  const p = beamPicture(beam, BEAM_CONE, size)
  const data = new Uint16Array(size * size * 4), one = DataUtils.toHalfFloat(1)
  p.forEach((v, i) => {
    data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = DataUtils.toHalfFloat(v)
    data[4 * i + 3] = one
  })
  const t = new DataTexture(data, size, size, RGBAFormat, HalfFloatType)
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  return t
}

/** The wall: a line every half metre of height, the lamps' height and where the dipped beam should end. */
function wallTexture() {
  const c = document.createElement('canvas'), s = 110
  c.width = ROOM.side * 2 * s
  c.height = ROOM.top * s
  const g = c.getContext('2d')!
  g.fillStyle = '#c4c7cb'
  g.fillRect(0, 0, c.width, c.height)
  const y = (m: number) => c.height - m * s
  g.font = '600 20px sans-serif'
  for (let m = 0.5; m < ROOM.top; m += 0.5) {
    g.fillStyle = '#a3a8af'
    g.fillRect(0, y(m) - 1, c.width, 2)
    g.fillStyle = '#4b525b'
    for (const x of [30, c.width - 90]) g.fillText(`${m.toFixed(1)} m`, x, y(m) - 6)
  }
  for (const [m, colour, text, dy] of [[LAMP.y, '#2f6fb0', 'lamp height', -7], [LAMP.y - 0.1, '#b0402f', 'dipped beam ends: 10 cm lower', 20]] as const) {
    g.fillStyle = colour
    g.fillRect(0, y(m) - 2, c.width, 3)
    g.fillText(text, c.width / 2 + 3 * s, y(m) + dy)
  }
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  return t
}

function groundTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!, image = g.createImageData(256, 256)
  for (let i = 0; i < 65536; i++) {
    const v = 92 + Math.random() * 26
    image.data.set([v, v, v * 1.02, 255], 4 * i)
  }
  g.putImageData(image, 0, 0)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.wrapS = t.wrapT = RepeatWrapping
  t.repeat.set(9, 14)
  t.anisotropy = 8
  return t
}

function build() {
  const group = new Group()
  group.name = 'Lights_Yard'
  const gone: { dispose: () => void }[] = []
  const keep = <T extends { dispose: () => void }>(x: T) => (gone.push(x), x)
  const add = (mesh: Mesh) => {
    mesh.raycast = () => {}
    keep(mesh.geometry)
    keep(mesh.material as Material)
    group.add(mesh)
    return mesh
  }
  const depth = WALL_Z - ROOM.back, middle = (WALL_Z + ROOM.back) / 2
  const floor = add(new Mesh(new PlaneGeometry(ROOM.side * 2, depth), new MeshStandardMaterial({ map: keep(groundTexture()), roughness: 0.85 })))
  floor.rotation.x = -Math.PI / 2
  floor.position.set(0, 0.002, middle)
  const wall = add(new Mesh(new PlaneGeometry(ROOM.side * 2, ROOM.top), new MeshStandardMaterial({ map: keep(wallTexture()), roughness: 0.95 })))
  wall.rotation.y = Math.PI
  wall.position.set(0, ROOM.top / 2, WALL_Z)
  // What the "Beam on the wall" look frames.
  const lit = add(new Mesh(new PlaneGeometry(9, 3.2), new MeshBasicMaterial()))
  lit.name = 'Yard_Wall'
  lit.position.set(0, 1.6, WALL_Z)
  lit.visible = false

  const sky = new HemisphereLight('#dfe9fb', '#5d6066'), sun = new DirectionalLight('#f3f7ff')
  sun.position.set(4, 9, 3)
  group.add(sky, sun)
  const spot = (x: number, y: number, z: number, aim: [number, number, number], cone: number, soft: number) => {
    const s = new SpotLight(WHITE, 0, 60, (cone * Math.PI) / 180, soft, 2)
    s.position.set(x, y, z)
    s.target.position.set(...aim)
    group.add(s, s.target)
    return s
  }
  const pictures = { dipped: keep(beamTexture(dippedBeam)), main: keep(beamTexture(mainBeam)), both: keep(beamTexture((h, v) => dippedBeam(h, v) + mainBeam(h, v))) }
  const beams = [1, -1].map((s) => {
    const b = spot(s * LAMP.x, LAMP.y, LAMP.z + 0.1, [s * LAMP.x, LAMP.y, LAMP.z + 10], BEAM_CONE, 0.15)
    b.map = pictures.dipped
    return b
  })
  const far = spot(0, 1.43, 4.8, [0, 1.4, 15], 13, 0.8)
  const fog = spot(0, 1.04, 4.6, [0, 0.4, 9], 58, 0.6)
  const work = spot(0, 3.33, 1.8, [0, 0, -5], 50, 0.7)
  const near = (x: number, y: number, z: number, reach: number, colour: Color) => {
    const p = new PointLight(colour, 0, reach, 2)
    p.position.set(x, y, z)
    group.add(p)
    return p
  }
  const turns = [near(1.5, 1.3, 4.6, 7, AMBER), near(-1.5, 1.3, 4.6, 7, AMBER), near(1.35, 0.9, -4.5, 7, AMBER), near(-1.35, 0.9, -4.5, 7, AMBER)]
  const rear = near(0, 0.84, -4.75, 9, RED)
  const beacon = near(0, 3.9, 3.95, 16, AMBER)
  const cab = near(0, 3.05, 3.2, 2.6, new Color(1, 0.86, 0.66))
  return { group, sky, sun, pictures, beams, far, fog, work, turns, rear, beacon, cab, dispose: () => gone.forEach((x) => x.dispose()) }
}

/** For the paint to mirror: a dim open sky over dark ground. */
function mirror(gl: WebGLRenderer) {
  const s = new Scene(), box = new BoxGeometry(1, 1, 1)
  const put = (colour: string, k: number, at: [number, number, number], size: [number, number, number], back = false) => {
    const m = new Mesh(box, new MeshBasicMaterial({ color: new Color(colour).multiplyScalar(k), ...(back ? { side: BackSide } : {}) }))
    m.position.set(...at)
    m.scale.set(...size)
    s.add(m)
  }
  put('#8797ad', 1, [0, 4, 0], [40, 14, 40], true)
  put('#3a3c40', 1, [0, -1, 0], [38, 0.1, 38])
  put('#ffffff', 4, [5, 9, 2], [6, 0.1, 14])
  const p = new PMREMGenerator(gl), target = p.fromScene(s, 0.02)
  p.dispose()
  box.dispose()
  s.traverse((o) => { if (o instanceof Mesh) (o.material as Material).dispose() })
  return target
}

export default function LightsYard() {
  const gl = useThree((s) => s.gl), scene = useThree((s) => s.scene)
  const yard = useMemo(build, [])
  const levels = useMemo(newLevels, [])
  const dim = useMemo(() => ({ ...DARK, ready: false }), [])
  useEffect(() => {
    gl.toneMapping = AgXToneMapping
    gl.toneMappingExposure = 1
    scene.background = new Color('#06080c')
    const m = mirror(gl)
    scene.environment = m.texture
    const before = scene.environmentIntensity
    return () => {
      scene.environmentIntensity = before
      m.dispose()
    }
  }, [gl, scene])
  useEffect(() => () => yard.dispose(), [yard])

  useFrame((_, delta) => {
    const b = lightsView.bench()
    if (!b) return
    const { night } = lightsView.useStore.getState().options
    const l = truckLevels(b.truck, night, levels)
    const to = night ? DARK : LIT, k = dim.ready ? 1 - Math.exp(-5 * frameStep(delta)) : 1
    dim.ready = true
    for (const key of ['sky', 'sun', 'mirror'] as const) dim[key] += (to[key] - dim[key]) * k
    yard.sky.intensity = dim.sky
    yard.sun.intensity = dim.sun
    scene.environmentIntensity = dim.mirror
    for (const s of yard.beams) {
      s.map = l.dipped && l.main ? yard.pictures.both : l.main ? yard.pictures.main : yard.pictures.dipped
      s.intensity = 640 * Math.max(l.dipped, l.main)
    }
    // The roof's pair shines from higher; one light does for both pairs, as only one pair is lit at a time.
    yard.far.intensity = 900 * Math.max(l.driving, l.roof)
    yard.far.position.y = l.roof ? 3.55 : 1.43
    yard.fog.intensity = 170 * l.fog
    yard.work.intensity = 260 * l.work
    const amber = [l.turnL, l.turnR, l.turnL, l.turnR]
    yard.turns.forEach((p, i) => { p.intensity = 3.4 * amber[i] })
    const red = 0.5 * l.tail + 3 * l.brake + 2 * l.rearFog, white = 4 * l.reverse + 0.2 * l.plate
    yard.rear.intensity = Math.max(red, white)
    yard.rear.color.copy(RED).lerp(WHITE, white / Math.max(1e-6, red + white))
    yard.beacon.intensity = 22 * l.beacon
    yard.cab.intensity = 2.6 * l.cab
  })

  return <primitive object={yard.group} />
}
