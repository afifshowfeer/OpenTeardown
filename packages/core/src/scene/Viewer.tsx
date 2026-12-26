import { Fragment, Suspense, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { ContactShadows, OrbitControls, useProgress } from '@react-three/drei'
import { canExplodeCar, hasChildren, pathTo, type Index } from '../data/hierarchy.ts'
import { picks, useStore } from '../store.ts'
import CameraRig from './CameraRig.tsx'
import ModelView from './ModelView.tsx'
import Passage from './Passage.tsx'
import Stage from './Stage.tsx'
import Studio, { Floor } from './Studio.tsx'
import { CAR_SIZE, homeOf, stageFor, useActiveView, type ModelPack, type Passing, type Size } from '../views.ts'
import { leaveView, openView } from '../openView.ts'
import { PaintButton, PaintPanel } from '../ui/PaintPicker.tsx'
import Icon from '../controls/Icon.tsx'

/** The canvas's pixel ratio: the screen's, at least 1 and at most 2 (one array, so each render passes the same). */
const DEFAULT_DPR: [number, number] = [1, 2]

/** Plain DOM overlay, so loading never creates a second React root inside the canvas. */
function Loading() {
  const { active, progress } = useProgress()
  return active ? <div className="loading">Loading model… {Math.round(progress)}%</div> : null
}

/**
 * The model's soft shadow on the floor. ContactShadows draws it anew each time it is rendered, and only rightly where the
 * model stands: `held` keeps the last one while the model moves across the floor.
 */
function Shadow({ size, held }: { size: Size; held: boolean }) {
  const last = useRef<ReactNode>(null)
  if (!held || !last.current) {
    last.current = <ContactShadows position={[0, 0, size.middle]} opacity={0.55} scale={9 * size.scale} blur={2.4} far={2} frames={1} />
  }
  return last.current
}

/** Says once that the model is on the screen: it hangs beside the model, so its frames start when the model's do. */
function Drawn({ onDrawn }: { onDrawn: () => void }) {
  const frames = useRef(0)
  useFrame(() => {
    // The first frames build the shaders and take the longest.
    if (++frames.current === 4) onDrawn()
  })
  return null
}

/**
 * `info`: the switch for the information drawer (the car's, or in a working view its readouts); the explorer keeps
 * whether it is open. `news` puts a dot on it: a picked part's specifications are in it.
 */
export default function Viewer({ index, pack, onDrawn, passing = null, bare = false, info }: {
  index: Index
  pack: ModelPack
  onDrawn?: () => void
  passing?: Passing | null
  bare?: boolean
  info?: { open: boolean; toggle: () => void; news?: boolean }
}) {
  const { focusId, hoveredId, hoveredPart, exploded, drawing, setExploded, toggleDrawing, reset } = useStore()
  const [pointer, setPointer] = useState({ x: 0, y: 0 })
  const [painting, setPainting] = useState(false)
  const back = useStore((s) => s.back)
  const canvasDpr = useStore((s) => s.canvasDpr)
  const pressed = useRef({ x: 0, y: 0 })
  const { view: working } = useActiveView(pack.views)
  const canExplode = focusId ? hasChildren(index, focusId) : canExplodeCar(index)
  const hovered = hoveredId ? index.byId.get(hoveredId) : null
  const part = hoveredPart ? index.byId.get(hoveredPart) : null
  // Where the part sits: the assemblies above it, from the top, without the part itself.
  const within = part ? pathTo(index, part.id).slice(0, -1).map((c) => c.name) : []
  // An assembly shown on its own has nothing around it, so it gets more light.
  const isolated = !!(working || (focusId && index.byId.get(focusId)?.isolate))
  // A view with a world of its own brings its own light and sky; a view may also move the camera itself.
  const stage = stageFor(working)
  const World = working?.World
  const size = pack.size ?? CAR_SIZE
  const home = useMemo(() => homeOf(size), [size])
  const [drawn, setDrawn] = useState(false)
  const onScreen = () => {
    setDrawn(true)
    onDrawn?.()
  }
  const leave = () => leaveView(pack.views)

  return (
    <div
      className={working ? 'viewport driving' : 'viewport'}
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect()
        setPointer({ x: e.clientX - box.left, y: e.clientY - box.top })
      }}
      onPointerDown={(e) => (pressed.current = { x: e.clientX, y: e.clientY })}
      onClick={(e) => {
        // A click on empty space (not a drag of the camera, not a button) puts things back.
        if (working || !(e.target instanceof HTMLCanvasElement)) return
        if (Math.hypot(e.clientX - pressed.current.x, e.clientY - pressed.current.y) > 5) return
        if (performance.now() - picks.last < 300) return
        back(index)
      }}
      style={{ cursor: hovered ? 'pointer' : 'grab' }}
    >
      {/* The pixel ratio a world asks for, or the screen's within 1 to 2 (R3F applies it again on every render of this). */}
      <Canvas camera={{ position: home.position, fov: 35 }} dpr={canvasDpr ?? DEFAULT_DPR}>
        <Stage stage={stage} drawing={drawing} bare={bare} />
        {stage.homeLighting && (
          <>
            {/* The drawing style is flat ink and paper: nothing to mirror, and the light it was drawn for. */}
            {!drawing && <Studio intensity={isolated ? 1.1 : 1.15} />}
            <hemisphereLight args={['#dfe8f5', '#20242c', drawing ? (isolated ? 3.2 : 1.4) : isolated ? 1.1 : 0.45]} />
            {isolated && <directionalLight position={[-1, 2, 6]} intensity={drawing ? 2.4 : 1.4} />}
            <directionalLight position={[5, 8, 4]} intensity={drawing ? 2.2 : 1.2} />
            <directionalLight position={[-6, 3, -5]} intensity={drawing ? 0.9 : 0.6} />
          </>
        )}
        {World && (
          <Suspense fallback={null}>
            <World key={working.id} />
          </Suspense>
        )}
        <Suspense fallback={null}>
          <Passage passing={passing}>
            <ModelView index={index} pack={pack} />
            {stage.homeLighting && !drawing && !isolated && (
              <Shadow size={size} held={passing !== null} />
            )}
          </Passage>
          <Drawn onDrawn={onScreen} />
          {stage.homeLighting && !drawing && !isolated && !bare && <Floor size={size} />}
        </Suspense>
        <OrbitControls makeDefault target={home.target} {...stage.orbit} {...(!working && { maxDistance: home.maxDistance })} />
        <CameraRig index={index} views={pack.views} home={home} />
      </Canvas>
      {/* With the whole model on show, whatever still loads is for later (the model beside it, say). */}
      {!(drawn && !working && !focusId) && <Loading />}
      {working && <working.Controls />}
      {hovered && (
        <div className="tooltip" style={{ left: pointer.x, top: pointer.y }}>
          <strong>{(part ?? hovered).name}</strong>
          {within.length > 0 && <span className="tooltip-path">in {within.join(' › ')}</span>}
          {part && part.id !== hovered.id && <span className="tooltip-path">Click to open {hovered.name}</span>}
        </div>
      )}
      {painting && !working && <PaintPanel pack={pack} onClose={() => setPainting(false)} />}
      {!working?.immersive && (
        // The working views along the bottom (2026-12-23): a symbol over its name, the featured one (the test drive)
        // first and in colour, the rest in their groups. While a view is open the row moves to the top, slimmer, after
        // one way back to the car; the view's own controls then have the bottom.
        <div className={working ? 'systems in-view' : 'systems'} role="group" aria-label="Working views">
          {working && (
            <button className="systems-exit" data-view-exit aria-label={working.leave} title={`${working.leave} (Esc)`} onClick={leave}>
              <Icon name="back" />
              <span>Car</span>
            </button>
          )}
          {pack.views.map((view, i) => {
            const open = view === working
            const before = pack.views[i - 1]
            const divider = !!before && (before.featured !== view.featured || (before.group ?? '') !== (view.group ?? ''))
            return (
              <Fragment key={view.id}>
                {divider && <span className="systems-divider" aria-hidden="true" />}
                <button className={view.featured ? 'system featured' : 'system'} data-view={view.id} aria-pressed={open}
                  aria-label={open ? view.leave : view.label}
                  title={open ? `${view.leave} (Esc)` : view.blurb ? `${view.label}: ${view.blurb}` : view.label}
                  onClick={() => {
                    if (open) return leave()
                    setPainting(false)
                    openView(pack.views, view)
                  }}
                >
                  {view.icon && <span className="system-icon">{view.icon}</span>}
                  <span className="system-label">{view.short ?? view.label}</span>
                </button>
              </Fragment>
            )
          })}
        </div>
      )}
      {!working?.immersive && (
        // How the car is shown, apart from what it does: a column of tools at the right edge, as 3D viewers keep them.
        // Taking it apart and the paint only with no view open; the information (a view's readouts); the drawing style
        // and the way home always.
        <div className="view-tools" role="toolbar" aria-label="View" aria-orientation="vertical">
          {info && (
            <button className={info.news && !info.open ? 'tool has-info' : 'tool'} data-tool={working ? 'readouts' : 'info'}
              aria-expanded={info.open} aria-controls="readouts"
              onClick={() => {
                setPainting(false)
                info.toggle()
              }}
              title={working ? (info.open ? 'Hide the readouts' : 'Show the readouts: the figures as it works')
                : info.open ? 'Hide the information' : 'About the car, how to look round it, and the picked part'}>
              <Icon name={working ? 'readouts' : 'info'} />
              <span>{working ? 'Readouts' : 'Info'}</span>
            </button>
          )}
          {!working && (
            <button className="tool" data-tool="explode" disabled={!canExplode} aria-pressed={exploded} onClick={() => setExploded(!exploded)}
              title={exploded ? 'Put the parts back together' : canExplode ? 'Pull the parts apart' : 'Nothing here to pull apart'}>
              <Icon name={exploded ? 'assemble' : 'explode'} />
              <span>{exploded ? 'Assemble' : 'Explode'}</span>
            </button>
          )}
          {!working && <PaintButton pack={pack} open={painting} onToggle={() => {
            if (!painting && info?.open) info.toggle() // the paint and the drawer open in the same place
            setPainting(!painting)
          }} />}
          <button className="tool" data-tool="drawing" aria-pressed={drawing} onClick={toggleDrawing}
            title={drawing ? 'Back to the rendered look' : 'Show it as a technical line drawing'}>
            <Icon name="drawing" />
            <span>Drawing</span>
          </button>
          <button className="tool" data-tool="reset" onClick={() => {
            reset()
            setPainting(false)
          }} title="Reset view: the whole car again, from the start position">
            <Icon name="reset" />
            <span>Reset</span>
          </button>
        </div>
      )}
    </div>
  )
}
