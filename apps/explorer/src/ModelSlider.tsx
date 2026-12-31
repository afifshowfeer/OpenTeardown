import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { activeView, closeAll, Explorer, preloadModel, useStore, type ModelPack, type Opened, type Passing } from '@openteardown/core'
import type { Asked } from './address.ts'
import { AboutButton } from './About.tsx'
import InstallButton from './InstallButton.tsx'
import { loadAhead } from './install.ts'
import type { Offer } from './models.ts'

/** How long the next model's code may take before the page is given back (ms): a network that hangs can keep quiet for minutes. */
const LIMIT = 20_000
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

/** Little is to be loaded before it is asked for: a phone's memory is left to the model on show, and some networks cost by the megabyte. */
const sparing = () => window.matchMedia('(pointer: coarse)').matches
  || !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData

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
 * A model's code is loaded when it is first wanted. If it does not come, the model on show stays and a line says so.
 *
 * `asked` is what the address asks for, `first` the pack of the model it asked for as the page opened. `onGo` changes the address to
 * another model's, `onStay` back to what is open here, and `onOpened` is told what that is whenever it changes.
 */
export default function ModelSlider({ models, first, asked, onGo, onStay, onOpened, onAbout }: {
  models: Offer[]
  first: ModelPack
  asked: Asked
  onGo: (id: string) => void
  onStay: () => void
  onOpened: (open: Asked, partName: string | null) => void
  /** Opens the page's words. */
  onAbout: () => void
}) {
  const wanted = asked.model
  const [shown, setShown] = useState(wanted)
  /** The models whose code is here, by id. */
  const [packs, setPacks] = useState<Record<string, ModelPack>>({ [first.id]: first })
  /** The model whose code did not come. */
  const [failed, setFailed] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>('load')
  /** The last model that was drawn. */
  const [drawn, setDrawn] = useState<string | null>(null)
  const pages = useRef(new Map<string, HTMLDivElement>())
  /** The arrow the last change leaves the keyboard on: the one that leads back. */
  const landing = useRef<string | null>(null)
  /** The buttons' movement, which the models in the 3D views follow. */
  const clock = useRef<Animation | null>(null)
  const here = packs[shown]
  /** The model on its way, and the same once its code is here and it can come in. */
  const busy = wanted === shown ? null : wanted
  const coming = busy && packs[busy] ? busy : null
  const place = (id: string) => models.findIndex((m) => m.id === id)
  const side = coming && place(coming) < place(shown) ? -1 : 1

  useEffect(() => {
    if (!busy) return
    setFailed(null)
    if (packs[busy]) return
    let waiting = true
    const giveUp = (why: unknown) => {
      if (!waiting) return
      waiting = false
      console.error(`The code of ${busy} did not load:`, why)
      setFailed(busy)
      onStay()
    }
    const limit = setTimeout(giveUp, LIMIT, 'it takes too long')
    // One that comes too late is kept, for the next time the arrow is pressed.
    models.find((m) => m.id === busy)!.load().then((pack) => setPacks((all) => ({ ...all, [busy]: pack })), giveUp)
    return () => {
      waiting = false
      clearTimeout(limit)
    }
  }, [busy, packs, models, onStay])

  useEffect(() => {
    if (!coming) return
    // The explorers share one store: what was open or picked in the model that leaves is put back.
    closeAll(here.views)
    useStore.getState().reset()
    let patience = setTimeout(() => {
      patience = setTimeout(() => setDrawn(coming), GRACE)
    }, PATIENCE)
    return () => {
      clearTimeout(patience)
      setDrawn(null)
      setPhase('load')
    }
  }, [coming, here])

  // On a computer the models beside this one are loaded while nothing else goes on, so the arrow answers sooner.
  const settled = !busy && drawn === shown
  useEffect(() => {
    if (!settled || sparing()) return
    const at = models.findIndex((m) => m.id === here.id)
    const timer = setTimeout(() => {
      if (activeView(here.views)) return
      // One that does not load is not reported before somebody asks for it.
      for (const beside of [models[at - 1], models[at + 1]]) if (beside) loadAhead(beside.load).then(preloadModel, () => {})
    }, SETTLED)
    return () => clearTimeout(timer)
  }, [settled, here, models])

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
          <Page key={model.id} pack={packs[model.id]} className={enters ? `slide coming${moving ? '' : ' unseen'}` : 'slide'} asked={asked} busy={busy}
            passing={passing && (enters ? passing.in : passing.out)} bare={enters && phase !== 'settle'}
            before={models[place(model.id) - 1]} after={models[place(model.id) + 1]} onGo={onGo} onDrawn={setDrawn} onOpened={onOpened} onAbout={onAbout}
            hold={(page) => {
              if (page) pages.current.set(model.id, page)
              else pages.current.delete(model.id)
            }} />
        )
      })}
      {failed && (
        // A page load, not another try from here: some browsers remember for as long as a page is open that an import failed.
        <p className="load-failed" role="alert">
          <span>The {models[place(failed)].name} could not be loaded.</span>
          <a href={`${failed}/`}>Try again</a>
          <button aria-label="Hide this message" onClick={() => setFailed(null)}>×</button>
        </p>
      )}
    </div>
  )
}

function Page({ pack, className, asked, busy, passing, bare, before, after, onGo, onDrawn, onOpened, onAbout, hold }: {
  pack: ModelPack
  className: string
  asked: Asked
  /** The model on its way; with none, the page can be used. */
  busy: string | null
  passing: Passing | null
  bare: boolean
  before?: Offer
  after?: Offer
  onGo: (id: string) => void
  onDrawn: (id: string) => void
  onOpened: (open: Asked, partName: string | null) => void
  /** Opens the page's words. */
  onAbout: () => void
  hold: (page: HTMLDivElement | null) => void
}) {
  const { id } = pack
  const [seen, setSeen] = useState(false)
  const drawn = useCallback(() => {
    setSeen(true)
    onDrawn(id)
  }, [onDrawn, id])
  // While its model is on the screen and nothing is on its way, the page opens what the address asks for and the address follows it.
  const live = seen && !busy
  const opened = useCallback((open: Opened, partName: string | null) => onOpened({ model: id, ...open }, partName), [onOpened, id])
  const beside = (m?: Offer) => m && { name: m.name, busy: busy === m.id, go: () => onGo(m.id) }
  return (
    <div ref={hold} className={className} inert={!!busy}>
      <Explorer pack={pack} previous={beside(before)} next={beside(after)} onDrawn={drawn} passing={passing} bare={bare}
        headerExtra={<><AboutButton onPress={onAbout} /><InstallButton /></>} open={live ? asked : undefined} onOpened={live ? opened : undefined} />
    </div>
  )
}
