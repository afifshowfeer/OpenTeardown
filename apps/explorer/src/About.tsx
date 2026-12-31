import { useEffect, useRef, useState } from 'react'
import { Icon } from '@openteardown/core/controls'
import { SITE } from './address.ts'

/**
 * The page's own words (pages.ts), which the explorer takes the place of, in a window over it: what the open model or view is and how
 * it works, with links to the others. Those of the page that was opened are in the document from the start, for search engines too;
 * the others are fetched when they are asked for.
 */

/** The words of a page by its path on the site, `titan/gearbox/`; the start page's is empty. */
const known = new Map<string, string>()

/** The words of a page as the build wrote it; null for another one's: offline and in dev every address gets the start page. */
function wordsOf(page: Document, path: string) {
  const main = page.querySelector('.ot-static')
  if (!main || page.querySelector('link[rel=canonical]')?.getAttribute('href') !== SITE + path) return null
  const words = main.cloneNode(true) as Element
  words.querySelectorAll('.start-note, noscript').forEach((e) => e.remove())
  words.querySelectorAll('img').forEach((e) => e.setAttribute('loading', 'lazy'))
  return words.innerHTML
}

/** Keeps the words the page came with. To be called before the explorer takes their place. */
export function keepWords(path: string) {
  const words = wordsOf(document, path)
  if (words) known.set(path, words)
}

async function fetchWords(path: string, root: string) {
  const answer = await fetch(root + path)
  const words = answer.ok ? wordsOf(new DOMParser().parseFromString(await answer.text(), 'text/html'), path) : null
  if (!words) throw new Error(`There are no words for ${path || 'the start page'}`)
  known.set(path, words)
}

export function AboutButton({ onPress }: { onPress: () => void }) {
  return (
    <button className="head-button" aria-haspopup="dialog" aria-label="About" title="Read what this is and how it works" onClick={onPress}>
      <Icon name="help" />
      <span className="head-label">About</span>
    </button>
  )
}

/** `path` is the page of what is open, `root` the site's folder. */
export function About({ path, root, open, onClose }: { path: string; root: string; open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [, setCame] = useState(0)
  const [failed, setFailed] = useState(false)
  const words = known.get(path)

  useEffect(() => {
    if (!open) return dialog.current?.close()
    dialog.current?.showModal()
    dialog.current?.scrollTo(0, 0)
  }, [open])

  useEffect(() => {
    setFailed(false)
    if (!open || known.has(path)) return
    let over = false
    fetchWords(path, root).then(() => !over && setCame((n) => n + 1), () => !over && setFailed(true))
    return () => { over = true }
  }, [open, path, root])

  return (
    // The keys pressed here are not for the explorer: Escape would close the view behind it as well.
    <dialog ref={dialog} className="about" aria-label="About this page" onClose={onClose} onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}>
      <button className="about-close" aria-label="Close" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      {words ? <div className="about-words" dangerouslySetInnerHTML={{ __html: words }} />
        : <p className="about-words" role="status">{failed ? 'This text could not be loaded. It needs a connection.' : 'Loading…'}</p>}
    </dialog>
  )
}
