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

  if (error) return <p className="message">Could not load {pack.name}: {error}</p>
  if (!data || !index) return <p className="message">Loading {pack.name}…</p>
  const { model } = data

  return (
    <div className={immersive ? `app immersive${offerFullscreen ? ' offer-fullscreen' : ''}` : partsHidden ? 'app no-parts' : 'app'}>
      {!immersive && <header>
        {onHome && (
          <button className="parts-toggle" onClick={onHome} title="Choose another model">
            ← All models
          </button>
        )}
        <button className="parts-toggle" aria-pressed={!partsHidden} aria-controls="parts-list" onClick={toggleParts}
          title={partsHidden ? 'Show the parts list' : 'Hide the parts list'}>
          ☰ Parts
        </button>
        <button className={selectedId || working ? 'info-toggle has-info' : 'info-toggle'} aria-expanded={infoOpen}
          onClick={() => setInfoOpen(!infoOpen)}>
          ⓘ Info
        </button>
        <h1>{model.name}</h1>
        <p>
          {model.maker}
          {model.year ? ` · ${model.year}` : ''}
        </p>
        {model.notice && <p className="notice">{model.notice}</p>}
        {headerExtra}
      </header>}
      {!partsHidden && !immersive && (
        <nav id="parts-list" aria-label="Parts">
          <ComponentTree index={index} />
        </nav>
      )}
      <main>
        {!immersive && <Breadcrumb index={index} modelName={model.name} />}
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
            <Viewer index={index} pack={pack} />
          </ViewerBoundary>
        ) : (
          <p className="message">3D is not available on this device. Use the parts list.</p>
        )}
      </main>
      <aside id="readouts" aria-label={immersive ? 'Readouts' : 'Specifications'} className={infoOpen ? 'open' : undefined}>
        {model.notice && <p className="notice only-compact">{model.notice}</p>}
        {/* A closed drawer draws nothing: the figures change many times a second. */}
        {working ? (infoOpen || !immersive) && <working.Readouts /> : <SpecPanel index={index} sources={data.sources} />}
      </aside>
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
