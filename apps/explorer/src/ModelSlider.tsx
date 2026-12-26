import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { activeView, closeAll, Explorer, preloadModel, useStore, type ModelPack, type Passing } from '@openteardown/core'
import InstallButton from './InstallButton.tsx'

/** How long the arrow waits for the next model to be drawn before the change starts anyway (ms). */
const PATIENCE = 3000
/** A little longer, counted after it: a slow phone may be building the model just then, and would stop and start on the way. */
const GRACE = 1500
/** How long a model is on show before the ones beside it are loaded (ms). */
const SETTLED = 1500
const SLIDE = { duration: 1100, easing: 'cubic-bezier(0.45, 0, 0.2, 1)' }
/** What goes with the model as it moves; its name and the parts list change in place, one after the other. */
const SLIDES = '.systems, .view-tools, .turn, .breadcrumb, .paint-panel, aside'
const FADES = 'header > .title, header > .notice, #parts-list'

/**
 * How one model takes another's place: the next is loaded and drawn, unseen ('load'); it is put out of sight at the side
 * ('stage'); both move ('go'); the next one's own floor and background come on over the same ones ('settle').
 */
type Phase = 'load' | 'stage' | 'go' | 'settle'

/** Calls back once the 3D views have drawn what was last asked of them. */
function afterFrames(then: () => void) {
  let left = 4
  let frame = requestAnimationFrame(function next() {
    if (--left) frame = requestAnimationFrame(next)
    else then()
  })
  return () => cancelAnimationFrame(frame)
}

/**
 * The site's one page: a model's explorer, and an arrow at the edge to the model beside it (2026-12-26, in place of a page
 * to choose from). The studio stays as it is: the model on show moves out across its floor, in 3D, its buttons with it, and
 * the next one comes in from the other side. Two explorers do it, the one that comes in on top with no floor or background
 * of its own until it is in place. Only the model on show is mounted the rest of the time.
 *
 * `wanted` is the model the address asks for; `onGo` changes the address.
 */
