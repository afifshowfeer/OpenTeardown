import { Fragment, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { advance, useFrame, useThree } from '@react-three/fiber'
import { BATCHED_LAYER } from '@openteardown/core/batches'
import { useStore } from '@openteardown/core/store'
import {
  AgXToneMapping,
  Box3,
  DirectionalLight,
  Euler,
  Group,
  HemisphereLight,
  Layers,
  Matrix4,
  Mesh,
  PCFShadowMap,
  Quaternion,
  Vector3,
  type Camera,
  type Material,
  type MeshPhysicalMaterial,
  type MeshStandardMaterial,
  type Object3D,
  type Scene,
  type ShaderMaterial,
  type Texture,
  type WebGLRenderer,
} from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import {
  bodyLift,
  isSystemCamera,
  movablePlaces,
  testDrive,
  useTestDrive,
} from '../sim/testDriveStore.ts'
import type { DriveVehicle } from '@openteardown/drive/drive/driveVehicle.ts'
import { carVehicle } from './carVehicle.ts'
import type { LampOutput } from '../sim/lights.ts'
import { testDriveRole } from '../sim/testDriveView.ts'
import {
  freeShapes,
  linear,
  loadGlb,
  loadJson,
  stopWorldLoader,
  toGltf,
  worldUrl,
  type Atmosphere,
  type ScatterFile,
  type WorldManifest,
} from './worldData.ts'
import { worldFetch } from './worldFetch.ts'
import { Terrain } from './worldTerrain.ts'
import { keptFiles, WorldTextures } from './worldTextures.ts'
import { groundMaterials } from './worldGround.ts'
import { impostorMaterials, Scatter, shadowBox, STATIC_LAYER, viewOf, type ShadowBox, type View } from './worldScatter.ts'
import { cachedShadows, LIVE_LAYER, SunShadow } from './worldShadow.ts'
import { horizonDip, setUpObjects, showSky, skyDome, skyEnvironment, skyPicture, useLook } from './worldSky.ts'
import { Air, useAir } from './worldAir.ts'
import { IslandMap } from './worldIsland.ts'
import { landHeights } from './worldHills.ts'
import { vehicleShade } from './vehicleShade.ts'
import { Grass } from './worldGrass.ts'
import { Sights } from './worldSights.ts'
import { Stones } from './worldStones.ts'
import { WorldMovables } from './worldMovables.ts'
import { WorldEffects, worldEffects } from './worldEffects.ts'
import { seaMaterial } from './worldSea.ts'
import { drawnCar, REAL_LAYER } from './carProxy.ts'
import { acrossTo, farBatches, isMeshWithIndex, type FarPiece } from './worldFar.ts'
import { HeadlampBeam, useBeam } from './headlampBeam.ts'
import { dusk, exposureFor, moveDusk, NIGHT, useMoonlight } from './worldNight.ts'
import { facadeUniforms } from './worldFacade.ts'
import { setUpLamps, type Lamps } from './worldLamps.ts'
import WorldBoards from './WorldBoards.tsx'
import CollisionOverlay from './CollisionOverlay.tsx'
import {
  chip, currentGraphics, currentLeaves, DynamicResolution, FramePacer, pacing, plainName, ScreenRate, seeChip, sharpness, useGraphicsPrefs,
} from './graphics.ts'
import { graphicsChip } from '@openteardown/core/chip'
import { currentRung, describe, Governor, LongFrames, RUNGS, rungIndex, rungNow } from './quality.ts'
import { forgetArrivals, noteIsland } from '@openteardown/drive/ui/loadWatch.ts'
import { loadFailure } from '@openteardown/drive/world/loadFailure.ts'

/**
 * The test drive's island (docs/TEST_DRIVE.md 3.5): terrain with levels of detail, roads and zones, trees and
 * rocks, sky, sun and fog, all from the world export (world/export, served at worlds/aster-a1/).
 *
 * Floating origin: the car stays at the scene's origin facing +Z, and the whole island hangs from one group placed
 * at the inverse of the car's position and heading, so numbers near the camera stay small. The sun's light and its
 * 60 m shadow box live in the scene (round the car); only their direction turns with the island. The land's shadows are drawn
 * once and kept while the car is near where they were drawn (worldShadow.ts).
 */

const Y = new Vector3(0, 1, 0)
const STILL = new Matrix4()

/**
 * For scripts that measure or photograph the drive, which open it by its address (`?testdrive=…`, `?drive=…`) or say `&stats`:
 * its figures, the renderer and the land on `window`. Nobody else pays for them.
 */
const SCRIPTED = typeof location !== 'undefined' && /[?&](testdrive|drive|stats)(=|&|$)/.test(location.search)
interface Handles { __worldStats?: unknown; __three?: unknown; __terrain?: unknown }
/** The full-size textures before the start, not behind the drive: from a dev server, which is on this computer, and with `?textures=full` (to photograph the start). */
const FULL_AT_ONCE = import.meta.env.DEV || (typeof location !== 'undefined' && new URLSearchParams(location.search).get('textures') === 'full')

/** Meshes of objects.glb (named by material) too small to make out from afar: the Light level leaves them out past `details` m. */
const DETAIL = /^WB_(plain_metal|ground_standing|line_|stud|kerb|yk_paint|town_yellow|mt_)/

/** Everything the world draws, made once the export has loaded. */
interface Loaded {
  terrain: Terrain
  scatter: Scatter | null
  grass: Grass
  sights: Sights
  stones: Stones
  /** Dust, stones, splashes and tracks (fed by the rig). */
  effects: WorldEffects
  objects: Group | null
  /** The merged meshes of objects.glb, the box round each, and below Full a thinned copy for far away (worldFar.ts). */
  objectNodes: { mesh: Mesh; thin: FarPiece | null; box: Box3; detail: boolean }[]
  /** The cones and light props in them, once the physics (which knows them) is in too. */
  movables: WorldMovables | null
  sun: Vector3
  /** The sun's shadow box round the car, in build axes (the scatter's shadow lists). */
  shadow: ShadowBox
  map: IslandMap
  /** The sea's clock, s. */
  seaTime: { value: number }
  /** The sky maps' rotation, shared by every material that mirrors the sky. */
  turn: Euler
  air: Air
  /** The street lamps' and the yard lamp's glow and pools by night (worldLamps.ts). */
  lamps: Lamps
  /** Some are drawn at half their size until the drive has started. */
  textures: WorldTextures
  /** The warm-up (see warmUp): the start's land coming in, waiting, compiling the shaders, uploading, done. */
  warm: 'land' | 'wait' | 'compiling' | 'upload' | 'done'
  /** When the island was ready to draw (performance.now()): the start's land is waited for at most START_LAND_MS. */
  since: number
}

/**
 * The vehicle drawn round (TRUCK.md phase 5: the seam of phase 9 made for any vehicle, packages/drive driveVehicle.ts):
 * the place it is drawn at, its headlamps, and where the island's loading is told. Left out, the car's test drive.
 */
export type Follow = DriveVehicle<LampOutput>

export default function World({ vehicle = carVehicle }: { vehicle?: Follow } = {}) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  // The canvas takes its pixel ratio from the store (Viewer): set through R3F, every re-render of the viewer (each pointer
  // move) put the screen's back, so phones drew at twice their CSS pixels whatever the level asked (perf revamp phase 7).
  const setDpr = useStore((s) => s.setCanvasDpr)
  const choice = useGraphicsPrefs((s) => s.graphics)
  const learned = useGraphicsPrefs((s) => s.learned)
  seeChip(gl)
  // What was learned is read inside.
  const graphics = useMemo(() => currentRung(choice, learned, chip()), [choice, learned])
  const resolution = useMemo(() => new DynamicResolution(1, 2), [])
  const screenRate = useMemo(() => new ScreenRate(), [])
  // Auto's governor (quality.ts, perf revamp phase 7b): from the rung drawn when the view opened.
  const governor = useMemo(() => new Governor(rungIndex(graphics.name)), [choice])
  const pacer = useMemo(() => new FramePacer(), [])
  const long = useMemo(() => new LongFrames(), [])
  const calm = useRef(0)
  const island = useMemo(() => {
    const g = new Group()
    g.name = 'Island'
    return g
  }, [])
  const loaded = useRef<Loaded | null>(null)
  const atmosphere = useRef<Atmosphere | null>(null)
  /** From the scene to the island's axes, for the vehicle's shaders. */
  const toIsland = useMemo(() => ({ value: new Matrix4() }), [])

  const sun = useMemo(() => {
    const light = new DirectionalLight()
    light.castShadow = true
    return light
  }, [])
  // Which layers its shadow camera sees (the land's casters, the car's, the sights) is the cache's to say.
  const shadows = useMemo(() => new SunShadow(gl, sun, [0, 0, 1], cachedShadows()), [gl, sun])
  useEffect(() => () => shadows.dispose(), [shadows])
  const sky = useRef<Mesh | null>(null)
  const hemi = useMemo(() => new HemisphereLight(), [])
  // The headlamps' light: here from the start and dark until they are on (headlampBeam.ts).
  const beam = useMemo(() => new HeadlampBeam(vehicle), [vehicle])
  // Before anything is drawn, so no shader is made without it.
  useLayoutEffect(useBeam, [])
  useEffect(() => () => beam.dispose(), [beam])

  // Renderer settings for the world: Stage puts them back when the view closes.
  useLayoutEffect(() => {
    gl.toneMapping = AgXToneMapping
    gl.toneMappingExposure = 1
    gl.shadowMap.enabled = true
    gl.shadowMap.type = PCFShadowMap
    gl.shadowMap.needsUpdate = true
  }, [gl])

  // The canvas's own pixel ratio (Viewer's) comes back when the view closes.
  const get = useThree((s) => s.get)
  useEffect(() => () => setDpr(null), [setDpr])

  // The frame pacer (graphics.ts): the world's own loop draws the screen frames it says, an even 60 or a steady 30. The clock
  // goes on from where the canvas's own loop left it; the canvas's loop comes back when the view closes.
  useEffect(() => {
    if (!pacing()) return
    const state = get()
    const was = state.frameloop
    const start = state.clock.elapsedTime
    state.setFrameloop('never')
    // A frame asked for before this would still come, from the canvas's own loop and with the browser's clock in milliseconds, where
    // 'never' takes seconds: the next one then went back a hundred thousand seconds, and the car stood still for good.
    state.internal.frames = 0
    state.clock.elapsedTime = start
    let offset = NaN
    let id = 0
    const tick = (t: number) => {
      id = requestAnimationFrame(tick)
      if (!pacer.tick(t)) return
      if (offset !== offset) offset = t / 1000 - start
      advance(t / 1000 - offset, true, get())
    }
    id = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(id)
      get().setFrameloop(was)
    }
  }, [get, pacer])

  // The graphics level (graphics.ts): the canvas's pixel ratio range, the shadow map, the scatter's distances.
  // Sharpness starts at the top for a level chosen (or the first); a step of Auto's keeps it where it was, inside the
  // new range: going back to the top at each step made a phone's picture sharpen and blur again, the canvas resized
  // each time, seen as flicker.
  const sharpFor = useRef<string | null>(null)
  useEffect(() => {
    const screen = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1
    const { min, max } = sharpness(graphics, screen, graphicsChip().speed, gl.domElement.clientWidth * gl.domElement.clientHeight)
    resolution.range(min, max)
    if (sharpFor.current !== choice) resolution.dpr = resolution.max
    sharpFor.current = choice
    setDpr(resolution.dpr)
    if (atmosphere.current) {
      const across = Math.min(graphics.shadowSize, atmosphere.current.sun.shadow.frustum_m)
      shadows.size(Math.min(graphics.shadowMap, atmosphere.current.sun.shadow.map_size), across)
      if (loaded.current) loaded.current.shadow.half = across / 2
    }
    loaded.current?.scatter?.setGraphics(graphics)
    loaded.current?.grass.setSpec(graphics.grass)
  }, [gl, graphics, choice, resolution, setDpr, shadows])

  useEffect(() => {
    let gone = false
    const setWorld = vehicle.setWorld
    const anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy())
    const made: { dispose: () => void }[] = []
    let ownFog: (() => void) | null = null
    let ownLook: (() => void) | null = null
    let ownDay: (() => void) | null = null
    let undress: (() => void) | null = null
    // Half-size textures on the Light level and the kind of leaves, chosen as the island opens (a later change of level keeps them).
    const { half, thinObjects } = currentGraphics()
    const softLeaves = currentLeaves()
    const textures = new WorldTextures(gl, { half, anisotropy, kept: FULL_AT_ONCE ? null : keptFiles() })
    setWorld({ state: 'loading', message: 'Loading the island…' })

    ;(async () => {
      let manifest: WorldManifest
      let atmo: Atmosphere
      try {
        ;[manifest, atmo] = await Promise.all([loadJson<WorldManifest>('world.json'), loadJson<Atmosphere>('atmosphere.json')])
      } catch (e) {
        console.error(e)
        const unbuilt = import.meta.env.DEV && navigator.onLine
        setWorld({ state: 'missing', message: unbuilt ? 'The island is not built: world/export is missing (run world/build.py).' : loadFailure(e) })
        return
      }
      if (gone) return
      atmosphere.current = atmo
      // For the loading panel: how much of the island has come in.
      const { files, totals } = manifest as WorldManifest & { files?: Record<string, number>; totals?: { first_load_mb?: number; first_load_light_mb?: number } }
      if (files) {
        const all = half ? totals?.first_load_light_mb : totals?.first_load_mb
        const later = await textures.later(files)
        if (gone) return
        noteIsland(files, all === undefined ? null : all - later)
      }

      // Sky, fog and light first, so the view is right while the land streams in.
      ownFog = useAir(atmo.fog)
      ownLook = useLook(atmo.tone_mapping.look)
      ownDay = useMoonlight()
      const air = new Air(atmo.fog.density)
      scene.fog = air
      scene.background = linear(atmo.fog.colour)
      const dome = skyDome(atmo, null)
      sky.current = dome
      scene.add(dome)
      hemi.color.copy(linear(atmo.ambient.sky))
      hemi.groundColor.copy(linear(atmo.ambient.ground))
      hemi.intensity = atmo.ambient.intensity
      sun.color.copy(linear(atmo.sun.colour))
      sun.intensity = atmo.sun.intensity
      shadows.aim(atmo.sun.direction_build)
      shadows.size(Math.min(atmo.sun.shadow.map_size, rungNow().shadowMap), Math.min(atmo.sun.shadow.frustum_m, rungNow().shadowSize))
      sun.shadow.bias = atmo.sun.shadow.bias
      sun.shadow.normalBias = atmo.sun.shadow.normal_bias
      sun.shadow.radius = 2

      try {
        // The sky's picture first: it is small, and the sky maps are made from it.
        const picture = await skyPicture(atmo, half)
        if (gone) return picture.dispose()
        showSky(dome, picture)
        const baked = (...with_: boolean[]) => {
          const sky = skyEnvironment(gl, atmo, picture, ...with_)
          made.push(sky)
          return sky.texture
        }
        const seaSky = baked()
        const landSky = baked(true)
        // The car's own, with the woods along the horizon; phones make do with the land's.
        const carSky = half ? landSky : baked(true, true)
        made.push(picture)
        const turn = new Euler()
        const heights = landHeights()
        const islandMap = IslandMap.load(manifest, half, heights, atmo.sun.direction_build)
        const ground = islandMap.then((m) => groundMaterials(manifest, atmo, textures, m, !half))
        const [map, seaNormals, g, grass, sights, terrain, objects, thinned, scatterGltf, offsets, { scatterFile, impostors }] = await Promise.all([
          islandMap,
          textures.load(manifest.sea.normal, false),
          ground,
          Promise.all([heights, ground, islandMap]).then(([h, g, m]) => new Grass(h, g.uniforms, m, rungNow().grass)),
          Promise.all([ground, islandMap]).then(([g, m]) => Sights.load(manifest.sights.file, { ...g.uniforms, ...m.uniforms }, landSky, turn, !half)),
          ground.then(async (g) => {
            made.push(g)
            const t = new Terrain(manifest, g.land)
            await t.load()
            return t
          }),
          loadGlb(manifest.objects.file).then((g) => withTextures(g, textures)),
          half || thinObjects < 1000 ? loadGlb(manifest.objects.far.file) : null,
          loadGlb('scatter.glb').then((g) => withTextures(g, textures)),
          worldFetch(worldUrl(manifest.scatter.ground.file)).then(async (r) => new Int8Array(await r.arrayBuffer())),
          loadJson<ScatterFile>('scatter.json').then(async (scatterFile) => (
            { scatterFile, impostors: await impostorMaterials(scatterFile, textures, softLeaves, islandMap) })),
        ])
        if (gone) {
          terrain.dispose()
          grass.dispose()
          sights.dispose()
          map.dispose()
          return
        }
        const sea = seaMaterial(seaNormals, map, seaSky, turn, !half)
        const stones = new Stones(manifest.stones, g.uniforms, map, !half)
        made.push(map, sea.material, grass, sights, stones)
        setUpObjects(objects.scene, landSky, turn, map, sea.material, g.pieces, g.rough)
        // The objects' shadows go into the sun's cached map; the sights' move, and are drawn into it every frame.
        objects.scene.traverse((o) => { if ((o as Mesh).isMesh && o.castShadow) o.layers.enable(STATIC_LAYER) })
        sights.group.traverse((o) => { if (o.castShadow) o.layers.enable(LIVE_LAYER) })
        const { hillMap, hillPlace } = map.uniforms
        const shade = vehicleShade({ ...shadows.land, hillMap, hillPlace, toIsland }, !half)
        const dress = dressVehicle(scene, island, carSky, turn, shade)
        undress = dress.off
        // The viewer builds a model anew when its insides come (the truck's, with a see-through camera): the new one is dressed too,
        // and what its rig then makes for it.
        made.push({ dispose: useStore.subscribe((s, before) => {
          if (s.insidesShown !== before.insidesShown) dress.off()
          if (s.insidesShown !== before.insidesShown || s.insidesReady !== before.insidesReady) dress.on()
        }) })
        const objectNodes: Loaded['objectNodes'] = []
        objects.scene.traverse((o) => {
          const mesh = o as Mesh
          if (!mesh.isMesh) return
          mesh.geometry.computeBoundingBox()
          objectNodes.push({ mesh, thin: null, box: mesh.geometry.boundingBox!.clone(), detail: DETAIL.test(mesh.name) })
        })
        const thinNodes = objectNodes.map((node) => ({ node, copy: thinned?.scene.getObjectByName(node.mesh.name) }))
          .filter((t): t is { node: typeof t.node; copy: Mesh } => isMeshWithIndex(t.copy))
        const far = farBatches(thinNodes.map(({ node, copy }) => {
          ;(copy.material as Material).dispose()
          return { geometry: copy.geometry, material: node.mesh.material as Material, name: node.mesh.name }
        }))
        thinNodes.forEach(({ node }, i) => (node.thin = far.pieces[i]))
        made.push(...far.batches, ...far.batches.map((b) => b.material as Material))
        if (far.batches.length) objects.scene.add(...far.batches)
        const scatter = new Scatter(scatterFile, scatterGltf, impostors, map,
          { offsets, step: manifest.scatter.ground.step_m, levels: manifest.scatter.ground.levels }, terrain, softLeaves)
        scatter.setGraphics(rungNow())
        const [sx, sy, sz] = atmo.sun.direction_gltf
        // Chosen as the island opens, like the textures' size.
        const effects = new WorldEffects(rungNow().effects, new Vector3(sx, sy, sz), sun, hemi)
        made.push(effects)
        // Before the island takes them over (rideOn): the pools hang in objects.glb beside the lamps.
        const lamps = setUpLamps(objects.scene)
        made.push(lamps)
        for (const part of [terrain.group, objects.scene, scatter.group, grass.group, sights.group, stones.group, effects.group]) {
          island.add(part)
          rideOn(part, island)
        }
        // Ready once the warm-up has run (useFrame below): until then the loading message stays up.
        const shadow = shadowBox(atmo.sun.direction_build, Math.min(atmo.sun.shadow.frustum_m, rungNow().shadowSize))
        loaded.current = { terrain, scatter, grass, sights, stones, effects, objects: objects.scene, objectNodes, movables: null, sun: new Vector3(sx, sy, sz).normalize(), shadow, map, seaTime: sea.time, turn, air, lamps, textures, warm: 'land', since: performance.now() }
        worldEffects.now = effects
        setWorld({ state: 'loading', message: 'Getting the island ready…' })
      } catch (e) {
        console.error(e)
        setWorld({ state: 'error', message: loadFailure(e) })
      }
    })()

    return () => {
      gone = true
      worldEffects.now = null
      const l = loaded.current
      loaded.current = null
      // Everything still hangs from the island here.
      freeShapes(island)
      l?.terrain.dispose()
      if (sky.current) {
        scene.remove(sky.current)
        sky.current.geometry.dispose()
        sky.current = null
      }
      textures.dispose()
      undress?.()
      for (const m of made) m.dispose()
      ownFog?.()
      // The last one in is the first one out: both work on the same piece of shader.
      ownDay?.()
      ownLook?.()
      island.clear()
      stopWorldLoader()
      forgetArrivals()
      setWorld({ state: 'idle', message: '', stats: null })
      const w = window as Handles
      w.__worldStats = w.__three = w.__terrain = undefined
    }
  }, [gl, scene, island, sun, hemi, shadows, vehicle, toIsland])

  // The main thread's time in each frame, for the dynamic resolution: from the first frame callback to the end of the
  // render call (the draw calls are submitted by then; the graphics chip's own work is not in it).
  const busy = useRef({ start: 0, end: 0 })
  useFrame(() => {
    busy.current.start = performance.now()
  }, -1000)
  // As this appears, before the canvas's own loop can draw once more.
  useLayoutEffect(() => {
    const render = gl.render
    gl.render = function (this: WebGLRenderer, ...args: Parameters<WebGLRenderer['render']>) {
      // The drive is not drawn before the island can be: the loading cover hides the canvas till then. A frame while its shaders are
      // being made in the background (warmStep) would want them all at once and wait for them on the page's own thread, for 13 s on a
      // laptop. Other scenes are: the sky's reflections are baked from one of their own (skyEnvironment), black if held back.
      const warm = loaded.current?.warm
      if (args[0] === scene && warm !== 'done' && warm !== 'upload') return
      // The warm-up's picture has the car's real parts in it: left out, they stopped the picture at the first camera that shows them.
      if (warm === 'done') drawnCar.now?.leaveOut()
      try {
        render.apply(this, args)
      } finally {
        drawnCar.now?.putBack()
      }
      busy.current.end = performance.now()
    }
    return () => {
      gl.render = render
    }
  }, [gl, scene])

  const q = useMemo(() => new Quaternion(), [])
  const v = useMemo(() => new Vector3(), [])
  const cam = useMemo(() => new Vector3(), [])
  const look = useMemo(() => new Vector3(), [])
  const right = useMemo(() => new Vector3(), [])
  const towards = useMemo(() => new Vector3(), [])
  const wide = useRef({ look: new Vector3(), right: new Vector3(), zoom: 0, zoomUp: 0, view: null as View | null })
  const timing = useRef({ ms: 16.7, sent: 0, worst: 0, worstAt: 0, busy: 0 })
  const lastStart = useRef(0)

  useFrame(({ camera }, delta) => {
    const { night, camera: shown } = useTestDrive.getState()
    const car = vehicle.place, setWorld = vehicle.setWorld
    // Night falls over a second and a half; a view that opens by night is dark from the start.
    moveDusk(night, delta, loaded.current?.warm !== 'done')
    gl.toneMappingExposure = (atmosphere.current?.tone_mapping.exposure ?? 1) * exposureFor(shown.mode)
    // The island under the car: turn it so the car's heading points along +Z, then move the car's place to the origin.
    q.setFromAxisAngle(Y, car.heading - Math.PI)
    island.quaternion.copy(q)
    island.position.copy(toGltf(car.x, car.y, car.z, v).applyQuaternion(q).negate())
    island.updateMatrixWorld()
    toIsland.value.copy(island.matrixWorld).invert()
    if (sky.current) {
      sky.current.position.copy(camera.position)
      sky.current.quaternion.copy(q)
      ;(sky.current.material as ShaderMaterial).uniforms.night.value = dusk.amount
    }
    facadeUniforms.fNight.value = dusk.amount
    facadeUniforms.fLamps.value = dusk.lamps
    loaded.current?.lamps.update(dusk.amount, dusk.lamps)

    const l = loaded.current
    if (!l) return screenRate.frame(delta * 1000)
    if (l.warm === 'land') {
      // The fine land round the start is in before the loading screen goes, so it is not seen building (perf revamp phase 5).
      island.worldToLocal(cam.copy(camera.position))
      l.terrain.update(cam.x, -cam.z)
      l.terrain.tick(12)
      if (!l.terrain.startReady(cam.x, -cam.z) && performance.now() - l.since < START_LAND_MS) return
      l.warm = 'wait'
    }
    if (l.warm !== 'done') {
      if (l.warm === 'wait') shadows.warm()
      // Warmed up by night with the headlamps on, so the first time they are wanted nothing is new.
      beam.warm()
      const exposure = gl.toneMappingExposure
      gl.toneMappingExposure = NIGHT.exposure
      const ready = warmStep(l, gl, scene, camera)
      gl.toneMappingExposure = exposure
      if (!ready) return
      setWorld({ state: 'ready', message: '' })
      resolution.aim = screenRate.aim
      calm.current = performance.now() + 700
      // Not with data saving on, nor where Auto has come down to Light meanwhile.
      if (!currentGraphics().half && !(navigator as { connection?: { saveData?: boolean } }).connection?.saveData) void l.textures.sharpen()
    }
    // Last frame's busy time (this frame's render has not run yet).
    const b = busy.current
    const cpuMs = b.end > 0 ? Math.max(0, b.end - lastStart.current) : 0
    // The first moment after the loading is uneven on any device, and says nothing of what it can draw.
    const frameMs = performance.now() < calm.current ? Infinity : long.take(delta * 1000)
    if (resolution.frame(frameMs, cpuMs)) setDpr(resolution.dpr)
    // On Auto, the governor climbs and descends the rungs one at a time, and the rung is remembered for this chip.
    if (choice === 'auto') {
      // The screen's rate as seen while the island loaded (a busy processor makes the screen itself look slower).
      const r = governor.frame({ ms: frameMs, cpuMs, aim: pacer.every * Math.min(pacer.screenMs, resolution.aim), sharpAtTop: resolution.dpr >= resolution.max - 1e-6, struggling: resolution.struggling })
      if (r !== null) useGraphicsPrefs.getState().setLearned({ chip: chip(), level: RUNGS[r].level, rung: RUNGS[r].name, on: Date.now() })
    }
    // Still late on the floor, or a level chosen: a steady 40 or 30 rather than an uneven 40-something (and 60 tried now and then).
    if (pacer.drawn(frameMs, resolution.struggling, choice !== 'auto' || governor.rung === 0)) {
      resolution.restart()
      governor.restart(pacer.every * Math.min(pacer.screenMs, resolution.aim))
    }
    lastStart.current = b.start
    // The sun's direction turns with the island; its shadow box stays round the car, the cached map where it was drawn.
    shadows.follow(car.x, car.y, car.z)
    shadows.place(q, towards.copy(l.sun).applyQuaternion(q), car)
    l.turn.set(0, car.heading - Math.PI, 0)
    l.seaTime.value = performance.now() / 1000
    beam.update(vehicle.lamps(), dusk.beam, dusk.rear, vehicle.lampsAt)

    // The camera in build axes, for the levels of detail and the scatter.
    island.worldToLocal(cam.copy(camera.position))
    const bx = cam.x
    const by = -cam.z
    l.air.update(towards, cam.y)
    // From up high the horizon lies a little below level: the sky reaches down to it.
    if (sky.current) (sky.current.material as ShaderMaterial).uniforms.dip.value = horizonDip(cam.y)
    const t0 = performance.now()
    l.terrain.update(bx, by)
    l.terrain.tick()
    l.shadow.x = car.x
    l.shadow.y = car.y
    l.shadow.z = car.z
    l.map.update(l.shadow)
    // The way the camera looks, in the island's axes; a car well off the ground presses nothing.
    camera.getWorldDirection(look).applyQuaternion(q.invert())
    const { camera: main, pip } = useTestDrive.getState()
    // With a second camera's picture on the screen the scatter is drawn all round.
    right.setFromMatrixColumn(camera.matrixWorld, 0).normalize().applyQuaternion(q)
    const p = camera.projectionMatrix.elements
    // Worked out again once the camera has turned a little: the view is made much wider than it is.
    const w = wide.current
    if (w.look.dot(look) < 0.9999 || w.right.dot(right) < 0.9999 || w.zoom !== p[0] || w.zoomUp !== p[5]) {
      w.look.copy(look)
      w.right.copy(right)
      w.zoom = p[0]
      w.zoomUp = p[5]
      w.view = viewOf([look.x, -look.z, look.y], [right.x, -right.z, right.y], 1 / p[0], 1 / p[5])
    }
    const view = pip.on ? null : w.view
    l.terrain.cull(bx, by, view)
    let castersChanged = false
    if (l.scatter) {
      const was = l.scatter.shadowChanges
      l.scatter.shadowAll = shadows.cached
      l.scatter.update(bx, by, false, shadows.cached ? shadows.box : l.shadow, view)
      castersChanged = l.scatter.shadowChanges !== was
    }
    l.stones.update(bx, by, view)
    l.grass.update(cam, look, car, bodyLift() < 0.25, l.seaTime.value, isSystemCamera(main.mode) || (pip.on && isSystemCamera(pip.inset.mode)))
    l.sights.update(cam.x, cam.y, cam.z, l.seaTime.value)
    const places = movablePlaces()
    if (places) {
      l.movables ??= new WorldMovables(testDrive()!.movables.specs, [...new Set(l.objectNodes.filter((n) => /^WB_plain/.test(n.mesh.name)).flatMap((n) => (n.thin ? [n.mesh, n.thin.batch] : [n.mesh])))])
      if (l.movables.update(places)) castersChanged = true
    }
    for (const n of l.objectNodes) {
      const d = acrossTo(n.box, cam.x, cam.z)
      const drawn = d < (n.detail ? graphics.details : 1000)
      const thin = n.thin !== null && d > graphics.thinObjects
      const shown = drawn && !thin
      if (n.mesh.visible !== shown && n.mesh.castShadow) castersChanged = true
      n.mesh.visible = shown
      if (n.thin) n.thin.batch.setVisibleAt(n.thin.id, drawn && thin)
    }
    if (castersChanged) shadows.changed()
    shadows.frame(scene)
    const updateMs = performance.now() - t0

    // Debug readout and the numbers for screenshots: last frame's draws (shadow pass included) and time.
    const t = timing.current
    t.ms += (delta * 1000 - t.ms) * 0.05
    const now = performance.now()
    // The worst frame of the last three seconds (a hidden tab's gap is not a frame).
    if (delta < 1 && (delta * 1000 >= t.worst || now - t.worstAt > 3000)) {
      t.worst = delta * 1000
      t.worstAt = now
    }
    t.busy += (cpuMs - t.busy) * 0.05
    if (now - t.sent > 500) {
      t.sent = now
      const info = gl.info.render
      const ts = l.terrain.stats
      const stats = {
        calls: info.calls,
        triangles: info.triangles,
        terrainTriangles: ts.triangles,
        terrainDraws: l.terrain.batches.filter((b) => b && b.visible && hasVisible(ts.chunksPerLevel, b.name)).length,
        frameMs: Math.round(t.ms * 10) / 10,
        worstMs: Math.round(t.worst),
        busyMs: Math.round(t.busy * 10) / 10,
        dpr: resolution.dpr,
        level: graphics.level,
        rung: graphics.name,
        auto: choice === 'auto' ? describe(graphics, 1000 / (pacer.every * Math.min(pacer.screenMs, resolution.aim)), governor.why) : null,
        chip: plainName(chip()),
        speed: graphicsChip().speed,
        pixels: [gl.domElement.width, gl.domElement.height] as [number, number],
        chunksPerLevel: ts.chunksPerLevel,
        pagesLoaded: ts.pagesLoaded,
      }
      setWorld({ stats })
      if (SCRIPTED) {
        const w = window as Handles
        w.__worldStats = {
          ...stats,
          updateMs: Math.round(updateMs * 100) / 100,
          pagesLoading: ts.pagesLoading,
          scatterInstances: l.scatter?.instances ?? 0,
          scatterShadows: l.scatter?.shadowInstances ?? 0,
          shadowRedraws: shadows.redraws,
          screenMs: pacer.screenMs,
          paceEvery: pacer.every,
          shadowExact: shadows.exact,
          settled: l.terrain.settled,
          camera: [Math.round(bx * 10) / 10, Math.round(by * 10) / 10, Math.round(cam.y * 10) / 10],
          drawables: drawables(scene, island),
        }
        // For scripts that measure the drawing (performance checks): the renderer, scene and camera.
        w.__three = { gl, scene, camera }
        // For the level-switch counter (docs/performance/lap.mjs --switches): the terrain's chunks and the island they move with.
        w.__terrain = { terrain: l.terrain, island }
      }
    }
  })

  return (
    <>
      <primitive object={hemi} />
      <primitive object={sun} />
      <primitive object={sun.target} />
      {beam.all.map((light) => <Fragment key={light.name}><primitive object={light} /><primitive object={light.target} /></Fragment>)}
      <primitive object={island} />
      <WorldBoards island={island} />
      <CollisionOverlay island={island} />
    </>
  )
}

