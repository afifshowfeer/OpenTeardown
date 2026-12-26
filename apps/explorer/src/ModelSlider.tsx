import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { activeView, closeAll, Explorer, preloadModel, useStore, type ModelPack } from '@openteardown/core'
import InstallButton from './InstallButton.tsx'

/** How long the arrow waits for the next model to be drawn before its page slides in anyway, still loading (ms). */
const PATIENCE = 3000
/** How long a model is on show before the ones beside it are loaded (ms). */
const SETTLED = 1500
const SLIDE = { duration: 700, easing: 'cubic-bezier(0.45, 0, 0.15, 1)' }

/**
 * The site's one page: a model's explorer, and an arrow at the edge to the model beside it (2026-12-26, in place of a page
 * to choose from). The arrow slides the whole page, the 3D view and its buttons, out to one side while the next model's
 * comes in from the other. Only the model on show is mounted, except from the arrow's press to the end of the slide:
 * the next one is loaded and drawn out of sight first, so the slide itself has nothing to wait for.
 *
 * `wanted` is the model the address asks for; `onGo` changes the address.
 */
export default function ModelSlider({ models, wanted, onGo }: { models: ModelPack[]; wanted: string; onGo: (id: string) => void }) {
  const [shown, setShown] = useState(wanted)
  /** The model that is drawn and may slide in. */
  const [ready, setReady] = useState<string | null>(null)
  const pages = useRef(new Map<string, HTMLDivElement>())
  /** The arrow the last slide leaves the keyboard on: the one that leads back. */
  const landing = useRef<string | null>(null)
  const coming = wanted === shown ? null : wanted
  const place = (id: string) => models.findIndex((m) => m.id === id)

  useEffect(() => {
    if (!coming) return
    // The explorers share one store: what was open or picked in the model that leaves is put back.
    closeAll(models.find((m) => m.id === shown)!.views)
    useStore.getState().reset()
    const patience = setTimeout(() => setReady(coming), PATIENCE)
    return () => {
      clearTimeout(patience)
      setReady(null)
    }
  }, [coming, shown, models])

  // On a computer the models beside this one are loaded while nothing else goes on, so the arrow answers sooner. A phone's
  // memory is left to the model on show.
  const settled = !coming && ready === shown
  useEffect(() => {
    if (!settled || window.matchMedia('(pointer: coarse)').matches) return
    const at = models.findIndex((m) => m.id === shown)
    const timer = setTimeout(() => {
      if (activeView(models[at].views)) return
      for (const beside of [models[at - 1], models[at + 1]]) if (beside) preloadModel(beside)
    }, SETTLED)
    return () => clearTimeout(timer)
  }, [settled, shown, models])

  const sliding = coming !== null && ready === coming
  useLayoutEffect(() => {
    if (!sliding) return
    const [leaving, entering] = [pages.current.get(shown)!, pages.current.get(coming)!]
    const side = place(coming) > place(shown) ? 1 : -1
    const timing = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? { duration: 0 } : SLIDE
    const out = leaving.animate({ transform: ['none', `translateX(${-100 * side}%)`] }, { ...timing, fill: 'forwards' })
    const into = entering.animate({ transform: [`translateX(${100 * side}%)`, 'none'] }, { ...timing, fill: 'forwards' })
    into.onfinish = () => {
      landing.current = side > 0 ? '.turn.previous' : '.turn.next'
      setShown(coming)
    }
    return () => {
      into.onfinish = null
      out.cancel()
      into.cancel()
    }
  }, [sliding, coming, shown])
  // Once the page that came in can be used again.
  useLayoutEffect(() => {
    if (landing.current) pages.current.get(shown)?.querySelector<HTMLElement>(landing.current)?.focus({ preventScroll: true })
    landing.current = null
  }, [shown])

  return (
    <div className="slider">
      {models.filter((m) => m.id === shown || m.id === coming).map((model) => (
        <Page key={model.id} model={model} coming={model.id === coming} still={!coming} sliding={sliding} busy={coming}
          before={models[place(model.id) - 1]} after={models[place(model.id) + 1]} onGo={onGo} onReady={setReady}
          hold={(page) => {
            if (page) pages.current.set(model.id, page)
            else pages.current.delete(model.id)
          }} />
      ))}
    </div>
  )
}

function Page({ model, coming, still, sliding, busy, before, after, onGo, onReady, hold }: {
  model: ModelPack
  /** Mounted out of sight, about to slide in. */
  coming: boolean
  /** Nothing is on its way: the page can be used. */
  still: boolean
  /** On the move: the 3D view holds its picture, so the slide is smooth on a phone too. */
  sliding: boolean
  /** The model on its way. */
  busy: string | null
  before?: ModelPack
  after?: ModelPack
  onGo: (id: string) => void
  onReady: (id: string) => void
  hold: (page: HTMLDivElement | null) => void
}) {
  const drawn = useCallback(() => onReady(model.id), [onReady, model.id])
  const beside = (m?: ModelPack) => m && { name: m.name, busy: busy === m.id, go: () => onGo(m.id) }
  return (
    <div ref={hold} className={coming ? 'slide coming' : 'slide'} inert={!still}>
      <Explorer pack={model} previous={beside(before)} next={beside(after)} onDrawn={drawn} paused={sliding} headerExtra={<InstallButton />} />
    </div>
  )
}
