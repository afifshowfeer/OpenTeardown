import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@openteardown/core/styles.css'
import { MODELS } from './models.ts'
import ModelSlider from './ModelSlider.tsx'
import './site.css'
import { registerServiceWorker } from './install.ts'

registerServiceWorker()

/**
 * `?model=<id>` opens a model; without it, the first one (the car, so its own addresses, `?testdrive=…`, from before there
 * were two models, open it too).
 */
function modelFromUrl() {
  const id = new URLSearchParams(location.search).get('model')
  return (MODELS.find((m) => m.id === id) ?? MODELS[0]).id
}

function Site() {
  const [model, setModel] = useState(modelFromUrl)
  useEffect(() => {
    const onPop = () => setModel(modelFromUrl())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  return <ModelSlider models={MODELS} wanted={model} onGo={(id) => {
    history.pushState(null, '', id === MODELS[0].id ? location.pathname : `?model=${id}`)
    setModel(id)
  }} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Site />
  </StrictMode>,
)
