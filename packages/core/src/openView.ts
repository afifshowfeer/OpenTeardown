import { enterFullscreen, TOUCH_SCREEN } from './fullscreen.ts'
import { useStore } from './store.ts'
import { closeAll, type WorkingView } from './views.ts'

/**
 * Opens a working view from a tap or click (the toolbar, or the side panel's welcome): the explorer is put back, any
 * other view closed, and a view that fills the screen, opened on a phone, takes the page full screen and landscape.
 */
export function openView(views: WorkingView[], view: WorkingView) {
  useStore.getState().reset()
  closeAll(views)
  if (view.immersive && window.matchMedia(TOUCH_SCREEN).matches) void enterFullscreen(true)
  view.store.getState().open()
}

/** Closes the open working view and puts the explorer back. */
export function leaveView(views: WorkingView[]) {
  closeAll(views)
  useStore.getState().reset()
}
