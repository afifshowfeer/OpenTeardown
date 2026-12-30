import { Fragment, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, useProgress } from '@react-three/drei'
import { canExplodeCar, hasChildren, pathTo, type Index } from '../data/hierarchy.ts'
import { picks, useStore } from '../store.ts'
import CameraRig from './CameraRig.tsx'
import FloorShadow from './FloorShadow.tsx'
import ModelView from './ModelView.tsx'
import Passage from './Passage.tsx'
import Stage from './Stage.tsx'
import Studio, { Floor } from './Studio.tsx'
import { CAR_SIZE, homeOf, stageFor, useActiveView, type ModelPack, type Passing } from '../views.ts'
import { leaveView, openView } from '../openView.ts'
import { PaintButton, PaintPanel } from '../ui/PaintPicker.tsx'
import Icon from '../controls/Icon.tsx'
import { canvasFor, graphicsChip } from '../chip.ts'

/** Plain DOM overlay, so loading never creates a second React root inside the canvas. What starts late takes nothing back. */
function Loading() {
  const { active, progress } = useProgress()
  const most = useRef(0)
  most.current = active ? Math.max(most.current, progress) : 0
  return active ? <div className="loading" role="status">Loading model… {Math.round(most.current)}%</div> : null
}

/** Tells of the browser taking the graphics away (memory runs short, the driver starts again), and of it giving them back. */
function Graphics({ onLost, onBack }: { onLost: () => void; onBack: () => void }) {
  const canvas = useThree((s) => s.gl.domElement)
  const says = useRef({ onLost, onBack })
  says.current = { onLost, onBack }
  useEffect(() => {
    const lost = () => says.current.onLost(), back = () => says.current.onBack()
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', back)
    // Gone before the canvas goes: that takes its own graphics away.
    return () => {
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', back)
    }
  }, [canvas])
  return null
}

/**
 * When the picture is drawn: at every refresh of the screen while a working view is open, and else only when something asks for it
 * (`invalidate`), as nothing in the explorer moves by itself. It stands before the view's World in the canvas: a world may pace the
 * drawing itself (the test drive's does), and puts back what it found before this has its say again.
 */
function Loop({ running }: { running: boolean }) {
  const setFrameloop = useThree((s) => s.setFrameloop)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    setFrameloop(running ? 'always' : 'demand')
    // A few more, in which the view that closed puts the parts back.
    invalidate(4)
  }, [running, setFrameloop, invalidate])
  return null
}

/**
 * The canvas keeps its last picture while the code of a view's world comes in: the view covers it, and what would be drawn (the model
 * in none of the explorer's light) wants shaders of its own, which stopped the page for seconds. A frame callback with a turn of its
 * own keeps R3F from drawing.
 */
function Hold() {
  useFrame(() => {}, 1)
  return null
}

