/** The longest step a frame may take, s: after a stall things go on from where they were instead of leaping. */
const LONGEST = 0.1

/**
 * The time step of a frame, for anything that moves: never backwards, never longer than `most` seconds, and always a number.
 *
 * Use it in every frame callback. The browser's clock and React Three Fiber's do not always agree: when the test drive's frame pacer
 * takes the drawing over, or a page comes back from the background, a frame can be handed a step that is huge or runs backwards. An
 * easing given a step of minus a hundred seconds sends its part (or the camera) to "not a number", where it stays.
 */
export const frameStep = (delta: number, most = LONGEST) => (delta > 0 ? Math.min(delta, most) : 0)
