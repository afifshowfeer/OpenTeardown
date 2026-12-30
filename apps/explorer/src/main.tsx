import { StrictMode, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@openteardown/core/styles.css'
import { sameOpened, type ModelPack } from '@openteardown/core'
import { addressOf, readAddress, SITE, titleOf, whole, type Asked } from './address.ts'
import { MODELS } from './models.ts'
import ModelSlider from './ModelSlider.tsx'
import './site.css'
import { registerServiceWorker } from './install.ts'

registerServiceWorker()

/**
 * The folder the site is served from. Every page names it in its `<base>`, so whatever is loaded by a relative address (the
 * decoders, the island, the service worker) is found from any of them. In full from here on: the page's own address changes
 * while it is open.
 */
const ROOT = new URL('.', document.baseURI).href
document.querySelector('base')!.href = ROOT

/** The start page's title; the other pages' are the models' own (titleOf). */
const HOME = document.title

const read = () => readAddress(location.href, ROOT, MODELS)

/** Keeps the page's address and title at what is open. An address that already stands for it stays as it was written. */
function follow(open: Asked, partName: string | null) {
  const asked = read()
  if (asked.model !== open.model || !sameOpened(asked, open)) {
    try {
      history.replaceState(null, '', addressOf(open, ROOT, MODELS, location.search))
    } catch {
      // Safari takes a hundred changes in half a minute and then refuses for a while: the next one puts it right.
    }
  }
  const home = location.origin + location.pathname === ROOT && open.model === MODELS[0].id && sameOpened(open, whole(open.model))
  document.title = home ? HOME : titleOf(open, MODELS, partName)
  // For the browser's own Share button, which sends this one, and for search engines: the page's address, without the part.
  document.querySelector<HTMLLinkElement>('link[rel=canonical]')!.href = home ? SITE : addressOf({ ...open, part: null, within: null }, SITE, MODELS)
}

function Site({ first, start }: { first: ModelPack; start: Asked }) {
  /** What the address asked for last: as the page opened, by an arrow, or by the browser's Back and Forward. */
  const [asked, setAsked] = useState(start)
  /** What is open. */
  const open = useRef(start)

  useEffect(() => {
    const onPop = () => setAsked(read())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const onOpened = useCallback((now: Asked, partName: string | null) => {
    open.current = now
    follow(now, partName)
  }, [])
  const onGo = useCallback((model: string) => {
    history.pushState(null, '', addressOf(whole(model), ROOT, MODELS, location.search))
    setAsked(whole(model))
  }, [])
  const onStay = useCallback(() => setAsked({ ...open.current }), [])

  return <ModelSlider models={MODELS} first={first} asked={asked} onGo={onGo} onStay={onStay} onOpened={onOpened} />
}

/** The model the address asks for is loaded first; until then, and if it cannot be, the page's plain text stays. */
async function start() {
  const asked = read()
  const pack = await MODELS.find((m) => m.id === asked.model)!.load()
  // A view that fills the screen is not opened again by a reload (a link to a place in it is another matter, see openFromUrl):
  // a phone that has not the memory for the island reloads the page by itself, and would never get out of it.
  const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  const again = visit?.type === 'reload' && pack.views.find((v) => v.id === asked.view)?.immersive
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Site first={pack} start={again ? whole(asked.model) : asked} />
    </StrictMode>,
  )
}

start().catch((error) => {
  console.error('The explorer did not start:', error)
  const word = document.createElement('p')
  word.className = 'start-failed'
  word.setAttribute('role', 'alert')
  const again = document.createElement('button')
  again.textContent = 'Try again'
  again.onclick = () => location.reload()
  word.append('The 3D explorer could not be loaded. ', again)
  document.querySelector('.ot-static')?.prepend(word)
})
