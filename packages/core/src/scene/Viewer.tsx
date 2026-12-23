import { Suspense, useRef, useState } from 'react'
import { enterFullscreen, TOUCH_SCREEN } from '../fullscreen.ts'
import { Canvas } from '@react-three/fiber'
import { ContactShadows, OrbitControls, useProgress } from '@react-three/drei'
import { canExplodeCar, hasChildren, pathTo, type Index } from '../data/hierarchy.ts'
import { picks, useStore } from '../store.ts'
import CameraRig, { HOME_POSITION, HOME_TARGET } from './CameraRig.tsx'
import ModelView from './ModelView.tsx'
import Stage from './Stage.tsx'
import Studio, { Floor } from './Studio.tsx'
import { closeAll, stageFor, useActiveView, type ModelPack } from '../views.ts'
import { PaintButton, PaintPanel } from '../ui/PaintPicker.tsx'

/** Plain DOM overlay, so loading never creates a second React root inside the canvas. */
function Loading() {
  const { active, progress } = useProgress()
  return active ? <div className="loading">Loading model… {Math.round(progress)}%</div> : null
}

export default function Viewer({ index, pack }: { index: Index; pack: ModelPack }) {
  const { focusId, hoveredId, hoveredPart, exploded, drawing, setExploded, toggleDrawing, reset } = useStore()
  const [pointer, setPointer] = useState({ x: 0, y: 0 })
  const [painting, setPainting] = useState(false)
  const back = useStore((s) => s.back)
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
      <Canvas camera={{ position: HOME_POSITION, fov: 35 }} dpr={[1, 2]}>
        <Stage stage={stage} drawing={drawing} />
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
          <ModelView index={index} pack={pack} />
          {stage.homeLighting && !drawing && !isolated && (
            <>
            <Floor />
            <ContactShadows position={[0, 0, 0]} opacity={0.55} scale={9} blur={2.4} far={2} frames={1} />
            </>
          )}
        </Suspense>
        <OrbitControls makeDefault target={HOME_TARGET} {...stage.orbit} />
        <CameraRig index={index} views={pack.views} />
      </Canvas>
      <Loading />
      {working && <working.Controls />}
      {hovered && (
        <div className="tooltip" style={{ left: pointer.x, top: pointer.y }}>
          <strong>{(part ?? hovered).name}</strong>
          {within.length > 0 && <span className="tooltip-path">in {within.join(' › ')}</span>}
          {part && part.id !== hovered.id && <span className="tooltip-path">Click to open {hovered.name}</span>}
        </div>
      )}
      {painting && !working?.immersive && <PaintPanel pack={pack} onClose={() => setPainting(false)} />}
      {!working?.immersive && <div className="toolbar">
        {pack.views.length > 0 && (
          <>
            <div className="toolbar-group" role="group" aria-label="Working views">
              {pack.views.map((view) => {
                const open = view === working
                return (
                  <button
                    key={view.id}
                    aria-pressed={open}
                    onClick={() => {
                      reset()
                      closeAll(pack.views)
                      if (!open) {
                        // A view that fills the screen, opened from a tap on a phone: full screen and landscape.
                        if (view.immersive && window.matchMedia(TOUCH_SCREEN).matches) void enterFullscreen(true)
                        view.store.getState().open()
                      }
                    }}
                  >
                    {open ? view.leave : view.label}
                  </button>
                )
              })}
            </div>
            <div className="toolbar-divider" aria-hidden="true" />
          </>
        )}
        <div className="toolbar-group" role="group" aria-label="View">
        <button disabled={working !== null || !canExplode} onClick={() => setExploded(!exploded)}>
          {exploded ? 'Assemble' : 'Explode'}
        </button>
        <button aria-pressed={drawing} onClick={toggleDrawing}>
          Drawing style
        </button>
        <button onClick={reset}>Reset view</button>
        <PaintButton pack={pack} open={painting} onToggle={() => setPainting(!painting)} />
        </div>
      </div>}
    </div>
  )
}
