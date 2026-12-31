import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useGLTF } from '@react-three/drei'
import { enterFullscreen, exitFullscreen, FULLSCREEN, TOUCH_SCREEN } from './fullscreen.ts'
import Icon from './controls/Icon.tsx'
import { tap } from './controls/tap.ts'
import { buildIndex, sayOpen, type Index } from './data/hierarchy.ts'
import { validateModel, type ModelFile } from './data/schema.ts'
import { firstVisit, markStarted } from './firstVisit.ts'
import { loadProblem } from './loadProblem.ts'
import Viewer from './scene/Viewer.tsx'
import { useStore } from './store.ts'
import Breadcrumb from './ui/Breadcrumb.tsx'
import ComponentTree from './ui/ComponentTree.tsx'
import SpecPanel from './ui/SpecPanel.tsx'
import { activeView, closeAll, useActiveView, type ModelPack, type Passing, type WorkingView } from './views.ts'
import { useOpened, type Opened } from './opened.ts'
import { openView } from './openView.ts'

export function hasWebGL() {
  try {
    return !!document.createElement('canvas').getContext('webgl2')
  } catch {
    return false
  }
}

/** A phone, either way up: the lists become drawers over the 3D view. Matches the query in styles.css. */
const COMPACT = '(max-width: 800px), (max-height: 520px)'

/** The 3D view, or once something in it has failed (a model or a view that did not arrive) a line that says so and a way to try again. */
class ViewerBoundary extends Component<{ pack: ModelPack; onFail?: () => void; children: ReactNode }, { failed: unknown }> {
  state = { failed: null }
  static getDerivedStateFromError(error: unknown) {
    return { failed: error ?? 'failed' }
  }
  componentDidCatch() {
    this.props.onFail?.()
  }
  retry = () => {
    // A view's code that did not arrive: the page does not ask for it a second time, only a new page does.
    if (/module|preload/i.test(String(this.state.failed))) return location.reload()
    const { modelUrl, insides, views } = this.props.pack
    // A failed download is remembered as a good one is, so it is forgotten first.
    for (const url of [modelUrl, insides?.url]) if (url) useGLTF.clear(url)
    closeAll(views)
    this.setState({ failed: null })
  }
  render() {
    if (!this.state.failed) return this.props.children
    return <Problem onRetry={this.retry}>The 3D view could not load. The parts list and specifications still work.</Problem>
  }
}

/** Without 3D no view can be opened by the page's address. */
const NO_VIEWS: WorkingView[] = []
/** Something that did not load, said at once, and the button that tries again. */
function Problem({ children, onRetry }: { children: ReactNode; onRetry: () => void }) {
  return (
    <div className="message" role="alert">
      <p>{children}</p>
      <button onClick={onRetry}>Try again</button>
    </div>
  )
}

/** The model beside this one, behind an arrow at the edge of the 3D view. `busy`: asked for, and on its way. */
export interface Beside { name: string; busy: boolean; go: () => void }

/**
 * The explorer for one model: parts list, 3D view, specifications, and the model's working views.
 * `previous` and `next`, when given, put an arrow to the model beside it at the left and right edge; `onDrawn` is called
 * once the model is on the screen (or will not be: an error, no 3D); `passing` moves the model across the floor as another takes
 * its place, and `bare` leaves out the floor and the background, for the page underneath to show; `headerExtra` goes at the end of the header (the
 * site's Install button). `open` is what the page's address asks for, given once the model is on the screen; `onOpened` is told what
 * is open whenever that changes (opened.ts).
 */
