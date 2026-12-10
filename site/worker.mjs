// Worker entry for wowforeverlink.com: bundles the hero illustration and the Cinzel font.
import {handle} from './router.mjs'
import hero from './assets/hero.jpg'
import font from './assets/cinzel.woff2'

export default {fetch: request => handle(request, {hero, font})}