/**
 * Everything the island draws is already in the island's own axes, so it needs no matrices of its own: each mesh shares the
 * island's. three.js otherwise works out every one again in each frame (the island moves under the car), and hidden ones
 * too: 370 of them, twice a frame, were a phone's main thread for a millisecond. Call it on what has just been added.
 */
function rideOn(top: Object3D, island: Object3D) {
  top.traverse((o) => {
    o.updateMatrix()
    if (!o.matrix.equals(STILL)) throw new Error(`${o.name}: has a place of its own, so it cannot ride on the island's`)
    o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false
    o.matrixWorld = island.matrixWorld
  })
  // Nothing below it needs a visit.
  top.updateMatrixWorld = () => {}
}

/** Gives the vehicle the sky to mirror and the land's shade to stand in while the island is open. `on` again: what has come since, too. */
function dressVehicle(scene: Scene, island: Object3D, env: Texture, turn: Euler, shade: ReturnType<typeof vehicleShade>) {
  const undo = new Map<MeshStandardMaterial, () => void>()
  const on = () => scene.traverse((o) => {
    let up: Object3D | null = o
    while (up && up !== island) up = up.parent
    if (up || !(o as Mesh).isMesh) return
    for (const m of [(o as Mesh).material].flat() as MeshStandardMaterial[]) {
      if (!m.isMeshStandardMaterial || undo.has(m)) continue
      const sunlit = shade(m), mirrors = !m.envMap
      if (mirrors) Object.assign(m, { envMap: env, envMapRotation: turn })
      m.needsUpdate = true
      undo.set(m, () => {
        sunlit()
        if (mirrors) Object.assign(m, { envMap: null, envMapRotation: new Euler() })
        m.needsUpdate = true
      })
    }
  })
  on()
  return { on, off: () => { undo.forEach((off) => off()); undo.clear() } }
}

