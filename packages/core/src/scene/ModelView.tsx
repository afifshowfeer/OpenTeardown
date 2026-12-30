import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import {
  Box3,
  Color,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  Vector3,
} from 'three'
import { isInView, offsetFor, pathTo, resolvePick, selectedOffset, type Index } from '../data/hierarchy.ts'
import { picks, useStore } from '../store.ts'
import { activeView, useActiveView, type ModelPack, type Role } from '../views.ts'
import { currentPaint, finishOf, usePaint } from '../paint.ts'
import { Batches, hitsBatched, Posed } from './batches.ts'
import { glassy } from './glass.ts'
import { resetPose } from './keep.ts'
import { Outlines } from './outline.ts'
import { Samples, SEE_THROUGH } from './samples.ts'
import { useGlide } from './useGlide.ts'

/** Where the site serves the decoder for Draco-compressed models (apps/explorer/public/draco). */
const DRACO_DECODER = 'draco/'
const HOVER = new Color('#3aa0ff')
const SELECTED = new Color('#ff8a1f')
const PAPER = new Color('#ffffff')
const GLASS_INK = new Color('#b9ccff')
/** As near its place as a gliding part has to come to be there, m. */
const THERE = 1e-4
/** Time a frame may spend on the drawing's outlines, ms. */
const OUTLINING = 6

/** A material's clear coat, if it has one (only glTF materials that ask for it are made physical). */
const coatOf = (material: MeshStandardMaterial) => (material instanceof MeshPhysicalMaterial ? material.clearcoat : 0)

/** Whether an object is drawn: hidden parts (the body in a working view) must not catch the pointer. */
function shown(object: Object3D | null) {
  for (; object; object = object.parent) if (!object.visible) return false
  return true
}

/** Walks up from a hit mesh to the nearest node that the data knows about. */
function componentIdFor(index: Index, object: Object3D | null): string | null {
  while (object) {
    const component = index.byMesh.get(object.name)
    if (component) return component.id
    object = object.parent
  }
  return null
}

/** Loads a pack's model ahead of its being shown. */
export const preloadModel = (pack: ModelPack) => useGLTF.preload(pack.modelUrl, DRACO_DECODER)

/** Loads a pack's insides (ModelPack.insides) and hands them over; shows nothing itself. */
function Insides({ url, onLoad }: { url: string; onLoad: (scene: Object3D) => void }) {
  const { scene } = useGLTF(url, DRACO_DECODER)
  useEffect(() => onLoad(scene), [scene, onLoad])
  return null
}

/** Hangs a copy of the insides in the model, each top node under the node its extras name. Both must be at rest. */
function addInsides(root: Object3D, insides: Object3D) {
  root.updateMatrixWorld(true)
  const copy = insides.clone(true)
  copy.updateMatrixWorld(true)
  for (const node of [...copy.children]) {
    const under = root.getObjectByName(String(node.userData.under))
    if (under) under.attach(node)
    else console.warn(`Model has no node ${node.userData.under} for its inside part ${node.name}`)
  }
}

/**
 * The model itself: picking, highlighting, exploding, the drawing style, and each working view's rig. `moves` counts the frames in
 * which parts moved, for what follows them (the floor shadow).
 */