export default function Explorer({ pack, previous, next, onDrawn, passing, bare, headerExtra, open, onOpened }: {
  pack: ModelPack
  previous?: Beside
  next?: Beside
  onDrawn?: () => void
  passing?: Passing | null
  bare?: boolean
  headerExtra?: ReactNode
  open?: Opened
  onOpened?: (opened: Opened, partName: string | null) => void
}) {
  const [data, setData] = useState<ModelFile | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Goes up with each press of Try again. */
  const [attempt, setAttempt] = useState(0)
  const webgl = useMemo(hasWebGL, [])
  const index = useMemo(() => (data ? buildIndex(data) : null), [data])
  const reset = useStore((s) => s.reset)
  const partsHidden = useStore((s) => s.partsHidden)
  const toggleParts = useStore((s) => s.toggleParts)
  const selectedId = useStore((s) => s.selectedId)
  const [infoOpen, setInfoOpen] = useState(false)

  // On a phone the parts list covers the car, so picking from it puts it away. On a larger screen picking a part opens
  // the information drawer with its specifications (on a phone its Info switch gets a dot instead).
  useEffect(() => {
    if (!selectedId) return
    const { partsHidden, toggleParts } = useStore.getState()
    if (!window.matchMedia(COMPACT).matches) setInfoOpen(true)
    else if (!partsHidden) toggleParts()
  }, [selectedId])
  const { view: working } = useActiveView(pack.views)
  useOpened(webgl ? pack.views : NO_VIEWS, index, working, open, onOpened)

  useEffect(() => {
    let over = false
    setData(null)
    setError(null)
    fetch(pack.dataUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`Model data not found (${r.status})`)
        return r.json()
      })
      .then((json: ModelFile) => {
        const problems = validateModel(json)
        if (problems.length) throw new Error(problems.join('; '))
        if (!over) setData(json)
      })
      .catch((e: unknown) => {
        if (!over) setError(loadProblem(e))
      })
    return () => {
      over = true
      closeAll(pack.views)
      useStore.getState().reset()
    }
  }, [pack, attempt])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      closeAll(pack.views)
      reset()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [reset, pack])

  // Leaving a full-screen view leaves the browser's full screen too, and the readouts drawer starts closed. On a touch
  // screen, opening one takes the page full screen as well (2026-12-22: one exit, not a Leave and an Exit full screen
  // button side by side); it works when the view was opened by a tap, and is quietly refused otherwise.
  const immersive = !!working?.immersive
  const fullscreen = useFullscreen()
  useEffect(() => {
    setInfoOpen(false)
    if (!immersive) void exitFullscreen()
    else if (window.matchMedia(TOUCH_SCREEN).matches) void enterFullscreen(true)
  }, [immersive])
  const offerFullscreen = FULLSCREEN && !fullscreen
  // The information (the car's, or a working view's readouts) is a drawer over the 3D view (2026-12-23, as the test
  // drive has it), closed at first: the car gets the room.
  useEffect(() => setInfoOpen(false), [working])

  // Nothing will be drawn: whoever waits for the model need not.
  useEffect(() => {
    if (error || !webgl) onDrawn?.()
  }, [error, webgl, onDrawn])

  // How to start, for somebody who comes for the first time: not where a view or a part is open already.
  const [firstStep, setFirstStep] = useState(false)
  const shown = useCallback(() => {
    setFirstStep(!activeView(pack.views) && !useStore.getState().selectedId && firstVisit())
    onDrawn?.()
  }, [pack, onDrawn])
  useEffect(() => {
    if (!firstStep) return
    const started = () => {
      markStarted()
      setFirstStep(false)
    }
    window.addEventListener('pointerdown', started, true)
    window.addEventListener('keydown', started, true)
    return () => {
      window.removeEventListener('pointerdown', started, true)
      window.removeEventListener('keydown', started, true)
    }
  }, [firstStep])

  const arrows = <>
    {previous && <Turn way="previous" to={previous} />}
    {next && <Turn way="next" to={next} />}
  </>
  if (error) {
    return (
      <div className="app drawer no-parts">
        <main>
          <Problem onRetry={() => setAttempt((n) => n + 1)}>Could not load {pack.name}: {error}.</Problem>
          {arrows}
        </main>
      </div>
    )
  }
  if (!data || !index) return <p className="message" role="status">Loading {pack.name}…</p>
  const { model } = data

  return (
    <div className={immersive ? `app immersive${offerFullscreen ? ' offer-fullscreen' : ''}` : `app drawer${partsHidden ? ' no-parts' : ''}${working ? ' in-view' : ''}`}>
      {!immersive && <header>
        {/* Left, the parts list. Then what this is. Last, at the right, the site's own buttons (the
            information is a drawer, behind the Info switch in the view tools). 2026-12-23. */}
        <button className="head-button parts-toggle" aria-expanded={!partsHidden} aria-controls={partsHidden ? undefined : 'parts-list'} onClick={toggleParts}
          title={partsHidden ? 'Show the list of parts' : 'Hide the list of parts'}>
          <Icon name="parts" />
          <span>Parts</span>
        </button>
        <div className="title">
          <h1>{model.name}</h1>
          <p>
            {model.maker}
            {model.year ? ` · ${model.year}` : ''}
          </p>
        </div>
        {model.notice && <p className="notice">{model.notice}</p>}
        <div className="head-end">
          {headerExtra}
        </div>
      </header>}
      {!partsHidden && !immersive && (
        <nav id="parts-list" aria-label="Parts">
          <ComponentTree index={index} />
        </nav>
      )}
      <main>
        {!working && <Breadcrumb index={index} modelName={model.name} noun={pack.noun} />}
        {immersive && working && (
          // One exit (it leaves the browser's full screen too); a full-screen button only while not full screen; the
          // readouts drawer. Symbols, with their words for screen readers and on hover.
          <div className="immersive-bar">
            <button className="icon-button exit" aria-label={working.leave} title={`${working.leave} (Esc)`} {...tap(() => {
              closeAll(pack.views)
              reset()
            })}>
              <Icon name="close" />
            </button>
            <span className="immersive-spacer" />
            {offerFullscreen && (
              <button className="icon-button" aria-label="Full screen" title="Full screen (Esc comes back)"
                {...tap(() => void enterFullscreen(window.matchMedia(COMPACT).matches))}>
                <Icon name="fullscreen" />
              </button>
            )}
            <button className="icon-button" aria-label="Readouts" title={infoOpen ? 'Hide readouts' : 'Readouts'} aria-expanded={infoOpen}
              aria-controls="readouts" {...tap(() => setInfoOpen((open) => !open))}>
              <Icon name="readouts" />
            </button>
          </div>
        )}
        {webgl ? (
          <ViewerBoundary pack={pack} onFail={onDrawn}>
            <Viewer index={index} pack={pack} onDrawn={shown} passing={passing} bare={bare}
              info={immersive ? undefined : { open: infoOpen, toggle: () => setInfoOpen((open) => !open), news: !!selectedId && !working }} />
          </ViewerBoundary>
        ) : (
          <p className="message">3D is not available on this device. Use the parts list.</p>
        )}
        {!working && arrows}
        {!immersive && <FirstStep show={firstStep && !working} noun={pack.noun} />}
      </main>
      {/* Open it scrolls, also from the keyboard. */}
      <aside id="readouts" aria-label={working ? 'Readouts' : 'Specifications'} className={infoOpen ? 'open' : undefined} tabIndex={infoOpen ? 0 : undefined}>
        {model.notice && <p className="notice only-compact">{model.notice}</p>}
        {/* A closed drawer draws nothing: the figures change many times a second. */}
        {working ? infoOpen && <working.Readouts />
          : <SpecPanel index={index} model={model} sources={data.sources} intro={<Welcome pack={pack} name={model.name} />} />}
      </aside>
      <Announcer index={index} noun={pack.noun} view={working} />
    </div>
  )
}