/** A loaded .glb with every material's textures (named in its extras) in place. */
async function withTextures(gltf: GLTF, textures: WorldTextures) {
  const materials = new Set<MeshStandardMaterial>()
  gltf.scene.traverse((o) => (o as Mesh).isMesh && materials.add((o as Mesh).material as MeshStandardMaterial))
  await Promise.all([...materials].map((m) => textures.apply(m)))
  return gltf
}

/**
 * The warm-up, while "Getting the island ready…" shows: three.js makes a shader, uploads a texture's mipmaps and a
 * mesh's buffers the first time each is drawn, which stalls that frame (on a phone, for a large texture or a new
 * shader, a tenth of a second or more): the first look round, the first trees of a kind, the first system camera.
 * Everything in the scene (car parts hidden by a camera, every scatter version, the whole island) is shown for two
 * steps: the shaders are compiled in the background where the browser can (KHR_parallel_shader_compile), then one
 * frame is drawn into a single pixel, which uploads the rest. Then each object's own visibility comes back.
 */
function warmStep(l: Loaded, gl: WebGLRenderer, scene: Scene, camera: Camera): boolean {
  if (l.warm === 'wait') {
    const undo = showEverything(scene, l)
    l.warm = 'compiling'
    const done = () => { if (l.warm === 'compiling') l.warm = 'upload' }
    const made = [gl.compileAsync(scene, camera)]
    for (const lacquer of [true, false]) {
      const back = seeThrough(scene, lacquer)
      made.push(gl.compileAsync(scene, camera))
      back()
    }
    Promise.all(made).then(done, done)
    undo()
    return false
  }
  if (l.warm !== 'upload') return false
  const undo = showEverything(scene, l)
  const scissor = gl.getScissorTest()
  // Every layer: the car's real parts, its copy and the shadow-only meshes. Not the parts that a batch draws: it has their shapes.
  const layers = camera.layers.mask
  camera.layers.enableAll()
  camera.layers.disable(BATCHED_LAYER)
  gl.setScissorTest(true)
  gl.setScissor(0, 0, 1, 1)
  gl.render(scene, camera)
  gl.setScissorTest(scissor)
  camera.layers.mask = layers
  undo()
  l.scatter?.invalidate()
  l.warm = 'done'
  return true
}