export default function ModelView({ index, pack, moves }: { index: Index; pack: ModelPack; moves: RefObject<number> }) {
  const gltf = useGLTF(pack.modelUrl, DRACO_DECODER)
  const views = pack.views
  const workingView = () => activeView(views) !== null
  const { view: working, xray } = useActiveView(views)
  const focusId = useStore((s) => s.focusId)
  const selectedId = useStore((s) => s.selectedId)

  // The insides, while something shows them. A view that has once asked keeps them until it closes, so turning its casings
  // see-through and back (the test drive's cameras) does not build the model again each time.
  const inner = pack.insides
  const asked = !!inner && (working ? inner.views.includes(working.id) || xray
    : [focusId, selectedId].some((id) => pathTo(index, id).some((c) => inner.components.includes(c.id))))
  const keptBy = useRef<string | null>(null)
  if (working && asked) keptBy.current = working.id
  else if (keptBy.current !== working?.id) keptBy.current = null
  const wanted = asked || keptBy.current !== null
  const [loaded, setLoaded] = useState<Object3D | null>(null)
  const insides = wanted ? loaded : null

  // Clone so that tinting and moving parts never mutates the cached asset.
  const { root, meshes, parts, centres, middle, paint } = useMemo(() => {
    const root = gltf.scene.clone(true)
    if (insides) addInsides(root, insides)
    const meshes: {
      mesh: Mesh
      material: MeshStandardMaterial
      base: MeshStandardMaterial
      /** The part it belongs to, after the assemblies above it. */
      path: string[]
      /** Glass: its reflections at full strength (1) or faded with the part (0). */
      shine: { value: number } | null
      /** Its role in each working view, by view id. */
      roles: Record<string, Role>
      /** Under one of the contrast roof's nodes (ModelPack.paints). */
      roofed: boolean
    }[] = []
    const roofNodes = new Set(pack.paints?.roof?.nodes ?? [])
    const underRoof = (o: Object3D | null) => {
      for (; o; o = o.parent) if (roofNodes.has(o.name)) return true
      return false
    }
    let paint: MeshStandardMaterial | null = null
    root.traverse((object) => {
      if (!(object instanceof Mesh)) return
      const base = object.material as MeshStandardMaterial
      if (base.name === pack.paintOver?.paint) paint = base
      const material = base.clone()
      object.material = material
      const roles = Object.fromEntries(views.map((view) => [view.id, view.role(object)]))
      const shine = base.transparent ? glassy(material) : null
      const roofed = base.name === pack.paints?.material && underRoof(object)
      // The test drive's copy groups colours by material name: the roof's paint is a colour of its own there.
      if (roofed) material.userData.paintGroup = 'roof'
      const path = pathTo(index, componentIdFor(index, object)).map((c) => c.id)
      meshes.push({ mesh: object, material, base, shine, path, roles, roofed })
    })
    const parts = [...index.byId.values()].flatMap((component) => {
      const object = component.meshName ? root.getObjectByName(component.meshName) : undefined
      if (!object) {
        if (component.meshName && (insides || !pack.insides)) console.warn(`Model has no node named ${component.meshName}`)
        return []
      }
      object.userData.home = object.position.clone()
      return [{ id: component.id, object }]
    })
    // Where each part sits, for working out which way it should jump out when picked.
    root.updateMatrixWorld(true)
    const centres = new Map(parts.map(({ id, object }) => {
      const box = new Box3().setFromObject(object)
      return [id, { centre: box.getCenter(new Vector3()), size: box.isEmpty() ? 0 : box.getSize(new Vector3()).length() }]
    }))
    const middle = new Box3().setFromObject(root).getCenter(new Vector3())
    return { root, meshes, parts, centres, middle, paint: paint as MeshStandardMaterial | null }
  }, [gltf.scene, insides, index, views, pack.insides, pack.paintOver, pack.paints])

  // What the pack adds to its model beyond the glTF (ModelPack.dress). Before a view's world is told of a new model: it dresses it as
  // well, on top of this.
  const gl = useThree((s) => s.gl)
  const invalidate = useThree((s) => s.invalidate)
  useLayoutEffect(() => pack.dress?.(root, gl, invalidate) ?? undefined, [pack, root, gl, invalidate])
  useLayoutEffect(() => {
    useStore.setState({ insidesShown: insides !== null })
  }, [insides])

  // The visitor's colour and roof (paint.ts).
  const picked = usePaint((s) => s.paint[pack.id])
  const roofOn = usePaint((s) => !!s.roof[pack.id])
  const finishes = useMemo(() => {
    const paints = pack.paints
    if (!paints) return null
    const body = finishOf(currentPaint(paints, picked))
    return { body, roof: roofOn && paints.roof ? finishOf(paints.roof.finish) : body }
  }, [pack.paints, picked, roofOn])

  const hoveredId = useStore((s) => s.hoveredId)
  const select = useStore((s) => s.select)
  const hover = useStore((s) => s.hover)
  const drawing = useStore((s) => s.drawing)

  // The model's pose in the scene, which the open view's rig may set (pitch, roll, bounce, a place in a world).
  // It sits above the model, so the model keeps its own frame. Left alone while the view is open; put back when
  // it closes, or when another opens.
  const pose = useMemo(() => new Posed(), [])
  const poseOwner = working?.id ?? null
  useLayoutEffect(() => () => resetPose(pose), [pose, poseOwner])

  // Parts that look alike are drawn together (batches.ts).
  const alone = !!working?.ownsModel
  const batches = useMemo(() => (alone ? null : new Batches(
    meshes.map(({ mesh, material, base, roofed }) => ({ mesh, material, base, batch: roofed ? 'roof' : '' })), root, pose)), [alone, meshes, root, pose])
  useLayoutEffect(() => {
    if (!batches) return
    pose.follow = batches.follow
    invalidate()
    return () => {
      pose.follow = null
      batches.dispose()
    }
  }, [batches, pose, invalidate])
  const { raycaster, camera, scene } = useThree()
  useLayoutEffect(() => hitsBatched(raycaster), [raycaster])
  // Pointing at a part draws it by itself, with a shader that nothing on the screen has used yet: made while nothing happens.
  useEffect(() => {
    if (!batches) return
    const timer = setTimeout(() => {
      const samples = new Group()
      samples.children = batches.samples()
      gl.compile(samples, camera, scene)
    }, 1500)
    return () => clearTimeout(timer)
  }, [batches, gl, camera, scene])

  const outlines = useMemo(() => new Outlines(meshes.map((m) => m.mesh)), [meshes])
  useFrame(() => {
    if (drawing && outlines.make(OUTLINING)) invalidate()
  })
  // What was made for a model that is no longer shown. Two frames later: the one that takes its place (with its insides in, say) uses
  // the same shaders, which would be thrown away and built anew if nothing used them in between.
  useEffect(() => () => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      outlines.dispose()
      for (const { material } of meshes) material.dispose()
    }))
  }, [meshes, outlines])

  useEffect(() => {
    // A working view shows only its own parts, with casings see-through if asked.
    const special = working !== null
    const over = pack.paintOver
    const unpainted = !special && focusId !== null && pathTo(index, focusId).some((c) => c.meshName === over?.unlessOpen)
    const repaint = new Set(over?.materials ?? [])
    for (const { mesh, material, base, shine, path, roles, roofed } of meshes) {
      const role = working ? roles[working.id] : null
      const componentId = path.at(-1)
      const dimmed = !special && focusId !== null && !(componentId && isInView(index, focusId, componentId))
      const ghost = special && xray && role === 'casing'
      mesh.visible = special ? role !== null : !(dimmed && focusId !== null && index.byId.get(focusId)?.isolate)
      const clear = dimmed || ghost || base.transparent
      if (material.transparent !== clear) {
        material.transparent = clear
        // Its shader is another one. Nothing else that changes here asks for that, so pointing at a part costs next to nothing.
        material.needsUpdate = true
      }
      material.opacity = dimmed ? 0.035 : ghost ? SEE_THROUGH.opacity : base.opacity
      material.depthWrite = dimmed || ghost ? false : base.depthWrite
      if (shine) shine.value = dimmed || ghost || drawing ? 0 : 1

      material.emissive.copy(base.emissive)
      material.emissiveIntensity = base.emissiveIntensity
      const isHovered = hoveredId !== null && path.includes(hoveredId)
      // A selected assembly is already framed and isolated, so only parts get tinted.
      const isSelected = selectedId !== null && selectedId !== focusId && path.includes(selectedId)
      if (!dimmed && (isHovered || isSelected)) {
        material.emissive.copy(isSelected ? SELECTED : HOVER)
        material.emissiveIntensity = 0.45
      }
      // Drawing style: flat paper-white surfaces, tinted glass and dark edges.
      const glass = base.transparent
      const painted = paint && repaint.has(base.name) && !unpainted ? paint : base
      const picked = finishes && base.name === pack.paints?.material ? (roofed ? finishes.roof : finishes.body) : null
      material.color.copy((picked ?? painted).color)
      material.metalness = (picked ?? painted).metalness
      material.roughness = (picked ?? painted).roughness
      // Lacquer: a ghosted or drawn part has none, or its highlights would stand in the air.
      const coat = coatOf(painted)
      if (material instanceof MeshPhysicalMaterial) material.clearcoat = drawing || dimmed || ghost ? 0 : coat
      if (drawing) {
        const tinted = !dimmed && (isHovered || isSelected)
        const paper = glass ? GLASS_INK : PAPER
        // A little lit grey keeps curved forms readable; dark materials sit a shade lower.
        const dark = base.color.r + base.color.g + base.color.b < 0.12
        material.color.setScalar(0.16)
        material.metalness = 0
        material.roughness = 1
        material.emissive.copy(tinted ? (isSelected ? SELECTED : HOVER) : paper)
        material.emissiveIntensity = tinted ? 0.85 : dark && !glass ? 0.42 : 0.72
      }

      outlines.show(mesh, drawing, dimmed)
      material.toneMapped = !drawing
    }
    invalidate()
  }, [meshes, outlines, paint, finishes, index, focusId, selectedId, hoveredId, drawing, working, xray, pack.paintOver, pack.paints, invalidate])

  // The rigs' own effects have run by now.
  useEffect(() => {
    useStore.setState({ insidesReady: insides !== null })
  }, [insides])

  // A view with a world of its own makes its shaders ahead: those of its casings too, solid and see-through (samples.ts).
  const world = working?.World ? working.id : null
  useEffect(() => {
    if (!world || !batches) return
    const samples = new Samples(meshes.filter((m) => m.roles[world] === 'casing'))
    pose.add(samples.group)
    // A model built anew once the world is there (its insides have come) takes over the shaders of the last one, which goes in a moment,
    // and has those that went with it made in the background.
    if (insides) gl.compile(pose, camera, scene)
    return () => void requestAnimationFrame(() => requestAnimationFrame(() => samples.dispose()))
  }, [world, batches, meshes, insides, pose, gl, camera, scene])

  const glide = useGlide((dt) => {
    const { focusId, exploded, selectedId } = useStore.getState()
    const k = 1 - Math.exp(-6 * dt)
    const goal = new Vector3()
    let moved = false
    for (const { id, object } of parts) {
      if (object.userData.rigged) {
        // A working view is moving it. One that has just closed lets go of it in the next frame.
        if (!workingView()) moved = true
        continue
      }
      goal.copy(object.userData.home as Vector3)
      const picked = id === selectedId && id !== focusId
      const offset = picked ? selectedOffset(index, focusId, id, exploded) ?? popOut(id, focusId) : offsetFor(index, focusId, id, exploded)
      if (offset) goal.add(new Vector3(...offset.direction).normalize().multiplyScalar(offset.distance))
      if (object.position.equals(goal)) continue
      if (object.position.distanceTo(goal) < THERE) object.position.copy(goal)
      else object.position.lerp(goal, k)
      moved = true
    }
    if (moved) moves.current++
    return moved
  })
  useEffect(() => glide(), [parts, working, glide])
  useEffect(() => useStore.subscribe((s, before) => {
    if (s.focusId !== before.focusId || s.selectedId !== before.selectedId || s.exploded !== before.exploded) glide()
  }), [glide])

  /** A picked part with no explode direction of its own jumps straight out from the middle of its assembly. */
  const popOut = (id: string, focusId: string | null) => {
    const part = centres.get(id)
    if (!part || part.size === 0) return null
    const from = (focusId && centres.get(focusId)?.centre) || middle
    const direction = part.centre.clone().sub(from)
    if (direction.lengthSq() < 1e-6) direction.set(0, 1, 0)
    return { direction: direction.toArray() as [number, number, number], distance: Math.min(0.45, 0.06 + 0.5 * part.size) }
  }

  /** The component this event refers to, or null so the ray can pass through. */
  const resolve = (event: ThreeEvent<PointerEvent | MouseEvent>) => {
    const hit = componentIdFor(index, event.object)
    return hit ? resolvePick(index, useStore.getState().focusId, hit) : null
  }
  /** The most specific named part under the pointer. */
  const exactPart = (event: ThreeEvent<PointerEvent>) => componentIdFor(index, event.object)

  return (
    <>
    {inner && wanted && <Suspense fallback={null}><Insides url={inner.url} onLoad={setLoaded} /></Suspense>}
    {views.map((view) => <view.Rig key={view.id} root={root} pose={pose} />)}
    <primitive object={pose}>
    {batches && <primitive object={batches.group} />}
    <primitive
      object={root}
      onPointerMove={(event: ThreeEvent<PointerEvent>) => {
        // The drive and steering views cannot be clicked into, so they name and light the exact part.
        if (!shown(event.object)) return // let the ray carry on to what is drawn behind
        const special = workingView()
        const part = exactPart(event)
        const id = special ? part : resolve(event)
        if (!id) return
        event.stopPropagation()
        const { hoveredId, hoveredPart } = useStore.getState()
        if (hoveredId !== id || hoveredPart !== part) hover(id, part)
      }}
      onPointerOut={() => hover(null)}
      onClick={(event: ThreeEvent<MouseEvent>) => {
        if (event.delta > 5) return // the pointer was dragging the camera
        if (workingView()) return // these views are for working the car
        if (!shown(event.object)) return
        const id = resolve(event)
        if (!id) return
        event.stopPropagation()
        picks.last = performance.now()
        select(index, id)
      }}
    />
    </primitive>
    </>
  )
}
