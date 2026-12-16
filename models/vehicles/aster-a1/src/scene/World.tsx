import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  AgXToneMapping,
  DirectionalLight,
  FogExp2,
  Group,
  HemisphereLight,
  Mesh,
  PCFShadowMap,
  Quaternion,
  Vector3,
  type Object3D,
  type Texture,
} from 'three'
import { useTestDrive } from '../sim/testDriveStore.ts'
import {
  linear,
  loadGlb,
  loadJson,
  toGltf,
  type Atmosphere,
  type ScatterFile,
  type WorldManifest,
} from './worldData.ts'
import { Terrain } from './worldTerrain.ts'
import { terrainMaterial, type TerrainLook } from './worldTerrainMaterial.ts'
import { Scatter } from './worldScatter.ts'
import { agx, setUpObjects, skyDome, skyEnvironment } from './worldSky.ts'
import WorldBoards from './WorldBoards.tsx'

/**
 * The test drive's island (docs/TEST_DRIVE.md 3.5): terrain with levels of detail, roads and zones, trees and
 * rocks, sky, sun and fog, all from the world export (world/export, served at worlds/aster-a1/).
 *
 * Floating origin: the car stays at the scene's origin facing +Z, and the whole island hangs from one group placed
 * at the inverse of the car's position and heading, so numbers near the camera stay small. The sun's light and its
 * 60 m shadow box live in the scene (round the car); only their direction turns with the island.
 */

/**
 * Ground texture tints (1 = as exported), multiplied into each layer's colour near and far. The textures' own means
 * (linear, = world.json albedo_linear) read wrong at car height under AgX: sand_03 is a damp grey-brown
 * (0.15, 0.12, 0.08) -> a dry beach sand (0.44, 0.32, 0.17); grass_ground is a dry meadow (0.16, 0.12, 0.05) ->
 * greener (0.10, 0.13, 0.035); forrest_ground_01 is pale leaf litter that reads as grey-white (0.29, 0.25, 0.12) ->
 * (0.21, 0.17, 0.07). The same factors belong in Blender's materials.terrain_material (a multiply on each layer's
 * colour) so the renders and the baked COLOR_0 agree.
 */
export const TERRAIN_LOOK: TerrainLook = {
  // The colour correction now lives in Blender (world/wb/surfaces.py TINT) and is baked into the export.
  tint: {
    grass: [1, 1, 1],
    forest: [1, 1, 1],
    dirt: [1, 1, 1],
    sand: [1, 1, 1],
    rock: [1, 1, 1],
  },
  fade: [110, 170],
  bump: 1,
}

const Y = new Vector3(0, 1, 0)

/** Everything the world draws, made once the export has loaded. */
interface Loaded {
  terrain: Terrain
  scatter: Scatter | null
  objects: Group | null
  objectNodes: { mesh: Mesh; centre: Vector3; radius: number }[]
  sun: Vector3
}

