// Worker entry for wowforeverlink.com: bundles the hero illustration, the Cinzel fonts and the release notes.
import {handle, siteError} from './router.mjs'
import hero from './assets/hero.jpg'
import font from './assets/cinzel.woff2'
import display from './assets/cinzel-decorative.woff2'
import notes from '../docs/RELEASE-NOTES.md'

// The newest three releases checked at deploy time, one variable each.
export const bundledReleases = env => `[${[0, 1, 2].map(n => env[`VERIFIED_RELEASE_${n}`]).filter(Boolean)}]`

export default {async fetch(request, env, ctx) {
  try {
    return await handle(request, {
      hero, font, display, notes, files: env.ASSETS, cache: caches.default, version: env.DEPLOYMENT_VERSION?.id, releases: bundledReleases(env),
      waitUntil: task => ctx.waitUntil(task),
    })
  } catch {
    return siteError(request)
  }
}}
