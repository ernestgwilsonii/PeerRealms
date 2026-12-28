/** Somebody does everything that there is with nothing but the keyboard. */
import { everything } from '../everything.mjs'
import { Keys } from '../hands.mjs'

export default story => everything(story, Keys, 'realm:practice-only-keys')