export default function World() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const island = useMemo(() => {
    const g = new Group()
    g.name = 'Island'
    return g
  }, [])
  const loaded = useRef<Loaded | null>(null)
  const atmosphere = useRef<Atmosphere | null>(null)

  const sun = useMemo(() => {
    const light = new DirectionalLight()
    light.castShadow = true
    return light
  }, [])
  const sky = useRef<Mesh | null>(null)
  const hemi = useMemo(() => new HemisphereLight(), [])

  // Renderer settings for the world: Stage puts them back when the view closes.
  useLayoutEffect(() => {
    gl.toneMapping = AgXToneMapping
    gl.toneMappingExposure = 1
    gl.shadowMap.enabled = true
    gl.shadowMap.type = PCFShadowMap
    gl.shadowMap.needsUpdate = true
  }, [gl])

  useEffect(() => {
    let gone = false
    const { setWorld } = useTestDrive.getState()
    const anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy())
    let envMap: Texture | null = null
    let bounceMap: Texture | null = null
    setWorld({ state: 'loading', message: 'Loading the island…' })

    ;(async () => {
      let manifest: WorldManifest
      let atmo: Atmosphere
      try {
        ;[manifest, atmo] = await Promise.all([loadJson<WorldManifest>('world.json'), loadJson<Atmosphere>('atmosphere.json')])
      } catch {
        setWorld({ state: 'missing', message: 'The island is not built: world/export is missing (run world/build.py).' })
        return
      }
      if (gone) return
      atmosphere.current = atmo

      // Sky, fog and light first, so the view is right while the land streams in.
      // three adds fog after tone mapping: give it the tone-mapped colour (see agx), as the sky's horizon shows.
      const fogColour = linear(agx(atmo.fog.colour, atmo.tone_mapping.exposure))
      const fog = new FogExp2(0xffffff, atmo.fog.density)
      fog.color.copy(fogColour)
      scene.fog = fog
      scene.background = fogColour
      gl.toneMappingExposure = atmo.tone_mapping.exposure
      const dome = skyDome(atmo)
      sky.current = dome
      scene.add(dome)
      hemi.color.copy(linear(atmo.ambient.sky))
      hemi.groundColor.copy(linear(atmo.ambient.ground))
      hemi.intensity = atmo.ambient.intensity
      sun.color.copy(linear(atmo.sun.colour))
      sun.intensity = atmo.sun.intensity
      const half = atmo.sun.shadow.frustum_m / 2
      Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 400 })
      sun.shadow.camera.updateProjectionMatrix()
      sun.shadow.mapSize.set(atmo.sun.shadow.map_size, atmo.sun.shadow.map_size)
      sun.shadow.bias = atmo.sun.shadow.bias
      sun.shadow.normalBias = atmo.sun.shadow.normal_bias
      sun.shadow.radius = 2
      envMap = skyEnvironment(gl, atmo)
      bounceMap = skyEnvironment(gl, atmo, true)

      try {
        const { material } = terrainMaterial(manifest, TERRAIN_LOOK, anisotropy)
        const terrain = new Terrain(manifest, material)
        const [, objects, scatterGltf, scatterFile] = await Promise.all([
          terrain.load(),
          loadGlb(manifest.objects.file),
          loadGlb('scatter.glb'),
          loadJson<ScatterFile>('scatter.json'),
        ])
        if (gone) {
          terrain.dispose()
          return
        }
        setUpObjects(objects.scene, envMap, anisotropy, bounceMap)
        const objectNodes: Loaded['objectNodes'] = []
        objects.scene.traverse((o) => {
          const mesh = o as Mesh
          if (!mesh.isMesh) return
          mesh.geometry.computeBoundingSphere()
          const s = mesh.geometry.boundingSphere!
          objectNodes.push({ mesh, centre: s.center.clone(), radius: s.radius })
        })
        const scatter = new Scatter(scatterFile, scatterGltf, anisotropy)
        island.add(terrain.group, objects.scene, scatter.group)
        const [sx, sy, sz] = atmo.sun.direction_gltf
        loaded.current = { terrain, scatter, objects: objects.scene, objectNodes, sun: new Vector3(sx, sy, sz).normalize() }
        setWorld({ state: 'ready', message: '' })
      } catch (e) {
        console.error(e)
        setWorld({ state: 'error', message: `The island could not be loaded: ${(e as Error).message}` })
      }
    })()

    return () => {
      gone = true
      const l = loaded.current
      loaded.current = null
      if (l) {
        island.remove(l.terrain.group)
        l.terrain.dispose()
        l.scatter?.dispose()
        if (l.objects) island.remove(l.objects)
      }
      if (sky.current) {
        scene.remove(sky.current)
        sky.current.geometry.dispose()
        sky.current = null
      }
      envMap?.dispose()
      bounceMap?.dispose()
      island.clear()
      useTestDrive.getState().setWorld({ state: 'idle', message: '', stats: null })
      ;(window as { __worldStats?: unknown }).__worldStats = undefined
      ;(window as { __three?: unknown }).__three = undefined
    }
  }, [gl, scene, island, sun, hemi])

  const q = useMemo(() => new Quaternion(), [])
  const v = useMemo(() => new Vector3(), [])
  const cam = useMemo(() => new Vector3(), [])
  const timing = useRef({ ms: 16.7, sent: 0 })

  useFrame(({ camera }, delta) => {
    const { car, setWorld } = useTestDrive.getState()
    // The island under the car: turn it so the car's heading points along +Z, then move the car's place to the origin.
    q.setFromAxisAngle(Y, car.heading - Math.PI)
    island.quaternion.copy(q)
    island.position.copy(toGltf(car.x, car.y, car.z, v).applyQuaternion(q).negate())
    island.updateMatrixWorld()
    if (sky.current) sky.current.position.copy(camera.position)

    const l = loaded.current
    if (!l) return
    // The sun's direction turns with the island; its shadow box stays round the car.
    sun.position.copy(l.sun).applyQuaternion(q).multiplyScalar(150)
    sun.target.position.set(0, 0, 0)
    sun.target.updateMatrixWorld()

    // The camera in build axes, for the levels of detail and the scatter.
    island.worldToLocal(cam.copy(camera.position))
    const bx = cam.x
    const by = -cam.z
    const t0 = performance.now()
    l.terrain.update(bx, by)
    l.scatter?.update(bx, by)
    const drawM = 1000
    for (const n of l.objectNodes) {
      const d = Math.hypot(n.centre.x - cam.x, n.centre.z - cam.z) - n.radius
      n.mesh.visible = d < drawM
    }
    const updateMs = performance.now() - t0

    // Debug readout and the numbers for screenshots: last frame's draws (shadow pass included) and time.
    const t = timing.current
    t.ms += (delta * 1000 - t.ms) * 0.05
    const now = performance.now()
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
        chunksPerLevel: ts.chunksPerLevel,
        pagesLoaded: ts.pagesLoaded,
      }
      setWorld({ stats })
      ;(window as { __worldStats?: unknown }).__worldStats = {
        ...stats,
        updateMs: Math.round(updateMs * 100) / 100,
        pagesLoading: ts.pagesLoading,
        scatterInstances: l.scatter?.instances ?? 0,
        settled: l.terrain.settled,
        camera: [Math.round(bx * 10) / 10, Math.round(by * 10) / 10, Math.round(cam.y * 10) / 10],
        drawables: drawables(scene, island),
      }
      // For scripts that measure the drawing (performance checks): the renderer, scene and camera.
      ;(window as { __three?: unknown }).__three = { gl, scene, camera }
    }
  })

  return (
    <>
      <primitive object={hemi} />
      <primitive object={sun} />
      <primitive object={sun.target} />
      <primitive object={island} />
      <WorldBoards island={island} />
    </>
  )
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
