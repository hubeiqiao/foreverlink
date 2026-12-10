// Worker entry for wowforeverlink.com: bundles the hero illustration and the Cinzel fonts.
import {handle} from './router.mjs'
import hero from './assets/hero.jpg'
import font from './assets/cinzel.woff2'
import display from './assets/cinzel-decorative.woff2'

export default {fetch: (request, env) => handle(request, {hero, font, display, files: env.ASSETS})}
