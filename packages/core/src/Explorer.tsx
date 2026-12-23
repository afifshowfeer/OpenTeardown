import { Component, useEffect, useMemo, useState, type ReactNode } from 'react'
import { enterFullscreen, exitFullscreen, FULLSCREEN, TOUCH_SCREEN } from './fullscreen.ts'
import Icon from './controls/Icon.tsx'
import { tap } from './controls/tap.ts'
import { buildIndex } from './data/hierarchy.ts'
import { validateModel, type ModelFile } from './data/schema.ts'
import Viewer from './scene/Viewer.tsx'
import { useStore } from './store.ts'
import Breadcrumb from './ui/Breadcrumb.tsx'
import ComponentTree from './ui/ComponentTree.tsx'
import SpecPanel from './ui/SpecPanel.tsx'
import { closeAll, useActiveView, type ModelPack } from './views.ts'
import { openView } from './openView.ts'

function hasWebGL() {
  try {
    return !!document.createElement('canvas').getContext('webgl2')
  } catch {
    return false
  }
}

/** A phone, either way up: the lists become drawers over the 3D view. Matches the query in styles.css. */
const COMPACT = '(max-width: 800px), (max-height: 520px)'

class ViewerBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed) {
      return <p className="message">The 3D view could not load. The parts list and specifications still work.</p>
    }
    return this.props.children
  }
}

/**
 * The explorer for one model: parts list, 3D view, specifications, and the model's working views.
 * `onHome`, when given, adds a link back to the model picker; `headerExtra` goes at the end of the header (the site's
 * Install button).
 */
export default function Explorer({ pack, onHome, headerExtra }: { pack: ModelPack; onHome?: () => void; headerExtra?: ReactNode }) {
  const [data, setData] = useState<ModelFile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const webgl = useMemo(hasWebGL, [])
  const index = useMemo(() => (data ? buildIndex(data) : null), [data])
  const reset = useStore((s) => s.reset)
  const partsHidden = useStore((s) => s.partsHidden)
  const toggleParts = useStore((s) => s.toggleParts)
  const selectedId = useStore((s) => s.selectedId)
  const [infoOpen, setInfoOpen] = useState(false)

  // On a phone the parts list covers the car, so picking from it puts it away.
  useEffect(() => {
    const { partsHidden, toggleParts } = useStore.getState()
    if (selectedId && !partsHidden && window.matchMedia(COMPACT).matches) toggleParts()
  }, [selectedId])
  const { view: working } = useActiveView(pack.views)

  useEffect(() => {
    setData(null)
    fetch(pack.dataUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`Model data not found (${r.status})`)
        return r.json()
      })
      .then((json: ModelFile) => {
        const problems = validateModel(json)
        if (problems.length) throw new Error(problems.join('; '))
        setData(json)
      })
      .catch((e: Error) => setError(e.message))
    return () => {
      closeAll(pack.views)
      useStore.getState().reset()
    }
  }, [pack])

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
  // A working view's readouts are a drawer over the 3D view (2026-12-23, as the test drive has them), closed at first:
  // the controls and the car get the room.
  useEffect(() => setInfoOpen(false), [working])

  if (error) return <p className="message">Could not load {pack.name}: {error}</p>
  if (!data || !index) return <p className="message">Loading {pack.name}…</p>
  const { model } = data

  return (
    <div className={immersive ? `app immersive${offerFullscreen ? ' offer-fullscreen' : ''}` : `app${partsHidden ? ' no-parts' : ''}${working ? ' in-view' : ''}`}>
      {!immersive && <header>
        {/* Left, the way round the page: back to every model, and the parts list. Then what this is. Last, at the
            right, the site's own buttons and (on a phone) the drawer with the side panel. 2026-12-23. */}
        {onHome && (
          <button className="head-button" onClick={onHome} aria-label="All models" title="Choose another model">
            <Icon name="back" />
            <span className="head-label">All models</span>
          </button>
        )}
        <button className="head-button parts-toggle" aria-pressed={!partsHidden} aria-controls="parts-list" onClick={toggleParts}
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
          {/* In a working view its readouts have their own switch, with the view's tools. */}
          {!working && (
            <button className={selectedId ? 'head-button info-toggle has-info' : 'head-button info-toggle'} aria-expanded={infoOpen}
              aria-controls="readouts" onClick={() => setInfoOpen(!infoOpen)} title={infoOpen ? 'Hide the information' : 'Information on what is shown'}>
              <Icon name="info" />
              <span>Info</span>
            </button>
          )}
        </div>
      </header>}
      {!partsHidden && !immersive && (
        <nav id="parts-list" aria-label="Parts">
          <ComponentTree index={index} />
        </nav>
      )}
      <main>
        {!working && <Breadcrumb index={index} modelName={model.name} />}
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
          <ViewerBoundary>
            <Viewer index={index} pack={pack}
              readouts={working && !immersive ? { open: infoOpen, toggle: () => setInfoOpen((open) => !open) } : undefined} />
          </ViewerBoundary>
        ) : (
          <p className="message">3D is not available on this device. Use the parts list.</p>
        )}
      </main>
      <aside id="readouts" aria-label={working ? 'Readouts' : 'Specifications'} className={infoOpen ? 'open' : undefined}>
        {model.notice && <p className="notice only-compact">{model.notice}</p>}
        {/* A closed drawer draws nothing: the figures change many times a second. */}
        {working ? infoOpen && <working.Readouts />
          : <SpecPanel index={index} sources={data.sources} intro={<Welcome pack={pack} name={model.name} />} />}
      </aside>
    </div>
  )
}

/**
 * The side panel while nothing is picked (2026-12-23; it used to hold one grey line): what the model is, how to look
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
          <span><span className="by-mouse">Click</span><span className="by-touch">Tap</span> any part of the car to open it and read about it.</span>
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