/** The loading screen waits at most this long for the fine land round the start, ms (a slow network: the rest streams in). */
const START_LAND_MS = 15_000

const REAL = new Layers()
REAL.set(REAL_LAYER)

/**
 * Shows every object and turns off frustum culling; returns what puts each one back. The car's real parts cast shadows too:
 * otherwise they first do with the bonnet camera, and the shadow shader they need stops the picture there.
 */
function showEverything(scene: Scene, l: Loaded) {
  const saved: [Object3D, boolean, boolean, boolean][] = []
  scene.traverse((o) => {
    saved.push([o, o.visible, o.frustumCulled, o.castShadow])
    o.visible = true
    o.frustumCulled = false
    if (o.layers.test(REAL)) o.castShadow = true
  })
  l.scatter?.showAll()
  return () => {
    for (const [o, visible, culled, casts] of saved) {
      o.visible = visible
      o.frustumCulled = culled
      o.castShadow = casts
    }
  }
}

/**
 * Makes the car's body see-through, as the system cameras do: with its lacquer in the corner window (PictureInPicture),
 * without it on the whole screen (ModelView). Those are other shaders, which would otherwise be made when the first such
 * camera opens. Returns what makes the body solid again.
 */
function seeThrough(scene: Scene, lacquer: boolean) {
  const saved = new Map<Material, [boolean, number]>()
  scene.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh || !mesh.layers.test(REAL) || testDriveRole(mesh) !== 'casing') return
    for (const m of [mesh.material].flat()) if (!saved.has(m)) saved.set(m, [m.transparent, (m as MeshPhysicalMaterial).clearcoat ?? 0])
  })
  const set = (m: Material, transparent: boolean, coat: number) => {
    m.transparent = transparent
    if ('clearcoat' in m) m.clearcoat = coat
    m.needsUpdate = true
  }
  saved.forEach(([, coat], m) => set(m, true, lacquer ? coat : 0))
  return () => saved.forEach(([transparent, coat], m) => set(m, transparent, coat))
}

const hasVisible = (perLevel: number[], name: string) => perLevel[Number(name.slice(-1))] > 0

/** Visible meshes (and how many of them cast shadows) in the island and in the rest of the scene (the car): debug. */
function drawables(scene: Object3D, island: Object3D) {
  const count = { island: 0, islandShadow: 0, other: 0, otherShadow: 0 }
  const walk = (o: Object3D, inIsland: boolean) => {
    if (!o.visible) return
    const mesh = o as Mesh
    if (mesh.isMesh) {
      const n = Array.isArray(mesh.material) ? mesh.material.length : 1
      if (inIsland) { count.island += n; if (mesh.castShadow) count.islandShadow += n }
      else { count.other += n; if (mesh.castShadow) count.otherShadow += n }
    }
    for (const c of o.children) walk(c, inIsland || c === island)
  }
  walk(scene, false)
  return count
}
