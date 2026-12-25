import { createTouchPrefs } from '@openteardown/drive/ui/touchPrefs.ts'

export { CAN_BUZZ, TOUCH } from '@openteardown/drive/ui/touchPrefs.ts'

/** The truck's touch choices: the 900° wheel or tilting the phone, the buzzes, and whether its how-to-drive card has been seen. */
export const useTouchPrefs = createTouchPrefs('openteardown-titan-touch')
