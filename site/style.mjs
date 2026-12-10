// Look for wowforeverlink.com: warm near-black, one gold, modern sans headings, Cinzel only for the wordmark,
// game icons in gold-rimmed tiles (as in the README diagrams), layered shadows instead of borders.
// No scripts: tabs are radio inputs. Cinzel is self-hosted (OFL, site/assets/Cinzel-OFL.txt).
export const appIds = ['chatgpt', 'claude', 'workbuddy', 'doubao', 'qwen', 'kimi']
const tabRules = appIds.map(id => `
#app-${id}:checked ~ .tablist label[for="app-${id}"] { color: #1d1408; background: linear-gradient(180deg, var(--gold-hi), var(--gold)); box-shadow: inset 0 1px 0 rgba(255,250,230,.6), 0 4px 14px rgba(0,0,0,.35); }
#app-${id}:focus-visible ~ .tablist label[for="app-${id}"] { outline: 2px solid var(--gold); outline-offset: 2px; }
#app-${id}:checked ~ .panels .p-${id} { display: grid; }`).join('')

export const css = `
@font-face { font-family: "Cinzel Decorative"; font-style: normal; font-weight: 900; font-display: swap; src: url("/fonts/cinzel-decorative.woff2") format("woff2"); }
@font-face { font-family: "Cinzel"; font-style: normal; font-weight: 600 700; font-display: swap; src: url("/fonts/cinzel.woff2") format("woff2"); }
:root {
  color-scheme: dark;
  --bg: #0c0a08; --raise: #15120e; --panel: #1a1611; --well: #090806;
  --ink: #f5efe3; --soft: #b9ae9a; --mute: #877c69;
  --gold: #e7c27c; --gold-hi: #f8e0a4; --gold-lo: #b88a3e; --frame: #7d6236;
  --ok: #9fd39a; --warn: #f19a83;
  --gold-dim: rgba(231,194,124,.10); --edge: rgba(231,194,124,.40); --hair: rgba(240,220,180,.09);
  --lift: 0 0 0 1px var(--hair), inset 0 1px 0 rgba(255,240,210,.04), 0 1px 2px rgba(0,0,0,.4), 0 16px 40px -12px rgba(0,0,0,.55);
  --sans: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI Variable Display", "Segoe UI", Inter, Roboto, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  --ease: cubic-bezier(.2,0,0,1); --out: cubic-bezier(.22,1,.36,1);
  font: 1rem/1.6 var(--sans);
  -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; font-synthesis: none;
  -webkit-text-size-adjust: 100%; text-size-adjust: 100%;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 72px; }
body { margin: 0; color: var(--ink); background: var(--bg); }
a { color: var(--gold); text-decoration: none; }
a:hover { color: var(--gold-hi); }
p a, li a { text-decoration: underline; text-decoration-color: var(--edge); text-underline-offset: .2em; text-decoration-thickness: 1px; }
:focus-visible { outline: 2px solid var(--gold); outline-offset: 3px; border-radius: 6px; }
::selection { background: rgba(231,194,124,.32); color: #fff8ea; }
strong { color: var(--ink); font-weight: 600; }
code { font: .875em/1.4 var(--mono); color: var(--ink); background: var(--well); padding: .14em .42em; border-radius: 6px; box-shadow: 0 0 0 1px var(--hair); overflow-wrap: anywhere; }
pre { margin: 10px 0 0; padding: 12px 14px; background: var(--well); border-radius: 12px; box-shadow: 0 0 0 1px var(--hair); white-space: pre-wrap; word-break: break-word; font: .8125rem/1.55 var(--mono); color: var(--ink); user-select: all; -webkit-user-select: all; }
.wrap { width: 100%; max-width: 72rem; margin: 0 auto; padding: 0 28px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

/* Icon tile (README diagrams): dark-gold rim, bevel. Radii are concentric: outer = inner + padding. */
.tile { position: relative; flex: none; display: inline-block; width: 40px; height: 40px; padding: 2px; border-radius: 9px;
  background: linear-gradient(160deg, #b08c4c, var(--frame) 45%, #3b2c16); box-shadow: 0 0 0 1px rgba(0,0,0,.85), 0 3px 8px rgba(0,0,0,.45); }
.tile span { position: relative; display: block; width: 36px; height: 36px; overflow: hidden; border-radius: 7px; background: #000; }
.tile img { position: absolute; inset: -1px; width: 38px; height: 38px; }
.tile span::after { content: ""; position: absolute; inset: 0; border-radius: inherit;
  box-shadow: inset 0 0 0 1px rgba(0,0,0,.7), inset 0 1px 0 1px rgba(255,235,190,.16), inset 0 -8px 12px rgba(0,0,0,.3); }
.tile.lg { width: 56px; height: 56px; padding: 3px; border-radius: 12px; }
.tile.lg span { width: 50px; height: 50px; border-radius: 9px; }
.tile.lg img { inset: -2px; width: 54px; height: 54px; }
.tile.sm { width: 30px; height: 30px; border-radius: 8px; }
.tile.sm span { width: 26px; height: 26px; border-radius: 6px; }
.tile.sm img { inset: -1px; width: 28px; height: 28px; }

/* Top bar */
.top { position: sticky; top: 0; z-index: 10; background: rgba(12,10,8,.72); -webkit-backdrop-filter: saturate(140%) blur(14px); backdrop-filter: saturate(140%) blur(14px); box-shadow: 0 1px 0 var(--hair); }
.top .wrap { display: flex; align-items: center; justify-content: space-between; gap: 16px; height: 60px; }
.brand { display: flex; align-items: center; gap: 10px; color: var(--gold); font: 700 1.0625rem/1 "Cinzel", Georgia, serif; letter-spacing: .04em; }
.brand img { width: 26px; height: 26px; }
.top nav { display: flex; align-items: center; gap: 2px; }
.top nav a { display: inline-flex; align-items: center; min-height: 40px; padding: 0 12px; border-radius: 10px; color: var(--soft); font-size: .9375rem;
  transition-property: color, background-color; transition-duration: .15s; }
.top nav a:hover { color: var(--ink); background: rgba(255,240,210,.06); }

/* Hero: centered, staged entrance, then idle motion (shimmer, live dot, float, embers). */
@keyframes rise { from { opacity: 0; translate: 0 14px; filter: blur(4px); } to { opacity: 1; translate: 0 0; filter: blur(0); } }
@keyframes pop { from { opacity: 0; scale: .96; translate: 0 8px; } to { opacity: 1; scale: 1; translate: 0 0; } }
@keyframes shimmer { to { background-position: 200% 50%; } }
@keyframes ember { 0% { opacity: 0; translate: 0 0; } 15% { opacity: .9; } 100% { opacity: 0; translate: var(--dx) -70vh; } }
.hero { position: relative; isolation: isolate; overflow: hidden; padding: 84px 0 40px; text-align: center; background: url("/hero.jpg") 50% 0 / cover no-repeat, #0d1517; }
.hero::before { content: ""; position: absolute; inset: 0; z-index: -1;
  background: radial-gradient(ellipse 60% 50% at 50% 28%, rgba(12,10,8,.62), rgba(12,10,8,.2) 75%), linear-gradient(180deg, rgba(12,10,8,.15) 0%, rgba(12,10,8,.55) 50%, var(--bg) 90%); }
.hero .wrap { display: flex; flex-direction: column; align-items: center; }
/* Each line stays on one line: the size follows the viewport, from the widest line's width in em (EN 14.1, ZH 12.3 with Cinzel Decorative). */
h1 { margin: 0; font: 680 min(4.75rem, calc((100vw - 48px) / 14.4))/1.1 var(--sans); letter-spacing: -.04em; }
:lang(zh) h1 { font-size: min(4.75rem, calc((100vw - 48px) / 11.4)); }
:lang(zh) h1 .wf { font-family: "Songti SC", "STSong", "Noto Serif SC", "Source Han Serif SC", "SimSun", serif; font-weight: 900; font-size: 1em; letter-spacing: .02em; }
h1 .line { display: block; white-space: nowrap; animation: rise .8s var(--out) both; }
h1 .wf { font-family: "Cinzel Decorative", "Cinzel", Georgia, serif; font-weight: 900; font-size: 1.06em; letter-spacing: 0; white-space: nowrap;
  background: linear-gradient(100deg, var(--gold-lo) 0%, var(--gold) 22%, #fff4d6 45%, var(--gold-hi) 55%, var(--gold) 78%, var(--gold-lo) 100%) 0 50% / 200% 100%;
  -webkit-background-clip: text; background-clip: text; color: transparent; animation: shimmer 6s linear infinite;
  -webkit-text-stroke: .012em rgba(70,44,12,.85); paint-order: stroke fill;
  filter: drop-shadow(0 .04em 0 #4a2f0d) drop-shadow(0 0 24px rgba(231,194,124,.5)); }
h1 .l2 { animation-delay: .12s; }
.nw { white-space: nowrap; }
.shimmer { background: linear-gradient(100deg, var(--gold-lo) 0%, var(--gold) 25%, #fff3d0 50%, var(--gold) 75%, var(--gold-lo) 100%) 0 50% / 200% 100%;
  -webkit-background-clip: text; background-clip: text; color: transparent; animation: shimmer 7s linear infinite; padding-bottom: .06em; }
:lang(zh) h1 { letter-spacing: -.02em; line-height: 1.14; }
.sub { margin: 22px auto 0; max-width: 36rem; font-size: clamp(1.0625rem, 1.6vw, 1.25rem); color: var(--soft); animation: rise .8s var(--out) .24s both; text-wrap: balance; }
.sub b, .sub .nw { color: var(--gold-hi); font-weight: 600; }
.cta { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; margin-top: 30px; animation: rise .8s var(--out) .34s both; }
.check { display: inline-flex; align-items: center; gap: 8px; margin-top: 16px; font-size: .875rem; color: var(--mute); animation: rise .8s var(--out) .42s both; }
.check::before { content: "✓"; color: var(--gold); font-weight: 700; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 52px; padding: 0 26px; border-radius: 999px;
  font: 600 1rem/1 var(--sans); transition-property: scale, filter, background-color, color, box-shadow; transition-duration: .15s; transition-timing-function: var(--ease); }
.btn.gold { color: #1d1408; background: linear-gradient(180deg, var(--gold-hi), var(--gold) 55%, var(--gold-lo)); box-shadow: inset 0 1px 0 rgba(255,250,230,.6), 0 0 0 1px rgba(60,40,10,.9), 0 12px 32px -8px rgba(231,194,124,.5); }
.btn.gold:hover { color: #1d1408; filter: brightness(1.06); box-shadow: inset 0 1px 0 rgba(255,250,230,.6), 0 0 0 1px rgba(60,40,10,.9), 0 16px 40px -8px rgba(231,194,124,.65); }
.btn .arrow { display: inline-block; transition: translate .2s var(--ease); }
.btn:hover .arrow { translate: 3px 0; }
.btn.ghost { color: var(--ink); background: rgba(255,240,210,.06); box-shadow: inset 0 0 0 1px rgba(240,220,180,.14); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
.btn.ghost:hover { color: var(--ink); background: rgba(255,240,210,.11); }
.btn:active { scale: .96; }

/* Film: tilts flat and grows as it scrolls into view. */
.film { width: min(70rem, 100%); margin: 56px 0 0; perspective: 1400px; animation: pop 1s var(--out) .5s both; }
.screen { position: relative; aspect-ratio: 16 / 9; border-radius: 22px; overflow: hidden; background: #0b0907;
  box-shadow: 0 0 0 1px rgba(231,194,124,.28), 0 0 0 7px rgba(18,15,11,.7), 0 0 0 8px rgba(231,194,124,.12), 0 50px 120px -30px rgba(0,0,0,.95), 0 0 160px -30px rgba(231,194,124,.4); }
.screen video { display: block; width: 100%; height: 100%; object-fit: cover; }
.screen::after { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; box-shadow: inset 0 0 0 1px rgba(255,255,255,.08); }
@keyframes tilt { from { transform: rotateX(22deg) scale(.86); opacity: .6; } to { transform: none; opacity: 1; } }
@supports (animation-timeline: view()) {
  .screen { transform-origin: 50% 0; animation: tilt linear both; animation-timeline: view(); animation-range: entry 10% cover 45%; }
}

/* Icons drifting around the hero */
@keyframes drift { 0%, 100% { translate: 0 0; rotate: var(--r); } 50% { translate: var(--x) -22px; rotate: calc(var(--r) * -1); } }
@keyframes drift-in { from { opacity: 0; scale: .4; filter: blur(6px); } }
.drift { position: absolute; inset: 0; z-index: -1; pointer-events: none; }
.drift span { position: absolute; opacity: .85; filter: drop-shadow(0 12px 24px rgba(0,0,0,.6)); animation: drift-in 1.2s var(--out) both, drift ease-in-out infinite; }
.drift span:nth-child(1) { left: 7%; top: 14%; --r: -10deg; --x: 10px; animation-duration: 1.2s, 9s; animation-delay: .3s, 1.5s; }
.drift span:nth-child(2) { right: 8%; top: 11%; --r: 8deg; --x: -12px; animation-duration: 1.2s, 11s; animation-delay: .45s, 1.5s; }
.drift span:nth-child(3) { left: 14%; top: 36%; --r: 12deg; --x: 8px; scale: .7; animation-duration: 1.2s, 10s; animation-delay: .6s, 1.5s; opacity: .6; }
.drift span:nth-child(4) { right: 15%; top: 33%; --r: -8deg; --x: -8px; scale: .75; animation-duration: 1.2s, 12s; animation-delay: .5s, 1.5s; opacity: .65; }
.drift span:nth-child(5) { left: 3%; top: 52%; --r: 6deg; --x: 14px; animation-duration: 1.2s, 13s; animation-delay: .7s, 1.5s; }
.drift span:nth-child(6) { right: 4%; top: 55%; --r: -12deg; --x: -10px; animation-duration: 1.2s, 9.5s; animation-delay: .8s, 1.5s; }
.drift span:nth-child(7) { left: 10%; top: 72%; --r: -6deg; --x: 12px; scale: .8; animation-duration: 1.2s, 11.5s; animation-delay: .9s, 1.5s; opacity: .55; }
.drift span:nth-child(8) { right: 11%; top: 76%; --r: 10deg; --x: -14px; scale: .8; animation-duration: 1.2s, 10.5s; animation-delay: 1s, 1.5s; opacity: .55; }
.drift span:nth-child(9) { left: 22%; top: 6%; --r: 4deg; --x: 6px; scale: .55; animation-duration: 1.2s, 14s; animation-delay: .35s, 1.5s; opacity: .45; }
.drift span:nth-child(10) { right: 23%; top: 5%; --r: -4deg; --x: -6px; scale: .55; animation-duration: 1.2s, 12.5s; animation-delay: .4s, 1.5s; opacity: .45; }

/* Icon strip */
@keyframes marquee { to { translate: -50% 0; } }
.marquee { display: grid; gap: 14px; padding: 72px 0 8px; overflow: hidden; -webkit-mask-image: linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent); mask-image: linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent); }
.track { display: flex; gap: 14px; width: max-content; animation: marquee 60s linear infinite; }
.track.rev { animation-direction: reverse; animation-duration: 70s; }
.marquee:hover .track { animation-play-state: paused; }

.embers { position: absolute; inset: 0; z-index: -1; pointer-events: none; overflow: hidden; }
.embers i { position: absolute; bottom: -10px; width: 3px; height: 3px; border-radius: 50%; background: #ffd58a; box-shadow: 0 0 8px 2px rgba(255,190,90,.6); opacity: 0; animation: ember linear infinite; }
.embers i:nth-child(1) { left: 11%; --dx: -30px; animation-duration: 9s; animation-delay: 0.0s; }
.embers i:nth-child(2) { left: 48%; --dx: 23px; animation-duration: 16s; animation-delay: 1.3s; }
.embers i:nth-child(3) { left: 85%; --dx: 16px; animation-duration: 15s; animation-delay: 2.6s; }
.embers i:nth-child(4) { left: 25%; --dx: 9px; animation-duration: 14s; animation-delay: 3.9s; }
.embers i:nth-child(5) { left: 62%; --dx: 2px; animation-duration: 13s; animation-delay: 5.2s; }
.embers i:nth-child(6) { left: 2%; --dx: -5px; animation-duration: 12s; animation-delay: 6.5s; }
.embers i:nth-child(7) { left: 39%; --dx: -12px; animation-duration: 11s; animation-delay: 7.8s; }
.embers i:nth-child(8) { left: 76%; --dx: -19px; animation-duration: 10s; animation-delay: 0.1s; }
.embers i:nth-child(9) { left: 16%; --dx: -26px; animation-duration: 9s; animation-delay: 1.4s; }
.embers i:nth-child(10) { left: 53%; --dx: 27px; animation-duration: 16s; animation-delay: 2.7s; }
.embers i:nth-child(11) { left: 90%; --dx: 20px; animation-duration: 15s; animation-delay: 4.0s; }
.embers i:nth-child(12) { left: 30%; --dx: 13px; animation-duration: 14s; animation-delay: 5.3s; }
.embers i:nth-child(13) { left: 67%; --dx: 6px; animation-duration: 13s; animation-delay: 6.6s; }
.embers i:nth-child(14) { left: 7%; --dx: -1px; animation-duration: 12s; animation-delay: 7.9s; }

/* Works with */
.with { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px 10px; padding: 8px 0 0; }
.with a { display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; border-radius: 999px; color: var(--soft); font-size: .9375rem; background: var(--raise); box-shadow: 0 0 0 1px var(--hair);
  transition-property: color, background-color; transition-duration: .15s; }
.with a:hover { color: var(--ink); background: var(--panel); }

/* Sections */
section { padding: 88px 0 0; }
.head { max-width: 44rem; margin: 0 auto 40px; text-align: center; }
h2 em { font-style: normal; color: var(--gold); }
h2 { margin: 0; font: 650 clamp(1.8rem, 3.4vw, 2.6rem)/1.1 var(--sans); letter-spacing: -.03em; text-wrap: balance; }
:lang(zh) h2 { letter-spacing: 0; }
.head p { margin-top: 12px; font-size: 1.0625rem; }
h3 { margin: 0; font: 600 1.0625rem/1.3 var(--sans); letter-spacing: -.01em; }
p { margin: 0; color: var(--soft); text-wrap: pretty; }
.card { padding: 24px; border-radius: 20px; background: linear-gradient(180deg, var(--panel), var(--raise)); box-shadow: var(--lift); }
.grid { display: grid; gap: 14px; }

.answers { grid-template-columns: repeat(4, 1fr); }
.answers .card { display: grid; gap: 14px; align-content: start; padding: 20px; transition-property: translate, box-shadow; transition-duration: .2s; transition-timing-function: var(--ease); }
.answers .card:hover { translate: 0 -2px; box-shadow: 0 0 0 1px rgba(231,194,124,.22), 0 20px 44px -14px rgba(0,0,0,.7); }
.answers p { font-size: .9375rem; }

.two { grid-template-columns: repeat(2, 1fr); }
.three { grid-template-columns: repeat(3, 1fr); }
.cardhead { display: flex; align-items: center; gap: 14px; margin-bottom: 16px; }
ol { margin: 0; padding: 0; list-style: none; }
ol li { position: relative; padding-left: 22px; margin-top: 10px; color: var(--soft); }
ol li:first-child { margin-top: 0; }
ol li::before { content: ""; position: absolute; left: 3px; top: .6em; width: 7px; height: 7px; rotate: 45deg; background: linear-gradient(135deg, var(--gold-hi), var(--gold-lo)); }
.note { margin-top: 14px; padding: 16px 20px; border-radius: 16px; background: var(--gold-dim); box-shadow: inset 0 0 0 1px rgba(231,194,124,.2); }

/* Connect */
.url { max-width: 44rem; margin-left: auto; margin-right: auto; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 14px 14px 14px 20px; border-radius: 16px; background: var(--well); box-shadow: 0 0 0 1px var(--hair); margin-bottom: 16px; }
.url small { color: var(--mute); font-size: .8125rem; }
.url code { background: none; box-shadow: none; padding: 0; font-size: 1.0625rem; color: var(--gold-hi); user-select: all; -webkit-user-select: all; }
.tabs { position: relative; }
.tablist { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin: 0 auto; padding: 6px; border-radius: 999px; background: var(--raise); box-shadow: 0 0 0 1px var(--hair); width: fit-content; max-width: 100%; }
.tablist label { display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; border-radius: 999px; cursor: pointer; color: var(--soft); font-weight: 600; font-size: .9375rem;
  transition-property: color, background-color; transition-duration: .15s; }
.tablist label:hover { color: var(--ink); }
.panels { margin-top: 14px; }
.panel { display: none; grid-template-columns: 1fr auto; gap: 20px 32px; align-items: start; padding: 28px; border-radius: 20px; background: linear-gradient(180deg, var(--panel), var(--raise)); box-shadow: var(--lift); }
.panel aside { display: grid; gap: 12px; align-content: start; }
.status { grid-column: 1 / -1; display: flex; gap: 10px; padding: 12px 14px; border-radius: 14px; background: var(--gold-dim); box-shadow: inset 0 0 0 1px rgba(231,194,124,.22); font-size: .875rem; color: var(--soft); }
.status::before { content: ""; flex: none; width: 8px; height: 8px; margin-top: .45em; border-radius: 50%; background: var(--gold); box-shadow: 0 0 0 4px rgba(231,194,124,.18); }
.status b { color: var(--gold-hi); font-weight: 600; }
${tabRules}

/* Two ways to start: node flows */
@keyframes flowline { to { background-position: -40px 0; } }
@keyframes packet { 0% { left: 0; opacity: 0; } 10% { opacity: 1; } 90% { opacity: 1; } 100% { left: 100%; opacity: 0; } }
.path { display: grid; gap: 22px; padding: 28px; }
.path h3 { font-size: 1.25rem; }
.nodes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; position: relative; }
.nodes li { position: relative; display: grid; justify-items: center; gap: 10px; text-align: center; padding: 0; margin: 0; }
.nodes li::before { display: none; }
.nodes li:not(:last-child)::after { content: ""; position: absolute; top: 28px; left: calc(50% + 36px); width: calc(100% - 72px + 12px); height: 2px;
  background: repeating-linear-gradient(90deg, var(--gold) 0 8px, transparent 8px 16px) 0 0 / 40px 2px; opacity: .55; animation: flowline 1.2s linear infinite; }
.nodes b { font-size: .9375rem; color: var(--ink); }
.nodes p { font-size: .8125rem; line-height: 1.5; }
.gets { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 16px 0 0; list-style: none; box-shadow: 0 -1px 0 var(--hair); }
.gets li { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; font-size: .8125rem; color: var(--gold-hi); background: var(--gold-dim); }
.gets li::before { content: "✓"; font-weight: 700; color: var(--gold); }

/* How it works: pipeline with a travelling packet */
.pipe { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin: 0; padding: 0; list-style: none; }
.pipe li { position: relative; display: grid; justify-items: center; align-content: start; gap: 12px; padding: 26px 18px 22px; border-radius: 20px; text-align: center; background: linear-gradient(180deg, var(--panel), var(--raise)); box-shadow: var(--lift); margin: 0; }
.pipe li::before { display: none; }
.pipe li:not(:last-child)::after { content: ""; position: absolute; z-index: 1; top: 54px; right: -16px; width: 16px; height: 2px; background: var(--gold); opacity: .6; }
.pipe b { font-size: 1rem; }
.pipe p { font-size: .875rem; }
.pipe { position: relative; }
.pipe::after { content: ""; position: absolute; z-index: 2; top: 50px; left: 0; width: 10px; height: 10px; margin-left: -5px; border-radius: 50%; background: #fff1c9;
  box-shadow: 0 0 0 4px rgba(231,194,124,.25), 0 0 18px 4px rgba(255,200,110,.7); animation: packet 4.5s cubic-bezier(.45,0,.55,1) infinite; }
.never { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px 10px; margin: 18px 0 0; padding: 0; list-style: none; }
.never li { display: inline-flex; align-items: center; gap: 8px; padding: 7px 14px; border-radius: 999px; font-size: .875rem; color: var(--soft); background: var(--raise); box-shadow: 0 0 0 1px var(--hair); }
.never li::before { content: "⛔"; font-size: .75rem; filter: grayscale(.3); }

/* Authorization: three windows */
.sub-head { margin-top: 88px; }
@keyframes typing { from { clip-path: inset(0 100% 0 0); } 40%, 100% { clip-path: inset(0 0 0 0); } }
@keyframes caret { 50% { border-color: transparent; } }
@keyframes cursor { 0%, 30% { translate: 60px 46px; opacity: 0; } 45% { opacity: 1; } 60%, 68% { translate: 0 0; scale: 1; } 72% { scale: .8; } 76%, 100% { translate: 0 0; scale: 1; opacity: 1; } }
@keyframes press { 0%, 70% { filter: none; } 74% { filter: brightness(1.25); scale: .96; } 80%, 100% { filter: none; scale: 1; } }
@keyframes ringpulse { 0%, 70% { box-shadow: 0 0 0 0 rgba(231,194,124,0); } 76% { box-shadow: 0 0 0 0 rgba(231,194,124,.6); } 100% { box-shadow: 0 0 0 14px rgba(231,194,124,0); } }
@keyframes okpop { 0%, 35% { opacity: 0; scale: .25; filter: blur(4px); } 45%, 100% { opacity: 1; scale: 1; filter: blur(0); } }
@keyframes fadeup { 0%, 45% { opacity: 0; translate: 0 8px; } 60%, 100% { opacity: 1; translate: 0 0; } }
.auth { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; align-items: stretch; }
.win { display: grid; grid-template-rows: auto 1fr; gap: 14px; margin: 0; }
.win figcaption { display: grid; gap: 2px; text-align: center; }
.win figcaption b { font-size: 1rem; }
.win figcaption span { font-size: .8125rem; color: var(--mute); }
.pane { position: relative; display: grid; align-content: start; gap: 10px; padding: 18px; border-radius: 18px; background: #f6f3ee; color: #231d14; box-shadow: 0 0 0 1px rgba(231,194,124,.25), 0 30px 60px -20px rgba(0,0,0,.8); font-size: .8125rem; overflow: hidden; min-height: 300px; }
.win.w3 .pane { background: #fff; }
.field { display: grid; gap: 4px; }
.field small { color: #7b7266; font-size: .6875rem; }
.field span { padding: 8px 10px; border-radius: 9px; background: #fff; box-shadow: inset 0 0 0 1px #e2dbd0; font-size: .75rem; white-space: nowrap; overflow: hidden; }
.field .type { color: #1d1408; font-family: var(--mono); animation: typing 5s steps(32) infinite; border-right: 2px solid #1d1408; }
.fake-btn { justify-self: end; display: inline-flex; align-items: center; min-height: 32px; padding: 0 14px; border-radius: 999px; font-weight: 600; font-size: .75rem; background: #1d1a15; color: #fff; }
.addr { justify-self: stretch; padding: 5px 10px; border-radius: 999px; background: #e9e3d9; color: #6e6455; font: .6875rem/1.4 var(--mono); text-align: center; }
.addr::before { content: "🔒 "; }
.logo { justify-self: center; width: 36px; height: 36px; margin-top: 4px; }
.pane strong, .pane b { color: #1d1408; }
.ptitle { text-align: center; font-size: .9375rem; }
.scope, .safe { margin: 0; color: #5b5246; font-size: .75rem; line-height: 1.5; text-align: center; }
.safe { color: #8a8073; }
.char { display: flex; align-items: center; gap: 10px; padding: 10px; border-radius: 12px; background: #fff; box-shadow: inset 0 0 0 1px #e2dbd0; }
.char span { display: block; font-size: .8125rem; color: #3d352a; }
.char small { display: block; color: #8a8073; font-size: .6875rem; }
.char b { color: #1d1408; }
.acts { display: flex; justify-content: center; gap: 8px; }
.acts .fake-btn.ghost { background: #ece6dc; color: #3d352a; }
.acts .fake-btn.gold { position: relative; color: #1d1408; background: linear-gradient(180deg, var(--gold-hi), var(--gold) 60%, var(--gold-lo)); animation: press 5s ease infinite, ringpulse 5s ease-out infinite; }
.cursor { position: absolute; right: 10px; bottom: -16px; width: 16px; height: 20px; pointer-events: none; animation: cursor 5s var(--out) infinite;
  background: #fff; clip-path: polygon(0 0, 100% 62%, 58% 66%, 78% 100%, 62% 100%, 42% 70%, 0 90%); filter: drop-shadow(0 0 1px #000) drop-shadow(0 2px 3px rgba(0,0,0,.5)); }
.bubble { justify-self: end; max-width: 90%; padding: 8px 12px; border-radius: 14px 14px 4px 14px; background: #efede9; font-size: .8125rem; }
.chip { justify-self: start; display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: #f2efe9; color: #5b5246; font: .6875rem/1.4 var(--mono); }
.chip i { font-style: normal; color: #2f8a3a; font-weight: 700; animation: okpop 5s var(--ease) infinite; }
.ans { margin: 0; color: #231d14; font-size: .8125rem; animation: fadeup 5s var(--out) infinite; }
.mini { display: flex; gap: 10px; animation: fadeup 5s var(--out) infinite; animation-delay: .15s; }
.mini span { display: flex; align-items: center; gap: 6px; padding: 6px 10px 6px 6px; border-radius: 10px; background: #f6f3ee; }
.mini small { font-weight: 600; color: #2f8a3a; }
.mini small.fix { color: #c2462b; }

/* Assistant logos */
.logo-svg, .logo-img { flex: none; width: 20px; height: 20px; }
.logo-img { border-radius: 6px; box-shadow: 0 0 0 1px rgba(255,255,255,.08); }
.with a, .tablist label { gap: 8px; }
.tablist label:has(.logo-img), .with a:has(.logo-img) { padding-left: 12px; }
.btn .logo-svg, .btn .logo-img { width: 18px; height: 18px; }

/* Addons */
.featured { display: grid; grid-template-columns: auto 1fr auto; gap: 18px; align-items: center; margin-bottom: 14px; }
.links { display: flex; flex-wrap: wrap; gap: 8px; }
.links a { display: inline-flex; align-items: center; min-height: 40px; padding: 0 14px; border-radius: 12px; color: var(--ink); font-size: .875rem; font-weight: 600; background: rgba(255,240,210,.06); box-shadow: inset 0 0 0 1px var(--hair);
  transition-property: background-color; transition-duration: .15s; }
.links a:hover { background: rgba(255,240,210,.11); color: var(--ink); }
.addons { grid-template-columns: repeat(3, 1fr); gap: 10px; }
.addon { display: grid; grid-template-columns: auto 1fr auto; gap: 14px; align-items: center; padding: 14px 18px 14px 14px; border-radius: 16px; background: var(--raise); box-shadow: 0 0 0 1px var(--hair); color: var(--ink);
  transition-property: background-color, box-shadow; transition-duration: .15s; }
.addon:hover { color: var(--ink); background: var(--panel); box-shadow: 0 0 0 1px rgba(231,194,124,.22); }
.addon b { font-weight: 600; }
.addon p { font-size: .875rem; }
.addon i.go { font-style: normal; color: var(--mute); transition-property: translate, color; transition-duration: .15s; }
.addon:hover i.go { translate: 2px 0; color: var(--gold); }
.tag { display: inline-block; margin-left: 8px; padding: 1px 8px; border-radius: 999px; font-size: .6875rem; font-weight: 600; letter-spacing: .02em; vertical-align: 2px; color: var(--soft); background: rgba(255,240,210,.07); }
.tag.gold { color: var(--gold-hi); background: var(--gold-dim); }
.cmds { display: flex; flex-wrap: wrap; gap: 8px 18px; margin-top: 18px; font-size: .9375rem; color: var(--soft); }
.cmds span { display: inline-flex; gap: 8px; align-items: baseline; }

/* FAQ */
.narrow { max-width: 48rem; }
.faq { display: grid; gap: 10px; }
.faq details { border-radius: 18px; background: linear-gradient(180deg, var(--panel), var(--raise)); box-shadow: var(--lift); }
.faq summary { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 56px; padding: 0 22px; cursor: pointer; list-style: none; font-weight: 600; color: var(--ink); }
.faq summary::-webkit-details-marker { display: none; }
.faq summary::after { content: "+"; flex: none; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; color: var(--gold); background: var(--gold-dim); font-size: 1.125rem; transition: rotate .2s var(--ease); }
.faq details[open] summary::after { rotate: 45deg; }
.faq details p { padding: 0 22px 20px; }

/* Scroll reveal where supported */
@supports (animation-timeline: view()) {
  .reveal { animation: rise linear both; animation-timeline: view(); animation-range: entry 0% entry 35%; }
}

footer { margin-top: 96px; padding: 36px 0 48px; box-shadow: 0 -1px 0 var(--hair); font-size: .875rem; color: var(--mute); }
footer .wrap { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 24px; }
footer nav { display: flex; flex-wrap: wrap; gap: 2px; margin-left: -10px; }
footer nav a { display: inline-flex; align-items: center; min-height: 40px; padding: 0 10px; color: var(--soft); }
footer nav a:hover { color: var(--ink); }
footer .glama { display: inline-flex; align-items: center; min-height: 40px; }
footer .glama img { display: block; height: 20px; width: auto; }
footer p { color: var(--mute); font-size: .8125rem; }

/* Long-form page */
.doc { max-width: 46rem; margin: 0 auto; padding: 56px 28px 0; }
.doc h1 { font-size: clamp(1.8rem, 4vw, 2.4rem); margin-bottom: 18px; }
.doc h2 { font: 600 1.125rem/1.3 var(--sans); color: var(--gold); margin: 30px 0 8px; letter-spacing: 0; }
.doc p { margin-bottom: 12px; }

@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } *, *::before, *::after { transition: none !important; animation: none !important; } .embers { display: none; } }
@media (max-width: 960px) {
  .pipe { grid-template-columns: repeat(2, 1fr); }
  .pipe li:nth-child(2)::after, .pipe::after { display: none; }
  .auth { grid-template-columns: 1fr; max-width: 26rem; margin: 0 auto; }
  .answers { grid-template-columns: repeat(2, 1fr); }
  .two, .three { grid-template-columns: 1fr; }
  .addons { grid-template-columns: repeat(2, 1fr); }
  .panel { grid-template-columns: 1fr; gap: 20px; }
  .featured { grid-template-columns: auto 1fr; }
  .featured .links { grid-column: 1 / -1; }
}
@media (max-width: 560px) {
  .wrap { padding: 0 18px; }
  .hero { padding-top: 56px; }
  .film { margin-top: 40px; }
  .screen { border-radius: 14px; }
  .drift span:nth-child(n+3) { display: none; }
  .drift span { scale: .7; opacity: .5; }
  .drift span:nth-child(1) { left: -10px; top: 4%; }
  .drift span:nth-child(2) { right: -10px; top: 4%; }
  .marquee { padding-top: 48px; }
  .btn { min-height: 48px; padding: 0 20px; }
  .top nav a.hide { display: none; }
  section { padding-top: 64px; }
  .card, .panel { padding: 20px; }
  .answers .card { padding: 16px; }
  .tablist { width: 100%; }
  .path { padding: 20px; }
  .nodes { gap: 6px; }
  .nodes li:not(:last-child)::after { left: calc(50% + 30px); width: calc(100% - 60px + 6px); }
  .pipe { grid-template-columns: 1fr; }
  .pipe li::after { display: none; }
  .addons { grid-template-columns: 1fr; }
  .tablist label { flex: 1 0 auto; justify-content: center; padding: 0 12px; }
  .url code { font-size: .9375rem; }
}
`