/**
 * Tells a screen reader what was opened, picked or closed, which the picture only shows. It stays empty until something is, so the
 * page starts quietly.
 */
function Announcer({ index, noun, view }: { index: Index; noun: string; view: WorkingView | null }) {
  const focusId = useStore((s) => s.focusId)
  const selectedId = useStore((s) => s.selectedId)
  const spoken = useRef(false)
  const open = view ? `${view.label} view` : sayOpen(index, focusId, selectedId)
  if (open) spoken.current = true
  return <p className="only-read" role="status">{open ?? (spoken.current ? `The whole ${noun}` : '')}</p>
}

/** One line over the model on a first visit: nothing else there says that it can be turned and opened. Not over a part that is open. */
function FirstStep({ show, noun }: { show: boolean; noun: string }) {
  const open = useStore((s) => s.selectedId ?? s.focusId)
  return (
    <div className="first-step" role="status">
      {show && !open && (
        <p>
          Drag to turn the {noun}. <span className="by-mouse">Click</span><span className="by-touch">Tap</span> any part to open it.
        </p>
      )}
    </div>
  )
}

/** The arrow to the model beside this one, with its name. */
function Turn({ way, to }: { way: 'previous' | 'next'; to: Beside }) {
  return (
    <button className={`turn ${way}`} aria-label={`${way === 'next' ? 'Next' : 'Previous'} model: ${to.name}`} aria-busy={to.busy}
      title={`Go to the ${to.name}`} onClick={to.go}>
      <Icon name={way === 'next' ? 'forward' : 'back'} />
      <span>{to.name}</span>
    </button>
  )
}

/**
 * The Info drawer while nothing is picked (2026-12-23; it used to hold one grey line): what the model is, how to look
 * round it with a mouse or by touch, and the way into its working views, the featured one as a button.
 */
function Welcome({ pack, name }: { pack: ModelPack; name: string }) {
  const featured = pack.views.find((v) => v.featured)
  return (
    <div className="welcome">
      <h2>{name}</h2>
      <p>{pack.summary}</p>
      <h3>Getting started</h3>
      <ul className="hints">
        <li>
          <Icon name="pointer" />
          <span><span className="by-mouse">Click</span><span className="by-touch">Tap</span> any part of the {pack.noun} to open it and read about it.</span>
        </li>
        <li>
          <Icon name="rotate" />
          <span>Drag to turn it round. <span className="by-mouse">Scroll</span><span className="by-touch">Pinch</span> to zoom in and out.</span>
        </li>
        <li>
          <Icon name="parts" />
          <span>Or find a part by name in the Parts list.</span>
        </li>
        {pack.views.length > 0 && (
          <li>
            <Icon name="play" />
            <span>Pick a system along the bottom to watch it work.</span>
          </li>
        )}
      </ul>
      {featured && (
        <button className="welcome-cta" onClick={() => openView(pack.views, featured)}>
          {featured.icon}
          <span>{featured.label}</span>
        </button>
      )}
    </div>
  )
}

/** Whether the page is full screen now. */
function useFullscreen() {
  const [on, setOn] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement)
  useEffect(() => {
    const onChange = () => setOn(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  return on
}
