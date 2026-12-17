import { useState } from 'react'
import { applyUpdate, install, useInstall } from './install.ts'

/**
 * Install the site as an app: the browser's own offer where there is one; on iPhone and iPad (no offer) a short how-to
 * for Share, Add to Home Screen. Hidden once running as the app. Also offers a waiting new version.
 */
export default function InstallButton() {
  const { canPrompt, installed, ios, update } = useInstall()
  const [help, setHelp] = useState(false)
  return (
    <>
      {update && (
        <button className="parts-toggle install-update" onClick={applyUpdate} title="A new version is ready: reload to use it">
          ⟳ Update
        </button>
      )}
      {!installed && canPrompt && (
        <button className="parts-toggle" onClick={install} title="Install OpenTeardown as an app: its own window and icon, opens offline">
          ⤓ Install app
        </button>
      )}
      {!installed && !canPrompt && ios && (
        <button className="parts-toggle" aria-expanded={help} onClick={() => setHelp(!help)} title="Add OpenTeardown to the Home Screen">
          ⤓ Install app
        </button>
      )}
      {help && (
        <div className="install-help" role="dialog" aria-label="Install on iPhone or iPad">
          <p>In Safari, tap <strong>Share</strong> <span aria-hidden>(□↑)</span>, then <strong>Add to Home Screen</strong>.</p>
          <button onClick={() => setHelp(false)}>OK</button>
        </div>
      )}
    </>
  )
}