export default function ModelSlider({ models, wanted, onGo }: { models: ModelPack[]; wanted: string; onGo: (id: string) => void }) {
  const [shown, setShown] = useState(wanted)
  const [phase, setPhase] = useState<Phase>('load')
  /** The last model that was drawn. */
  const [drawn, setDrawn] = useState<string | null>(null)
  const pages = useRef(new Map<string, HTMLDivElement>())
  /** The arrow the last change leaves the keyboard on: the one that leads back. */
  const landing = useRef<string | null>(null)
  /** The buttons' movement, which the models in the 3D views follow. */
  const clock = useRef<Animation | null>(null)
  const coming = wanted === shown ? null : wanted
  const place = (id: string) => models.findIndex((m) => m.id === id)
  const side = coming && place(coming) < place(shown) ? -1 : 1

  useEffect(() => {
    if (!coming) return
    // The explorers share one store: what was open or picked in the model that leaves is put back.
    closeAll(models.find((m) => m.id === shown)!.views)
    useStore.getState().reset()
    let patience = setTimeout(() => {
      patience = setTimeout(() => setDrawn(coming), GRACE)
    }, PATIENCE)
    return () => {
      clearTimeout(patience)
      setDrawn(null)
      setPhase('load')
    }
  }, [coming, shown, models])

  // On a computer the models beside this one are loaded while nothing else goes on, so the arrow answers sooner. A phone's
  // memory is left to the model on show.
  const settled = !coming && drawn === shown
  useEffect(() => {
    if (!settled || window.matchMedia('(pointer: coarse)').matches) return
    const at = models.findIndex((m) => m.id === shown)
    const timer = setTimeout(() => {
      if (activeView(models[at].views)) return
      for (const beside of [models[at - 1], models[at + 1]]) if (beside) preloadModel(beside)
    }, SETTLED)
    return () => clearTimeout(timer)
  }, [settled, shown, models])

  const ready = coming !== null && drawn === coming
  useEffect(() => {
    if (!ready) return
    if (phase === 'load') setPhase('stage')
    if (phase === 'stage') return afterFrames(() => setPhase('go'))
    if (phase === 'settle') return afterFrames(() => {
      landing.current = side > 0 ? '.turn.previous' : '.turn.next'
      setShown(coming)
    })
  }, [ready, phase, coming, side])

  const moving = ready && (phase === 'go' || phase === 'settle')
  useLayoutEffect(() => {
    if (!moving) return
    const [leaving, entering] = [pages.current.get(shown)!, pages.current.get(coming)!]
    const far = side * leaving.clientWidth
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timing: KeyframeAnimationOptions = { ...SLIDE, ...(still && { duration: 0 }), fill: 'both' }
    const all = (page: HTMLElement, what: string, frames: PropertyIndexedKeyframes) =>
      [...page.querySelectorAll(what)].map((e) => e.animate(frames, timing))
    const main = entering.animate({ opacity: [1, 1] }, timing)
    const others = [
      ...all(leaving, SLIDES, { transform: ['none', `translateX(${-far}px)`] }),
      ...all(entering, SLIDES, { transform: [`translateX(${far}px)`, 'none'] }),
      ...all(leaving, FADES, { opacity: [1, 0, 0] }),
      ...all(entering, FADES, { opacity: [0, 0, 1] }),
    ]
    clock.current = main
    main.onfinish = () => setPhase('settle')
    return () => {
      main.onfinish = null
      clock.current = null
      for (const a of [main, ...others]) a.cancel()
    }
  }, [moving, coming, shown, side])
  // Once the page that came in can be used again.
  useLayoutEffect(() => {
    if (landing.current) pages.current.get(shown)?.querySelector<HTMLElement>(landing.current)?.focus({ preventScroll: true })
    landing.current = null
  }, [shown])

  const underWay = ready && phase !== 'load'
  const passing = useMemo(() => {
    if (!underWay) return null
    const progress = () => clock.current?.effect?.getComputedTiming().progress ?? 0
    return { out: { enter: false, side, progress } as Passing, in: { enter: true, side, progress } as Passing }
  }, [underWay, side])

  return (
    <div className="slider">
      {models.filter((m) => m.id === shown || m.id === coming).map((model) => {
        const enters = model.id === coming
        return (
          <Page key={model.id} model={model} className={enters ? `slide coming${moving ? '' : ' unseen'}` : 'slide'} still={!coming} busy={coming}
            passing={passing && (enters ? passing.in : passing.out)} bare={enters && phase !== 'settle'}
            before={models[place(model.id) - 1]} after={models[place(model.id) + 1]} onGo={onGo} onDrawn={setDrawn}
            hold={(page) => {
              if (page) pages.current.set(model.id, page)
              else pages.current.delete(model.id)
            }} />
        )
      })}
    </div>
  )
}

function Page({ model, className, still, busy, passing, bare, before, after, onGo, onDrawn, hold }: {
  model: ModelPack
  className: string
  /** Nothing is on its way: the page can be used. */
  still: boolean
  /** The model on its way. */
  busy: string | null
  passing: Passing | null
  bare: boolean
  before?: ModelPack
  after?: ModelPack
  onGo: (id: string) => void
  onDrawn: (id: string) => void
  hold: (page: HTMLDivElement | null) => void
}) {
  const drawn = useCallback(() => onDrawn(model.id), [onDrawn, model.id])
  const beside = (m?: ModelPack) => m && { name: m.name, busy: busy === m.id, go: () => onGo(m.id) }
  return (
    <div ref={hold} className={className} inert={!still}>
      <Explorer pack={model} previous={beside(before)} next={beside(after)} onDrawn={drawn} passing={passing} bare={bare} headerExtra={<InstallButton />} />
    </div>
  )
}
