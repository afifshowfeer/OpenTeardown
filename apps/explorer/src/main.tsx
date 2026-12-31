import { StrictMode, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@openteardown/core/styles.css'
import { hasWebGL, sameOpened, type ModelPack } from '@openteardown/core'
import { About, keepWords } from './About.tsx'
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

/** The page this one came as, by its path on the site; the start page's is empty. */
const CAME = document.querySelector('link[rel=canonical]')!.getAttribute('href')!.replace(SITE, '')
/** The page of what is open: a part has none of its own. */
const pathOf = (open: Asked) => addressOf({ ...open, part: null, within: null }, '', MODELS)

const read = () => readAddress(location.href, ROOT, MODELS)

/**
 * Keeps the page's address and title at what is open, and gives the path of its page on the site. An address that already stands
 * for it stays as it was written.
 */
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
  const path = home ? '' : pathOf(open)
  // For the browser's own Share button, which sends this one, and for search engines: the page's address, without the part.
  document.querySelector<HTMLLinkElement>('link[rel=canonical]')!.href = SITE + path
  return path
}

function Site({ first, start }: { first: ModelPack; start: Asked }) {
  /** What the address asked for last: as the page opened, by an arrow, or by the browser's Back and Forward. */
  const [asked, setAsked] = useState(start)
  /** What is open. */
  const open = useRef(start)
  const [path, setPath] = useState(CAME)
  const [about, setAbout] = useState(false)

  useEffect(() => {
    const onPop = () => setAsked(read())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const onOpened = useCallback((now: Asked, partName: string | null) => {
    open.current = now
    setPath(follow(now, partName))
  }, [])
  const onGo = useCallback((model: string) => {
    history.pushState(null, '', addressOf(whole(model), ROOT, MODELS, location.search))
    setAsked(whole(model))
  }, [])
  const onStay = useCallback(() => setAsked({ ...open.current }), [])

  const onAbout = useCallback(() => setAbout(true), [])
  const onClose = useCallback(() => setAbout(false), [])

  return (
    <>
      <ModelSlider models={MODELS} first={first} asked={asked} onGo={onGo} onStay={onStay} onOpened={onOpened} onAbout={onAbout} />
      <About path={path} root={ROOT} open={about} onClose={onClose} />
    </>
  )
}

/** The model the address asks for is loaded first; until then, and if it cannot be, the page's plain text stays. */
async function start() {
  const asked = read()
  const pack = await MODELS.find((m) => m.id === asked.model)!.load()
  // A view that fills the screen is not opened again by a reload (a link to a place in it is another matter, see openFromUrl):
  // a phone that has not the memory for the island reloads the page by itself, and would never get out of it.
  const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  const again = visit?.type === 'reload' && pack.views.find((v) => v.id === asked.view)?.immersive
  keepWords(CAME)
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Site first={pack} start={again ? whole(asked.model) : asked} />
    </StrictMode>,
  )
}

/** Puts a line with a button on top of the page's plain text. */
function say(text: string, button: string, onPress: () => void) {
  document.querySelector('.start-note')?.remove()
  const word = document.createElement('p')
  word.className = 'start-note'
  word.setAttribute('role', 'alert')
  const press = document.createElement('button')
  press.textContent = button
  press.onclick = onPress
  word.append(text, ' ', press)
  document.querySelector('.ot-static')?.prepend(word)
}

const begin = () => void start().catch((error) => {
  console.error('The explorer did not start:', error)
  say('The 3D explorer could not be loaded.', 'Try again', () => location.reload())
})

// Without 3D the plain text says more than the explorer can, and search engines may read the page this way: it keeps its own
// title, address and links. A link to a part goes to the parts list, which has it.
if (hasWebGL() || read().part) begin()
else say('3D is not available on this device.', 'Open the parts list', begin)
