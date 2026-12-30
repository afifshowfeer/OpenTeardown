import { useState } from 'react'
import Icon from '../controls/Icon.tsx'

/**
 * Sends the page's address, which stands for what is open: through the device's own share sheet where there is one, else by
 * copying it, which is said on the page and to a screen reader.
 */
export default function Share() {
  const [said, setSaid] = useState('')
  const share = async () => {
    const url = location.href
    setSaid('')
    try {
      if (navigator.share) return await navigator.share({ title: document.title, url })
      await navigator.clipboard.writeText(url)
      setSaid('Link copied')
    } catch (e) {
      // The visitor closed the sheet; or neither is allowed here, and the link is there to be copied by hand.
      if ((e as Error).name !== 'AbortError') setSaid(`Copy this link: ${url}`)
    }
  }
  return (
    <div className="share">
      <button onClick={() => void share()} title="Send a link that opens this">
        <Icon name="share" />
        Share
      </button>
      <span role="status">{said}</span>
    </div>
  )
}
