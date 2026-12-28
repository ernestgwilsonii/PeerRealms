/** Somebody does everything that there is with nothing but a gamepad. */
import { everything } from '../everything.mjs'
import { Buttons } from '../hands.mjs'

export default story => everything(story, Buttons, 'realm:practice-only-gamepad')
