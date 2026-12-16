/** Whether this browser can take the page full screen (an iPhone's Safari cannot, except for video). */
export const FULLSCREEN = typeof document !== 'undefined' && !!document.fullscreenEnabled

/** A touch screen with no mouse. */
export const TOUCH_SCREEN = '(hover: none) and (pointer: coarse)'

/**
 * Takes the page full screen and, if asked, turns it to landscape where the browser allows (Android). Must run
 * from a tap or click. Refusals are ignored: the view still fills the window.
 */
export async function enterFullscreen(landscape: boolean) {
  try {
    if (!document.fullscreenElement && FULLSCREEN) await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    if (landscape) {
      const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }
      await o.lock?.('landscape').catch(() => {})
    }
  } catch {
    // Not allowed here.
  }
}

export async function exitFullscreen() {
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
}
