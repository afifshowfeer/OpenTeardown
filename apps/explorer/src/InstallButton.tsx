import { useState } from 'react'
import { Icon, useAway, useEscape } from '@openteardown/core/controls'
import { applyUpdate, install, useInstall } from './install.ts'

/**
 * Install the site as an app: the browser's own offer where there is one; on iPhone and iPad (no offer) a short how-to
 * for Share, Add to Home Screen. Hidden once running as the app. Also offers a waiting new version.
 */
export default function InstallButton() {
  const { canPrompt, installed, ios, update } = useInstall()
  const [help, setHelp] = useState(false)
  useEscape(help, () => setHelp(false))
  useAway(help, '.install-help, [aria-label="Install app"]', () => setHelp(false))
  return (
    <>
      {update && (
        <button className="head-button install-update" onClick={applyUpdate} aria-label="Update" title="A new version is ready: reload to use it">
          <Icon name="reset" />
          <span className="head-label">Update</span>
        </button>
      )}
      {!installed && canPrompt && (
        <button className="head-button" onClick={install} aria-label="Install app" title="Install OpenTeardown as an app: its own window and icon, opens offline">
          <Icon name="install" />
          <span className="head-label">Install app</span>
        </button>
      )}
      {!installed && !canPrompt && ios && (
        <button className="head-button" aria-expanded={help} onClick={() => setHelp(!help)} aria-label="Install app" title="Add OpenTeardown to the Home Screen">
          <Icon name="install" />
          <span className="head-label">Install app</span>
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