/** Says once that the model is on the screen: it hangs beside the model, so its frames start when the model's do. */
function Drawn({ onDrawn }: { onDrawn: () => void }) {
  const invalidate = useThree((s) => s.invalidate)
  const frames = useRef(0)
  useEffect(() => invalidate(), [invalidate])
  useFrame(() => {
    // The first frames build the shaders and take the longest.
    if (++frames.current === 4) onDrawn()
    if (frames.current < 4) invalidate()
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
  const [painting, setPainting] = useState(false)
  const back = useStore((s) => s.back)
  const canvasDpr = useStore((s) => s.canvasDpr)
  const attempt = useStore((s) => s.attempt)
  const pressed = useRef({ x: 0, y: 0 })
  /** Counts the frames in which parts of the model moved: its shadow follows them. */
  const moves = useRef(0)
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
  // How sharp a picture this device can draw (one object, so each render passes the same).
  const fits = useMemo(() => canvasFor(graphicsChip().speed), [])
  const [drawn, setDrawn] = useState(false)
  const onScreen = () => {
    setDrawn(true)
    onDrawn?.()
  }
  const leave = () => leaveView(pack.views)
  // Nothing on the graphics card outlives a loss, so the canvas is made anew: when the graphics are back, or at the visitor's word. A
  // view's world is let go: it takes the most memory, and would be the next to stop.
  const [canvas, setCanvas] = useState(0)
  const [lost, setLost] = useState<{ from: string | null } | null>(null)
  const onLost = () => {
    setLost({ from: World ? working.leave.replace(/^Leave /, '') : null })
    if (World) leave()
  }
  const redraw = () => {
    setLost(null)
    setCanvas((n) => n + 1)
  }
  // The name tag goes with the pointer by itself: a move of the mouse draws nothing on the page anew. With the pointer elsewhere (or a
  // part of the list lit up by the keyboard) there is none: the list has the name.
  const tag = useRef<HTMLDivElement>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const placeTag = () => {
    const at = pointer.current
    if (tag.current) Object.assign(tag.current.style, at ? { left: `${at.x}px`, top: `${at.y}px`, visibility: '' } : { visibility: 'hidden' })
  }
  useLayoutEffect(placeTag, [hovered])

  return (
    <div
      className={working ? 'viewport driving' : 'viewport'}
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect()
        pointer.current = { x: e.clientX - box.left, y: e.clientY - box.top }
        placeTag()
      }}
      onPointerLeave={() => {
        pointer.current = null
        placeTag()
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
      {/* The pixel ratio a world asks for, or the screen's within what suits the chip (R3F applies it again on every render of this). */}
      <Canvas key={canvas} camera={{ position: home.position, fov: 35 }} dpr={canvasDpr ?? fits.dpr} gl={fits.gl} role="img"
        aria-label={working ? `${pack.name}: ${working.label}` : `3D model of the ${pack.name}. The Parts list opens its parts too.`}>
        <Graphics onLost={onLost} onBack={redraw} />
        <Loop running={working !== null} />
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
          <Suspense fallback={<Hold />}>
            <World key={`${working.id} ${attempt}`} />
          </Suspense>
        )}
        <Suspense fallback={null}>
          <Passage passing={passing}>
            <ModelView index={index} pack={pack} moves={moves} />
            {stage.homeLighting && !drawing && !isolated && <FloorShadow size={size} held={passing !== null} moves={moves} />}
          </Passage>
          <Drawn onDrawn={onScreen} />
          {stage.homeLighting && !drawing && !isolated && !bare && <Floor size={size} />}
        </Suspense>
        <OrbitControls makeDefault target={home.target} {...stage.orbit} {...(!working && { maxDistance: home.maxDistance })} />
        <CameraRig index={index} views={pack.views} home={home} />
      </Canvas>
      {/* With the whole model on show, whatever still loads is for later (the model beside it, say). */}
      {!(drawn && !working && !focusId) && !World && <Loading />}
      {lost && (
        <div className="graphics-lost" role="alert">
          <p>The 3D picture stopped: the browser took the graphics away. It does that when memory runs short.
            {lost.from && ` That also closed the ${lost.from}.`}</p>
          <button onClick={redraw}>Show it again</button>
        </div>
      )}
      {working && <working.Controls />}
      {hovered && (
        <div className="tooltip" ref={tag}>
          <strong>{(part ?? hovered).name}</strong>
          {within.length > 0 && <span className="tooltip-path">in {within.join(' › ')}</span>}
          {part && part.id !== hovered.id && <span className="tooltip-path">Click to open {hovered.name}</span>}
        </div>
      )}
      {painting && !working && <PaintPanel pack={pack} onClose={() => setPainting(false)} />}
      {!working?.immersive && (
        // The working views along the bottom (2026-12-23): a symbol over its name, the featured one (the test drive)
        // first and in colour, the rest in their groups. While a view is open the row moves to the top, slimmer, after
        // one way back to the whole model; the view's own controls then have the bottom.
        <div className={working ? 'systems in-view' : 'systems'} role="group" aria-label="Working views">
          {working && (
            <button className="systems-exit" data-view-exit aria-label={`Back to the ${pack.noun}: ${working.leave.toLowerCase()}`} title={`${working.leave} (Esc)`}
              onClick={leave}>
              <Icon name="back" />
              <span>{pack.noun[0].toUpperCase() + pack.noun.slice(1)}</span>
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
                : info.open ? 'Hide the information' : `About the ${pack.noun}, how to look round it, and the picked part`}>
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
          }} title={`Reset view: the whole ${pack.noun} again, from the start position`}>
            <Icon name="reset" />
            <span>Reset</span>
          </button>
        </div>
      )}
    </div>
  )
}
