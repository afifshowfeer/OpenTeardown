import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Explorer } from '@openteardown/core'
import '@openteardown/core/styles.css'
import { MODELS } from './models.ts'
import ModelPicker from './ModelPicker.tsx'
import './site.css'
import InstallButton from './InstallButton.tsx'
import { registerServiceWorker } from './install.ts'

registerServiceWorker()

/**
 * `?model=<id>` opens a model; without it, the picker (or the only model, if there is just one). The car's own addresses
 * (`?testdrive=…`, from before there were two models: its scripts and pictures use them) still open the car
 * (TRUCK.md phase 9, *provisional*).
 */
function modelFromUrl() {
  const params = new URLSearchParams(location.search)
  const id = params.get('model') ?? (params.has('testdrive') ? 'aster-a1' : null)
  return MODELS.find((m) => m.id === id) ?? (MODELS.length === 1 ? MODELS[0] : null)
}

function Site() {
  const [model, setModel] = useState(modelFromUrl)
  useEffect(() => {
    const onPop = () => setModel(modelFromUrl())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const go = (id: string | null) => {
    history.pushState(null, '', id ? `?model=${id}` : location.pathname)
    setModel(id ? MODELS.find((m) => m.id === id) ?? null : null)
  }
  if (!model) return <ModelPicker models={MODELS} onOpen={go} extra={<InstallButton />} />
  return <Explorer key={model.id} pack={model} onHome={MODELS.length > 1 ? () => go(null) : undefined} headerExtra={<InstallButton />} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Site />
  </StrictMode>,
)
