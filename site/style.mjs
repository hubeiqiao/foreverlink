// Look for wowforeverlink.com: warm near-black, one gold, modern sans headings, Cinzel only for the wordmark,
// game icons in gold-rimmed tiles (as in the README diagrams), layered shadows instead of borders.
// Tabs are radio inputs. Cinzel is self-hosted (OFL, site/assets/Cinzel-OFL.txt).
const tabRules = (group, ids) => ids.map(id => `
#${group}-${id}:checked ~ .tablist label[for="${group}-${id}"] { color: #1d1408; background: linear-gradient(180deg, var(--gold-hi), var(--gold)); box-shadow: inset 0 1px 0 rgba(255,250,230,.6), 0 4px 14px rgba(0,0,0,.35); }
#${group}-${id}:focus-visible ~ .tablist label[for="${group}-${id}"] { outline: 2px solid var(--gold); outline-offset: 2px; }
#${group}-${id}:checked ~ .panels .p-${id} { display: grid; }`).join('')

const srcRules = ['addon', 'armory'].map(id => `
#src-${id}:checked ~ .seg label[for="src-${id}"] { background: linear-gradient(180deg, rgba(231,194,124,.16), rgba(231,194,124,.06)); box-shadow: inset 0 0 0 1px rgba(231,194,124,.45); }
#src-${id}:checked ~ .seg label[for="src-${id}"] b { color: var(--gold-hi); }
#src-${id}:focus-visible ~ .seg label[for="src-${id}"] { outline: 2px solid var(--gold); outline-offset: 2px; }
#src-${id}:checked ~ .r-${id} { display: grid; }`).join('')

export const css = appIds => `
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
.top nav a.pill { margin-left: 8px; min-height: 36px; padding: 0 14px; border-radius: 999px; color: #1d1408; font-weight: 600; background: linear-gradient(180deg, var(--gold-hi), var(--gold)); box-shadow: inset 0 1px 0 rgba(255,250,230,.6); }
.top nav a.pill:hover { color: #1d1408; filter: brightness(1.06); }

/* Hero: centered, staged entrance, then idle motion (shimmer, live dot, float, embers). */
@keyframes rise { from { opacity: 0; translate: 0 14px; filter: blur(4px); } to { opacity: 1; translate: 0 0; filter: blur(0); } }
@keyframes pop { from { opacity: 0; scale: .96; translate: 0 8px; } to { opacity: 1; scale: 1; translate: 0 0; } }
@keyframes shimmer { to { background-position: 200% 50%; } }
@keyframes ember { 0% { opacity: 0; translate: 0 0; } 15% { opacity: .9; } 100% { opacity: 0; translate: var(--dx) -70vh; } }
.hero { position: relative; isolation: isolate; overflow: hidden; padding: 44px 0 16px; text-align: center; background: url("/hero.jpg") 50% 0 / cover no-repeat, #0d1517; }
.hero::before { content: ""; position: absolute; inset: 0; z-index: -1;
  background: radial-gradient(ellipse 60% 50% at 50% 28%, rgba(12,10,8,.62), rgba(12,10,8,.2) 75%), linear-gradient(180deg, rgba(12,10,8,.15) 0%, rgba(12,10,8,.55) 50%, var(--bg) 90%); }
.hero .wrap { display: flex; flex-direction: column; align-items: center; }
/* Line 1 is the gold wordmark, sized to the viewport so it never wraps; line 2 is the promise in the sans. */
h1 { margin: 0; display: grid; grid-template-columns: minmax(0, 1fr); justify-items: center; gap: .18em; font: 650 clamp(1.5rem, 4.6vw, 2.75rem)/1.12 var(--sans); letter-spacing: -.035em; }
h1 .line { display: block; animation: rise .8s var(--out) both; }
h1 .l1 { font-size: min(4.6rem, calc((100vw - 40px) / 10.6)); line-height: 1; white-space: nowrap; }
h1 .l2 { animation-delay: .12s; text-wrap: balance; color: #fbf6ec; }
h1 .wf { font-family: "Cinzel Decorative", "Cinzel", Georgia, serif; font-weight: 900; letter-spacing: 0; white-space: nowrap; padding: 0 .04em .06em;
  background: linear-gradient(100deg, var(--gold-lo) 0%, var(--gold) 22%, #fff4d6 45%, var(--gold-hi) 55%, var(--gold) 78%, var(--gold-lo) 100%) 0 50% / 200% 100%;
  -webkit-background-clip: text; background-clip: text; color: transparent; animation: shimmer 6s linear infinite;
  -webkit-text-stroke: .01em rgba(70,44,12,.85); paint-order: stroke fill;
  filter: drop-shadow(0 .035em 0 #4a2f0d) drop-shadow(0 0 28px rgba(231,194,124,.45)); }
:lang(zh) h1 { letter-spacing: 0; }
:lang(zh) h1 .l1 { font-size: min(4.4rem, calc((100vw - 48px) / 7.6)); }
:lang(zh) h1 .wf { font-family: "Songti SC", "STSong", "Noto Serif SC", "Source Han Serif SC", "SimSun", serif; letter-spacing: .04em; }
.nw { white-space: nowrap; }
.sub { margin: 22px auto 0; max-width: 46rem; font-size: clamp(1.0625rem, 1.6vw, 1.25rem); color: var(--soft); animation: rise .8s var(--out) .24s both; text-wrap: balance; }
.sub b, .sub .nw { color: var(--gold-hi); font-weight: 600; white-space: nowrap; }
.cta { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px 22px; margin-top: 26px; }
.cta .arrow { font-size: 1.125rem; }
.cta .btn:hover .arrow { translate: 0 2px; }
.download-links { display: flex; flex-wrap: wrap; justify-content: center; gap: 0 16px; }
.download-links a { padding: 9px 2px; color: var(--gold-hi); font-size: .875rem; text-decoration: underline; text-decoration-color: var(--frame); text-underline-offset: .25em; }
.download-links a:hover { text-decoration-color: currentColor; }
.check { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 0; margin: 10px 0 0; padding: 0; list-style: none; font-size: .8125rem; color: var(--soft); }
.check li + li::before { content: "·"; margin: 0 10px; color: var(--frame); }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 52px; padding: 0 26px; border-radius: 999px;
  font: 600 1rem/1 var(--sans); transition-property: scale, filter, background-color, color, box-shadow; transition-duration: .15s; transition-timing-function: var(--ease); }
.btn.gold { color: #1d1408; background: linear-gradient(180deg, var(--gold-hi), var(--gold) 55%, var(--gold-lo)); box-shadow: inset 0 1px 0 rgba(255,250,230,.6), 0 0 0 1px rgba(60,40,10,.9), 0 12px 32px -8px rgba(231,194,124,.5); }
.btn.gold:hover { color: #1d1408; filter: brightness(1.06); box-shadow: inset 0 1px 0 rgba(255,250,230,.6), 0 0 0 1px rgba(60,40,10,.9), 0 16px 40px -8px rgba(231,194,124,.65); }
.btn .arrow { display: inline-block; transition: translate .2s var(--ease); }
.btn:hover .arrow { translate: 3px 0; }
.btn.ghost { color: var(--ink); background: rgba(255,240,210,.06); box-shadow: inset 0 0 0 1px rgba(240,220,180,.14); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
.btn.ghost:hover { color: var(--ink); background: rgba(255,240,210,.11); }
.btn:active { scale: .96; }

/* Hero stage: the example conversation is visible throughout the decorative motion. */
@keyframes scan { 0%, 100% { box-shadow: 0 0 0 0 rgba(231,194,124,0); scale: 1; } 50% { box-shadow: 0 0 0 3px rgba(248,224,164,.9), 0 0 22px 4px rgba(231,194,124,.7); scale: 1.06; } }
@keyframes beam { 0%, 22% { left: 0; opacity: 0; } 26% { opacity: 1; } 40% { left: 100%; opacity: 1; } 42%, 100% { left: 100%; opacity: 0; } }
@keyframes rot { 0%, 22% { translate: 0 0; } 25%, 47% { translate: 0 -25%; } 50%, 72% { translate: 0 -50%; } 75%, 97% { translate: 0 -75%; } 100% { translate: 0 0; } }
@keyframes pulse { 0% { box-shadow: 0 0 0 0 rgba(159,211,154,.6); } 100% { box-shadow: 0 0 0 8px rgba(159,211,154,0); } }
.stage { position: relative; width: min(66rem, 100%); margin-top: 28px; display: grid; grid-template-columns: 19rem 4rem minmax(0, 1fr); grid-template-areas: "sheet beam chat" "feats feats feats";
  align-items: center; text-align: left; border-radius: 26px; padding: 26px 26px 0; background: linear-gradient(180deg, rgba(28,23,17,.88), rgba(12,10,8,.94));
  box-shadow: 0 0 0 1px rgba(231,194,124,.32), inset 0 1px 0 rgba(255,240,210,.06), 0 50px 120px -30px rgba(0,0,0,.95), 0 0 160px -50px rgba(231,194,124,.45);
  -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
.sheet { grid-area: sheet; display: grid; gap: 16px; padding: 18px; border-radius: 16px; background: radial-gradient(ellipse at 50% 0%, rgba(231,194,124,.1), transparent 70%), #0d0b09; box-shadow: inset 0 0 0 1px rgba(231,194,124,.3), inset 0 0 0 4px #0d0b09, inset 0 0 0 5px rgba(231,194,124,.12); }
.who { display: flex; align-items: center; gap: 12px; }
.who b { display: block; font: 700 1.0625rem/1.2 "Cinzel", Georgia, serif; color: var(--gold-hi); letter-spacing: .02em; }
.who span { font-size: .8125rem; color: var(--soft); }
.slots { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 0; padding: 0; list-style: none; }
.slots li { display: grid; place-items: center; }
.slots .tile { animation: scan 12s ease-in-out infinite; animation-delay: calc(2.3s + var(--i) * .16s); border-radius: 12px; }
.sync { display: flex; align-items: center; gap: 8px; font-size: .8125rem; color: var(--ok); }
.sync i { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); animation: pulse 1.6s ease-out infinite; }
.beam { grid-area: beam; position: relative; height: 2px; margin: 0 6px; background: repeating-linear-gradient(90deg, rgba(231,194,124,.55) 0 6px, transparent 6px 12px); }
.beam i { position: absolute; top: -4px; left: 100%; width: 10px; height: 10px; margin-left: -5px; border-radius: 50%; background: #fff1c9; box-shadow: 0 0 0 4px rgba(231,194,124,.25), 0 0 18px 4px rgba(255,200,110,.75); animation: beam 12s linear infinite; }
.chat { grid-area: chat; gap: 10px; padding: 16px 20px 18px; font-size: .9375rem; }
.chat-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding-bottom: 8px; box-shadow: 0 1px 0 #e7e0d5; }
.chat-assistant { height: 26px; overflow: hidden; }
.sample { color: #66594a; font-size: .75rem; }
.rot { display: grid; animation: rot 12s var(--ease) infinite; }
.rot span { display: flex; align-items: center; gap: 8px; height: 26px; font-weight: 600; font-size: .875rem; color: #231d14; }
.rot .logo-svg, .rot .logo-img { width: 18px; height: 18px; }
.demos .tablist { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); width: 100%; padding: 4px; gap: 4px; border-radius: 12px; background: #eae3d8; }
.demos .tablist label { min-height: 38px; padding: 0 4px; border-radius: 8px; color: #625445; font-size: .8125rem; }
.demos .tablist label:hover { color: #231d14; background: #f6f3ee; }
.demos .panels { margin-top: 12px; }
.demo { display: none; gap: 8px; }
${tabRules('demo', ['fight', 'raid', 'ready', 'auction'])}
.chat .bubble { max-width: 100%; font-size: .9375rem; padding: 8px 12px; background: #e9e2d7; }
.chat .chip { box-shadow: none; padding: 0; color: #685748; background: transparent; font-size: .6875rem; }
.chat .ans { animation: none; font-size: .9375rem; line-height: 1.55; }
.chat .mini { animation: none; font-size: .8125rem; gap: 4px; }
.chat .mini li { background: #fff; }
.chat .mini b { color: #393026; text-align: right; }
.chat .mini b.fix { color: #a63724; }
.feats { grid-area: feats; display: grid; grid-template-columns: repeat(4, 1fr); margin: 26px -26px 0; padding: 0; list-style: none; box-shadow: 0 -1px 0 rgba(231,194,124,.18); }
.feats li { display: grid; align-content: start; gap: 4px; padding: 18px 22px 20px; }
.feats li + li { box-shadow: -1px 0 0 rgba(231,194,124,.12); }
.feats b { font-size: 1rem; color: var(--gold-hi); font-weight: 650; }
.feats span { font-size: .8125rem; line-height: 1.5; color: var(--soft); }
#film .film { margin: 0 auto; }
#film .with { margin-top: 24px; }

/* Film: tilts flat and grows as it scrolls into view. */
.film { width: min(64rem, 100%); margin: 32px 0 0; perspective: 1400px; animation: pop 1s var(--out) .5s both; }
.screen { position: relative; aspect-ratio: 16 / 9; border-radius: 22px; overflow: hidden; background: #0b0907;
  box-shadow: 0 0 0 1px rgba(231,194,124,.32), 0 40px 100px -30px rgba(0,0,0,.95), 0 0 140px -40px rgba(231,194,124,.45); }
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
.drift span:nth-child(1) { left: 3%; top: 34%; --r: -10deg; --x: 10px; scale: 1; animation-duration: 1.2s, 9s; animation-delay: 0.3s, 1.5s; opacity: 0.85; }
.drift span:nth-child(2) { right: 3%; top: 30%; --r: 8deg; --x: -12px; scale: 1; animation-duration: 1.2s, 11s; animation-delay: 0.45s, 1.5s; opacity: 0.85; }
.drift span:nth-child(3) { left: 7%; top: 52%; --r: 12deg; --x: 8px; scale: 0.7; animation-duration: 1.2s, 10s; animation-delay: 0.6s, 1.5s; opacity: 0.6; }
.drift span:nth-child(4) { right: 7%; top: 50%; --r: -8deg; --x: -8px; scale: 0.75; animation-duration: 1.2s, 12s; animation-delay: 0.5s, 1.5s; opacity: 0.65; }
.drift span:nth-child(5) { left: 2%; top: 68%; --r: 6deg; --x: 14px; scale: 0.9; animation-duration: 1.2s, 13s; animation-delay: 0.7s, 1.5s; opacity: 0.75; }
.drift span:nth-child(6) { right: 2%; top: 70%; --r: -12deg; --x: -10px; scale: 0.9; animation-duration: 1.2s, 9.5s; animation-delay: 0.8s, 1.5s; opacity: 0.75; }
.drift span:nth-child(7) { left: 6%; top: 84%; --r: -6deg; --x: 12px; scale: 0.7; animation-duration: 1.2s, 11.5s; animation-delay: 0.9s, 1.5s; opacity: 0.5; }
.drift span:nth-child(8) { right: 6%; top: 86%; --r: 10deg; --x: -14px; scale: 0.7; animation-duration: 1.2s, 10.5s; animation-delay: 1s, 1.5s; opacity: 0.5; }
.drift span:nth-child(9) { left: 9%; top: 22%; --r: 4deg; --x: 6px; scale: 0.55; animation-duration: 1.2s, 14s; animation-delay: 0.35s, 1.5s; opacity: 0.4; }
.drift span:nth-child(10) { right: 9%; top: 20%; --r: -4deg; --x: -6px; scale: 0.55; animation-duration: 1.2s, 12.5s; animation-delay: 0.4s, 1.5s; opacity: 0.4; }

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

/* Assistants under the film */
.with { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 28px; animation: rise .8s var(--out) .6s both; }
.with a { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 40px; padding: 0 14px 0 10px; border-radius: 12px; color: var(--soft); font-size: .9375rem; font-weight: 500; background: rgba(21,18,14,.7); box-shadow: 0 0 0 1px var(--hair);
  transition-property: color, background-color, box-shadow; transition-duration: .15s; }
.with a:hover { color: var(--ink); background: var(--panel); box-shadow: 0 0 0 1px rgba(231,194,124,.25); }

/* Sections */
section { padding: 112px 0 0; }
.head { max-width: 44rem; margin: 0 auto 40px; text-align: center; }
h2 { margin: 0; font: 650 clamp(1.75rem, 3.2vw, 2.5rem)/1.12 var(--sans); letter-spacing: -.03em; text-wrap: balance; color: #fbf6ec; }
h2.head { margin-bottom: 40px; }
:lang(zh) h2 { letter-spacing: 0; }
.head p { margin-top: 12px; font-size: 1.0625rem; }
h3 { margin: 0; font: 600 1.0625rem/1.3 var(--sans); letter-spacing: -.01em; }
p { margin: 0; color: var(--soft); text-wrap: pretty; }
.minihead { margin: 72px 0 24px; text-align: center; font-size: 1.375rem; letter-spacing: -.02em; }
ol { margin: 0; padding: 0; list-style: none; }
ol li { position: relative; padding-left: 22px; margin-top: 10px; color: var(--soft); }
ol li:first-child { margin-top: 0; }
ol li::before { content: ""; position: absolute; left: 3px; top: .6em; width: 7px; height: 7px; rotate: 45deg; background: linear-gradient(135deg, var(--gold-hi), var(--gold-lo)); }
.note { max-width: 44rem; margin: 20px auto 0; text-align: center; font-size: .9375rem; }
/* One framed surface split by hairlines, instead of many floating cards. */
.ledger, .system, .addons, .featured, .source, .setup .panel { border-radius: 20px; background: linear-gradient(180deg, var(--panel), var(--raise)); box-shadow: var(--lift); }

/* What you can ask: a ledger */
.ledger { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1px; overflow: hidden; background: var(--hair); }
.ledger .cell { display: flex; gap: 14px; align-items: flex-start; padding: 22px 20px; background: var(--raise); transition: background-color .18s var(--ease); }
.ledger .cell:hover { background: var(--panel); }
.ledger h3 { font-size: .9375rem; }
.ledger p { margin-top: 4px; font-size: .875rem; color: #c9bb9f; }

/* Data source switch */
.source { padding: 8px; margin-bottom: 16px; }
.seg { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.seg label { display: grid; gap: 2px; padding: 14px 18px; border-radius: 14px; cursor: pointer; text-align: center; transition-property: background-color, box-shadow; transition-duration: .18s; }
.seg label:hover { background: rgba(255,240,210,.04); }
.seg b { font-size: 1rem; color: var(--ink); }
.seg span { font-size: .8125rem; color: var(--mute); }
.route { display: none; gap: 20px; padding: 28px 20px 16px; }
.nodes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
.nodes li { position: relative; display: grid; justify-items: center; align-content: start; gap: 12px; text-align: center; padding: 0; margin: 0; }
.nodes li::before { display: none; }
.nodes li:not(:last-child)::after { content: ""; position: absolute; top: 28px; left: calc(50% + 40px); width: calc(100% - 80px + 12px); height: 2px;
  background: repeating-linear-gradient(90deg, var(--gold) 0 8px, transparent 8px 16px) 0 0 / 40px 2px; opacity: .55; animation: flowline 1.2s linear infinite; }
.nodes b { display: block; font-size: .9375rem; color: var(--ink); }
.nodes p { margin-top: 4px; font-size: .8125rem; line-height: 1.5; }
.gets { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin: 0; padding: 16px 0 0; list-style: none; box-shadow: 0 -1px 0 var(--hair); }
.gets li { display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px; border-radius: 999px; font-size: .8125rem; color: var(--gold-hi); background: var(--gold-dim); }
.gets li::before { content: ""; width: 5px; height: 5px; rotate: 45deg; background: var(--gold); }
@keyframes flowline { to { background-position: -40px 0; } }
${srcRules}

/* Connect */
.copy-value { display: flex; align-items: flex-start; gap: 8px; min-width: 0; max-width: 100%; padding: 4px 6px 4px 12px; background: var(--well); border-radius: 8px; box-shadow: 0 0 0 1px var(--hair); }
.copy-value > :first-child { flex: 1; align-self: center; min-width: 0; margin: 0; padding: 0; background: none; box-shadow: none; overflow-wrap: anywhere; }
.copy-name, .copy-mac { display: inline-flex; align-items: center; vertical-align: middle; padding-block: 0; }
.copy-guide-code { display: flex; width: 100%; }
.copy-name { white-space: nowrap; }
${appIds.includes('kimi') ? `.copy-json, .copy-kimi { margin-top: 10px; }
.guide-copy .copy-kimi { margin-top: 0; }` : ''}
.copy-button { flex: none; display: grid; place-items: center; min-width: 60px; min-height: 40px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--gold-hi); font: 600 .75rem/1.2 var(--sans); cursor: pointer; }
.copy-button[hidden] { display: none; }
.copy-button span { display: grid; place-items: center; min-width: 100%; padding: 5px 6px; border-radius: inherit; background: var(--gold-dim); transition: color .15s, background-color .15s, transform .15s; }
.copy-button:hover span { background: var(--edge); }
.copy-button:active span { transform: scale(.96); }
.url { display: flex; align-items: center; justify-content: space-between; gap: 4px 12px; padding: 8px 14px 8px 20px; border-radius: 16px; background: var(--well); box-shadow: 0 0 0 1px var(--hair); margin-bottom: 16px; }
.url small { color: var(--mute); font-size: .8125rem; }
.copy-url { align-items: center; padding: 0; box-shadow: none; }
.url code { font-size: 1.0625rem; color: var(--gold-hi); white-space: nowrap; overflow-x: auto; user-select: all; -webkit-user-select: all; }
.tabs { position: relative; }
.tablist { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin: 0 auto; padding: 6px; border-radius: 16px; background: var(--raise); box-shadow: 0 0 0 1px var(--hair); width: fit-content; max-width: 100%; }
.tablist label { display: inline-flex; align-items: center; justify-content: center; min-height: 40px; padding: 0 16px; border-radius: 11px; cursor: pointer; color: var(--soft); font-weight: 600; font-size: .9375rem;
  transition-property: color, background-color; transition-duration: .15s; }
.tablist label:hover { color: var(--ink); }
.panels { margin-top: 14px; }
.panel { display: none; grid-template-columns: 1fr auto; gap: 20px 32px; align-items: start; padding: 28px; }
.panel aside { display: grid; gap: 12px; align-content: start; }
.fallback { margin-top: 12px; font-size: .875rem; color: var(--soft); }
.status { grid-column: 1 / -1; position: relative; padding: 12px 14px 12px 34px; border-radius: 14px; background: var(--gold-dim); box-shadow: inset 0 0 0 1px rgba(231,194,124,.22); font-size: .875rem; color: var(--soft); }
.status::before { content: ""; position: absolute; left: 14px; top: 1.15em; width: 8px; height: 8px; border-radius: 50%; background: var(--gold); box-shadow: 0 0 0 4px rgba(231,194,124,.18); }
.status b { color: var(--gold-hi); font-weight: 600; }
${tabRules('app', appIds)}
${tabRules('os', ['windows', 'mac'])}

/* How it works: one system panel (pipeline, guarantees, storage) */
@keyframes packet { 0% { left: 12.5%; opacity: 0; } 10% { opacity: 1; } 90% { opacity: 1; } 100% { left: 87.5%; opacity: 0; } }
.system { overflow: hidden; }
.pipe { position: relative; display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin: 0; padding: 32px 28px 28px; list-style: none; }
.pipe li { position: relative; display: grid; justify-items: center; align-content: start; gap: 12px; padding: 0; margin: 0; text-align: center; }
.pipe li::before { display: none; }
.pipe li:not(:last-child)::after { content: ""; position: absolute; top: 28px; left: calc(50% + 40px); width: calc(100% - 80px + 16px); height: 2px; background: linear-gradient(90deg, var(--gold-lo), var(--gold)); opacity: .5; }
.pipe li { z-index: 1; }
.pipe::after { content: ""; position: absolute; z-index: 0; top: 55px; left: 12.5%; width: 10px; height: 10px; margin-left: -5px; border-radius: 50%; background: #fff1c9;
  box-shadow: 0 0 0 4px rgba(231,194,124,.25), 0 0 18px 4px rgba(255,200,110,.7); animation: packet 4.5s cubic-bezier(.45,0,.55,1) infinite; }
.pipe b { display: block; font-size: 1rem; }
.pipe p { margin-top: 4px; font-size: .875rem; }
.never { display: grid; grid-template-columns: repeat(4, 1fr); margin: 0; padding: 0; list-style: none; background: var(--well); box-shadow: 0 -1px 0 var(--hair), 0 1px 0 var(--hair); }
.never li { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 14px 12px; font-size: .875rem; color: var(--soft); text-align: center; }
.never li::before { content: ""; flex: none; width: 12px; height: 12px; border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--gold); background: linear-gradient(45deg, transparent 44%, var(--gold) 44% 56%, transparent 56%); }
.stores { display: grid; grid-template-columns: repeat(3, 1fr); }
.stores div { display: grid; gap: 6px; align-content: start; padding: 24px 28px; }
.stores div + div { box-shadow: -1px 0 0 var(--hair); }
.stores h3 { font-size: 1rem; }
.stores p { font-size: .875rem; }
.stores a { justify-self: start; font-size: .875rem; font-weight: 600; white-space: nowrap; }

/* Authorization: three windows */
@keyframes typing { from { clip-path: inset(0 100% 0 0); } 40%, 100% { clip-path: inset(0 0 0 0); } }
@keyframes caret { 50% { border-color: transparent; } }
@keyframes cursor { 0%, 30% { translate: 60px 46px; opacity: 0; } 45% { opacity: 1; } 60%, 68% { translate: 0 0; scale: 1; } 72% { scale: .8; } 76%, 100% { translate: 0 0; scale: 1; opacity: 1; } }
@keyframes press { 0%, 70% { filter: none; } 74% { filter: brightness(1.25); scale: .96; } 80%, 100% { filter: none; scale: 1; } }
@keyframes ringpulse { 0%, 70% { box-shadow: 0 0 0 0 rgba(231,194,124,0); } 76% { box-shadow: 0 0 0 0 rgba(231,194,124,.6); } 100% { box-shadow: 0 0 0 14px rgba(231,194,124,0); } }
@keyframes okpop { 0%, 35% { opacity: 0; scale: .25; filter: blur(4px); } 45%, 100% { opacity: 1; scale: 1; filter: blur(0); } }
@keyframes fadeup { 0%, 45% { opacity: 0; translate: 0 8px; } 60%, 100% { opacity: 1; translate: 0 0; } }
.auth { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; align-items: stretch; }
.win { display: grid; grid-template-rows: auto 1fr; gap: 14px; margin: 0; }
.win figcaption { text-align: center; font-weight: 600; color: var(--ink); }
.pane { position: relative; display: grid; align-content: start; gap: 10px; padding: 18px; border-radius: 18px; background: #f6f3ee; color: #231d14; box-shadow: 0 0 0 1px rgba(231,194,124,.25), 0 30px 60px -20px rgba(0,0,0,.8); font-size: .8125rem; overflow: hidden; }
.win.w3 .pane { background: #fff; }
.field { display: grid; gap: 4px; }
.field small { color: #7b7266; font-size: .6875rem; }
.field span { padding: 8px 10px; border-radius: 9px; background: #fff; box-shadow: inset 0 0 0 1px #e2dbd0; font-size: .75rem; white-space: nowrap; overflow: hidden; }
.field .type { color: #1d1408; font-family: var(--mono); font-size: .6875rem; animation: typing 5s steps(34) infinite; }
.fake-btn { justify-self: end; display: inline-flex; align-items: center; min-height: 32px; padding: 0 14px; border-radius: 999px; font-weight: 600; font-size: .75rem; background: #1d1a15; color: #fff; }
.addr { justify-self: stretch; padding: 5px 10px; border-radius: 999px; background: #e9e3d9; color: #6e6455; font: .6875rem/1.4 var(--mono); text-align: center; }
.addr::before { content: "🔒 "; }
.crumb { color: #8a8073; font-size: .6875rem; }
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
.cursor { position: absolute; right: -10px; bottom: -10px; width: 16px; height: 20px; pointer-events: none; animation: cursor 5s var(--out) infinite;
  background: #fff; clip-path: polygon(0 0, 100% 62%, 58% 66%, 78% 100%, 62% 100%, 42% 70%, 0 90%); filter: drop-shadow(0 0 1px #000) drop-shadow(0 2px 3px rgba(0,0,0,.5)); }
.bubble { justify-self: end; max-width: 90%; padding: 8px 12px; border-radius: 14px 14px 4px 14px; background: #efede9; font-size: .8125rem; }
.chip { justify-self: start; display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: #f2efe9; color: #5b5246; font: .6875rem/1.4 var(--mono); }
.chip i { font-style: normal; color: #2f8a3a; font-weight: 700; animation: okpop 5s var(--ease) infinite; }
.ans { margin: 0; color: #231d14; font-size: .8125rem; animation: fadeup 5s var(--out) infinite; }
.mini { display: grid; gap: 6px; margin: 2px 0 0; padding: 0; list-style: none; animation: fadeup 5s var(--out) infinite; animation-delay: .15s; }
.mini li { display: flex; align-items: center; gap: 10px; padding: 6px 10px 6px 6px; margin: 0; border-radius: 10px; background: #f6f3ee; color: #3d352a; }
.mini li::before { display: none; }
.mini span { flex: 1; }
.mini b { font-weight: 700; color: #2f8a3a; }
.mini b.fix { color: #c2462b; }

/* Assistant logos */
.logo-svg, .logo-img { flex: none; width: 20px; height: 20px; }
.logo-img { border-radius: 6px; box-shadow: 0 0 0 1px rgba(255,255,255,.08); }
.with a, .tablist label { gap: 8px; }
.tablist label:has(.logo-img), .with a:has(.logo-img) { padding-left: 12px; }
.btn .logo-svg, .btn .logo-img { width: 18px; height: 18px; }

/* Addons */
.featured { display: grid; grid-template-columns: auto 1fr auto; gap: 18px; align-items: center; padding: 24px; margin-bottom: 14px; }
.links { display: flex; flex-wrap: wrap; gap: 8px; }
.links a { display: inline-flex; align-items: center; justify-content: center; min-height: 40px; padding: 0 14px; border-radius: 12px; color: var(--ink); font-size: .875rem; font-weight: 600; background: rgba(255,240,210,.06); box-shadow: inset 0 0 0 1px var(--hair);
  transition-property: background-color; transition-duration: .15s; }
.links a:hover { background: rgba(255,240,210,.11); color: var(--ink); }
.addons { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1px; overflow: hidden; background: var(--hair); }
.addon { display: grid; grid-template-columns: auto 1fr auto; gap: 14px; align-items: center; padding: 16px 18px 16px 16px; background: var(--raise); color: var(--ink); transition: background-color .15s var(--ease); }
.addon:hover { color: var(--ink); background: var(--panel); }
.addon b { font-weight: 600; }
.addon p { font-size: .875rem; }
.addon i.go { font-style: normal; color: var(--mute); transition-property: translate, color; transition-duration: .15s; }
.addon:hover i.go { translate: 2px 0; color: var(--gold); }
.tag { display: inline-block; margin-left: 8px; padding: 1px 8px; border-radius: 999px; font-size: .6875rem; font-weight: 600; letter-spacing: .02em; vertical-align: 2px; color: var(--gold-hi); background: var(--gold-dim); }
.cmds { display: flex; flex-wrap: wrap; gap: 8px 18px; margin-top: 14px; font-size: .875rem; color: var(--soft); }
.cmds span { display: inline-flex; gap: 8px; align-items: baseline; }
.more { margin-top: 14px; border-radius: 20px; box-shadow: inset 0 0 0 1px var(--hair); }
.more summary { display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 0 22px; cursor: pointer; list-style: none; font-weight: 600; }
.more summary::-webkit-details-marker { display: none; }
.more summary span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 400; font-size: .875rem; color: var(--mute); }
.more summary::after { content: "+"; color: var(--gold); font-size: 1.25rem; transition: rotate .2s var(--ease); }
.more[open] summary::after { rotate: 45deg; }
.more .addons { border-radius: 0 0 20px 20px; box-shadow: 0 -1px 0 var(--hair); }

/* FAQ */
.narrow { max-width: 48rem; }
.faq { box-shadow: 0 -1px 0 var(--hair); }
.faq details { box-shadow: 0 1px 0 var(--hair); }
.faq summary { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 64px; padding: 0 4px; cursor: pointer; list-style: none; font-weight: 600; font-size: 1.0625rem; color: var(--ink); }
.faq summary::-webkit-details-marker { display: none; }
.faq summary::after { content: "+"; flex: none; color: var(--gold); font-size: 1.375rem; font-weight: 400; transition: rotate .2s var(--ease); }
.faq details[open] summary::after { rotate: 45deg; }
.faq details p { padding: 0 4px 22px; max-width: 66ch; }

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
footer .glama img { display: block; height: 20px; width: auto; opacity: .7; filter: saturate(.35); transition-property: opacity, filter; transition-duration: .2s; }
footer .glama:hover img { opacity: 1; filter: none; }
footer p { color: var(--mute); font-size: .8125rem; }

/* Long-form page */
.doc { max-width: 46rem; margin: 0 auto; padding: 56px 28px 0; }
.doc h1 { font-size: clamp(1.8rem, 4vw, 2.4rem); margin-bottom: 18px; }
.doc h2 { font: 600 1.125rem/1.3 var(--sans); color: var(--gold); margin: 30px 0 8px; letter-spacing: 0; }
.doc p { margin-bottom: 12px; }

/* Picture guide */
.guide-entry { margin: -20px auto 24px; }
.guide { max-width: 68rem; }
.guide-intro { padding: clamp(36px, 6vw, 72px) 0 32px; }
.guide-intro h1 { display: block; font-size: clamp(2rem, 5vw, 3.375rem); }
.guide-intro p { max-width: 62ch; margin-top: 14px; font-size: clamp(1rem, 2vw, 1.125rem); }
.guide-step { padding: 28px 0 0; margin-top: 32px; border-top: 1px solid var(--hair); }
.guide-intro + .guide-step { margin-top: 0; }
.guide-heading { margin-bottom: 18px; font-size: clamp(1.375rem, 3vw, 1.875rem); text-wrap: wrap; }
.guide-heading span { color: var(--gold); margin-inline-end: .18em; }
.guide .tablist { display: flex; justify-content: flex-start; width: fit-content; margin: 0; }
.guide .tablist label { padding-inline: 12px; }
.guide-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.75fr); gap: clamp(20px, 4vw, 44px); align-items: start; }
.guide-choice { display: none; }
.guide-copy { display: grid; gap: 12px; justify-items: start; min-width: 0; }
.guide-copy .btn { max-width: 100%; text-align: center; white-space: normal; }
.guide-copy ul { margin: 0; padding-inline-start: 1.25em; color: var(--soft); }
.guide-copy li + li { margin-top: 8px; }
.guide-art { display: block; width: 100%; height: auto; border-radius: 14px; box-shadow: var(--lift); }
.guide-code, .guide-prompt { user-select: all; -webkit-user-select: all; }
.guide-more { margin-top: 16px; }
.guide + footer { margin-top: 64px; }

@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } *, *::before, *::after { transition: none !important; animation: none !important; } .embers { display: none; } }
@media (max-width: 1199px) { .drift { display: none; } }
@media (max-width: 960px) {
  .stage { grid-template-columns: minmax(0, 1fr); grid-template-areas: "sheet" "beam" "chat" "feats"; padding: 16px 16px 0; border-radius: 22px; }
  .beam { justify-self: center; width: 2px; height: 22px; margin: 6px 0; background: repeating-linear-gradient(180deg, rgba(231,194,124,.55) 0 5px, transparent 5px 10px); }
  .beam i { display: none; }
  .sheet { grid-template-columns: auto 1fr; align-items: center; gap: 12px 16px; }
  .sheet .slots { grid-column: 1 / -1; grid-template-columns: repeat(8, 1fr); }
  .sheet .sync { grid-row: 1; grid-column: 2; justify-self: end; }
  .feats { grid-template-columns: repeat(2, 1fr); margin: 16px -16px 0; }
  .feats li:nth-child(3) { box-shadow: 0 -1px 0 rgba(231,194,124,.12); }
  .feats li:nth-child(4) { box-shadow: -1px 0 0 rgba(231,194,124,.12), 0 -1px 0 rgba(231,194,124,.12); }
  .ledger { grid-template-columns: repeat(2, 1fr); }
  .pipe { grid-template-columns: repeat(2, 1fr); gap: 28px 16px; }
  .pipe li:nth-child(2)::after, .pipe::after { display: none; }
  .never { grid-template-columns: repeat(2, 1fr); }
  .stores { grid-template-columns: 1fr; }
  .stores div + div { box-shadow: 0 -1px 0 var(--hair); }
  .auth { grid-auto-flow: column; grid-template-columns: none; grid-auto-columns: min(78%, 22rem); overflow-x: auto; scroll-snap-type: x mandatory; padding: 4px 28px 20px; margin: 0 -28px; scrollbar-width: none; }
  .auth::-webkit-scrollbar { display: none; }
  .win { scroll-snap-align: center; }
  .auth { align-items: start; }
  .addons { grid-template-columns: repeat(2, 1fr); }
  .panel { grid-template-columns: 1fr; gap: 20px; }
  .featured { grid-template-columns: auto 1fr; }
  .featured .links { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(4, 1fr); }
}
@media (max-width: 720px) {
  .guide-row { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 640px) {
  .wrap { padding: 0 18px; }
  .top .wrap { height: 56px; }
  .top nav a.hide { display: none; }
  .guide-entry { margin-top: -8px; }
  .guide .tablist label { padding-inline: 8px; }
  .guide-step { padding-top: 22px; margin-top: 26px; }
  .hero { padding-top: 32px; }
  .stage { grid-template-areas: "sheet" "chat" "feats"; margin-top: 20px; }
  .sheet { padding: 10px; gap: 8px; margin-bottom: 10px; }
  .sheet .slots, .beam { display: none; }
  .sheet .sync { margin: 0; white-space: nowrap; }
  .who b { font-size: .9375rem; }
  .chat { padding: 14px 14px 16px; }
  .chat .bubble, .chat .ans { font-size: .875rem; }
  .demos .tablist label { font-size: .75rem; }
  .feats li { padding: 14px 14px 16px; }
  .feats b { font-size: .9375rem; }
  .feats span { font-size: .75rem; }
  .sub { margin-top: 16px; font-size: 1rem; }
  .cta { margin-top: 20px; flex-direction: column; gap: 0; }
  .check { margin-top: 0; }
  .btn { min-height: 48px; padding: 0 18px; }
  .film { margin-top: 28px; width: calc(100% + 16px); }
  .screen { border-radius: 12px; }
  .with { display: grid; grid-template-columns: repeat(3, 1fr); width: 100%; margin-top: 20px; gap: 6px; }
  .with a { padding: 0 8px; font-size: .8125rem; gap: 6px; }
  .with .logo-svg, .with .logo-img { width: 16px; height: 16px; }
  section { padding-top: 72px; }
  h2.head, .head { margin-bottom: 24px; }
  .ledger .cell { flex-direction: column; gap: 10px; padding: 16px 14px; }
  .ledger h3 { font-size: .875rem; }
  .ledger p { font-size: .8125rem; }
  .seg label { padding: 12px 8px; }
  .seg b { font-size: .9375rem; }
  .seg span { font-size: .75rem; }
  .route { padding: 20px 12px 12px; }
  .nodes { grid-template-columns: 1fr; gap: 18px; }
  .nodes li { grid-template-columns: auto 1fr; justify-items: start; align-items: center; text-align: left; gap: 14px; }
  .nodes li:not(:last-child)::after { top: 60px; left: 27px; width: 2px; height: 14px; background: var(--gold); opacity: .4; animation: none; }
  .url { flex-direction: column; align-items: stretch; padding: 8px 12px; }
  .url code { font-size: clamp(.6875rem, 3vw, .875rem); }
  .tablist { display: grid; grid-template-columns: repeat(3, 1fr); width: 100%; }
  .tablist label { padding: 0 4px; font-size: .8125rem; gap: 6px; white-space: nowrap; }
  .tablist .logo-svg, .tablist .logo-img { width: 16px; height: 16px; }
  .panel { padding: 20px; }
  .auth { padding: 4px 18px 16px; margin: 0 -18px; grid-auto-columns: 82%; }
  .pipe { grid-template-columns: 1fr; gap: 20px; padding: 24px 20px; }
  .pipe li { grid-template-columns: auto 1fr; justify-items: start; align-items: center; text-align: left; gap: 14px; }
  .pipe li::after { display: none; }
  .never li { justify-content: flex-start; text-align: left; padding: 12px 16px; font-size: .8125rem; }
  .stores div { padding: 18px 20px; }
  .featured { padding: 20px; gap: 14px; align-items: start; }
  .featured .links { grid-template-columns: repeat(2, 1fr); }
  .addons { grid-template-columns: 1fr; }
  .addon { padding: 12px 14px 12px 12px; }
  .more summary { padding: 0 18px; }
  .faq summary { min-height: 56px; font-size: 1rem; }
}
`
