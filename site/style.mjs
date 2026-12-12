// Look for wowforeverlink.com, shared with the RedNote carousel: warm near-black, one gold, a white heading with its
// key phrase in gold, one grey line, one large visual. Cinzel only for the wordmark; layered shadows instead of borders.
// Tabs are radio inputs. Cinzel is self-hosted (OFL, site/assets/Cinzel-OFL.txt).
const tabRules = (group, ids) => ids.map(id => `
#${group}-${id}:checked ~ .tablist label[for="${group}-${id}"] { color: #1d1408; background: linear-gradient(180deg, var(--gold-hi), var(--gold)); box-shadow: inset 0 1px 0 rgba(255,250,230,.6), 0 4px 14px rgba(0,0,0,.35); }
#${group}-${id}:focus-visible ~ .tablist label[for="${group}-${id}"] { outline: 2px solid var(--gold); outline-offset: 2px; }
#${group}-${id}:checked ~ .panels .p-${id} { display: block; }`).join('')

// The AI picker keeps each logo in its own colors: the chosen tile gets a gold ring instead of a gold fill.
const pickRules = ids => ids.map(id => `
#app-${id}:checked ~ .picker label[for="app-${id}"] { color: var(--gold-hi); background: rgba(231,194,124,.12); box-shadow: inset 0 0 0 1px rgba(231,194,124,.6); }
#app-${id}:focus-visible ~ .picker label[for="app-${id}"] { outline: 2px solid var(--gold); outline-offset: 2px; }
#app-${id}:checked ~ .panels .p-${id} { display: block; }`).join('')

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
  --hit: 40px;
  --lift: 0 0 0 1px var(--hair), inset 0 1px 0 rgba(255,240,210,.04), 0 1px 2px rgba(0,0,0,.4), 0 16px 40px -12px rgba(0,0,0,.55);
  --glow: 0 0 0 1px rgba(231,194,124,.35), 0 30px 60px -20px rgba(0,0,0,.9), 0 0 80px -20px rgba(231,194,124,.35);
  --sans: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI Variable Display", "Segoe UI", Inter, Roboto, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  --ease: cubic-bezier(.2,0,0,1); --out: cubic-bezier(.22,1,.36,1);
  font: 1rem/1.6 var(--sans);
  -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; font-synthesis: none;
  -webkit-text-size-adjust: 100%; text-size-adjust: 100%;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 72px; }
body { margin: 0; color: var(--ink); background: radial-gradient(ellipse 80% 40rem at 50% 0, rgba(231,194,124,.07), transparent 70%), var(--bg); }
a { color: var(--gold); text-decoration: none; }
a:hover { color: var(--gold-hi); }
p a, li a { text-decoration: underline; text-decoration-color: var(--edge); text-underline-offset: .2em; text-decoration-thickness: 1px; }
:focus-visible { outline: 2px solid var(--gold); outline-offset: 3px; border-radius: 6px; }
::selection { background: rgba(231,194,124,.32); color: #fff8ea; }
strong { color: var(--ink); font-weight: 600; }
em { font-style: normal; color: var(--gold-hi); }
code { font: .875em/1.4 var(--mono); color: var(--ink); background: var(--well); padding: .14em .42em; border-radius: 6px; box-shadow: 0 0 0 1px var(--hair); overflow-wrap: anywhere; }
pre { margin: 10px 0 0; padding: 12px 14px; background: var(--well); border-radius: 12px; box-shadow: 0 0 0 1px var(--hair); white-space: pre-wrap; word-break: break-word; font: .8125rem/1.55 var(--mono); color: var(--ink); user-select: all; -webkit-user-select: all; }
.wrap { width: 100%; max-width: 72rem; margin: 0 auto; padding: 0 28px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
p { margin: 0; color: var(--soft); text-wrap: pretty; }
ol, ul { margin: 0; padding: 0; list-style: none; }
h2 { margin: 0; font: 700 clamp(1.75rem, 3.2vw, 2.5rem)/1.15 var(--sans); letter-spacing: -.025em; text-wrap: balance; color: #fbf6ec; }
h3 { margin: 0; font: 600 1.0625rem/1.3 var(--sans); letter-spacing: -.01em; }
:lang(zh) :is(h2, .block-title) { letter-spacing: 0; }

/* Icon tile (README diagrams): dark-gold rim, bevel. Radii are concentric: outer = inner + padding. */
.tile { position: relative; flex: none; display: inline-block; width: 40px; height: 40px; padding: 2px; border-radius: 9px;
  background: linear-gradient(160deg, #b08c4c, var(--frame) 45%, #3b2c16); box-shadow: 0 0 0 1px rgba(0,0,0,.85), 0 3px 8px rgba(0,0,0,.45); }
.tile span { position: relative; display: block; width: 36px; height: 36px; overflow: hidden; border-radius: 7px; background: #000; }
.tile img { position: absolute; inset: -1px; width: 38px; height: 38px; }
.tile span::after { content: ""; position: absolute; inset: 0; border-radius: inherit;
  box-shadow: inset 0 0 0 1px rgba(0,0,0,.7), inset 0 1px 0 1px rgba(255,235,190,.16), inset 0 -8px 12px rgba(0,0,0,.3); }
.tile.sm { width: 30px; height: 30px; border-radius: 8px; }
.tile.sm span { width: 26px; height: 26px; border-radius: 6px; }
.tile.sm img { inset: -1px; width: 28px; height: 28px; }

/* Top bar */
.top { position: sticky; top: 0; z-index: 10; background: rgba(12,10,8,.72); -webkit-backdrop-filter: saturate(140%) blur(14px); backdrop-filter: saturate(140%) blur(14px); box-shadow: 0 1px 0 var(--hair); }
.top .wrap { display: flex; align-items: center; justify-content: space-between; gap: 16px; height: 60px; }
.brand { display: flex; align-items: center; min-height: var(--hit); gap: 10px; color: var(--gold); font: 700 1.0625rem/1 "Cinzel", Georgia, serif; letter-spacing: .04em; }
.brand img { width: 26px; height: 26px; }
.top nav { display: flex; align-items: center; gap: 2px; }
.top nav a { display: inline-flex; align-items: center; min-width: var(--hit); min-height: var(--hit); justify-content: center; padding: 0 12px; border-radius: 10px; color: var(--soft); font-size: .9375rem;
  transition-property: color, background-color, scale; transition-duration: .15s; }
.top nav a:hover { color: var(--ink); background: rgba(255,240,210,.06); }
.top nav a.pill { margin-left: 8px; padding: 0 14px; border-radius: 999px; color: #1d1408; font-weight: 600; background: linear-gradient(180deg, var(--gold-hi), var(--gold)); box-shadow: inset 0 1px 0 rgba(255,250,230,.6); }
.top nav a.pill:hover { color: #1d1408; filter: brightness(1.06); }

/* Hero: title, one line, one button, one quiet line, then the sample chat as proof. */
@keyframes rise { from { opacity: 0; translate: 0 14px; filter: blur(4px); } to { opacity: 1; translate: 0 0; filter: blur(0); } }
@keyframes shimmer { to { background-position: 200% 50%; } }
.hero { position: relative; isolation: isolate; overflow: hidden; padding: 48px 0 8px; text-align: center; background: url("/hero.jpg") 50% 0 / cover no-repeat, #0d1517; }
.hero::before { content: ""; position: absolute; inset: 0; z-index: -1;
  background: radial-gradient(ellipse 60% 50% at 50% 28%, rgba(12,10,8,.62), rgba(12,10,8,.2) 75%), linear-gradient(180deg, rgba(12,10,8,.15) 0%, rgba(12,10,8,.55) 45%, var(--bg) 82%); }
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
.sub { margin: 20px auto 0; max-width: 42rem; font-size: clamp(1.0625rem, 1.6vw, 1.1875rem); color: var(--soft); animation: rise .8s var(--out) .24s both; text-wrap: balance; }
.sub .game-title { white-space: nowrap; }
.hero-actions { display: grid; justify-items: center; gap: 4px; width: min(100%, 34rem); margin-top: 24px; }
.hero-actions [hidden] { display: none; }
.download-note { margin-top: 6px; font-size: .8125rem; }
.download-links { display: flex; justify-content: center; gap: 0 16px; }
.download-links a, .download-retry { display: inline-flex; align-items: center; gap: 4px; min-width: var(--hit); min-height: var(--hit); padding-inline: 4px; color: var(--soft); font-size: .875rem; transition-property: color, scale; transition-duration: .15s; }
.download-links a:hover, .download-retry:hover { color: var(--gold-hi); text-decoration: underline; text-underline-offset: .2em; }
.download-links a:active, .download-retry:active { scale: .96; }

/* Installer handoff pages */
.download-page { max-width: 49rem; padding-top: clamp(40px, 6vw, 84px); }
.download-page h1 { display: block; font-size: clamp(1.875rem, 4vw, 3rem); text-wrap: balance; }
.download-retry { margin-top: 8px; padding-inline: 0; text-decoration: underline; text-decoration-color: var(--edge); text-underline-offset: .24em; }
.download-instructions { display: grid; gap: 20px; margin-top: 24px; font-size: clamp(1rem, 1.5vw, 1.125rem); }
.download-warning { display: grid; gap: 10px; }
.smartscreen-art { width: min(100%, 35rem); aspect-ratio: 4 / 3; overflow: hidden; border-radius: 14px; outline: 1px solid oklch(1 0 0 / .1); outline-offset: -1px; }
.smartscreen-art img { display: block; width: 154%; height: auto; }
.download-page .copy-value { align-items: center; padding: 8px 12px; }
.download-page .copy-value > pre { white-space: pre; overflow-x: auto; overflow-wrap: normal; word-break: normal; scrollbar-width: thin; scrollbar-color: var(--frame) transparent; }
.download-finish { display: grid; justify-items: start; gap: 12px; padding-top: 16px; border-top: 1px solid var(--hair); }

/* Buttons */
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 52px; padding: 0 26px; border-radius: 999px;
  font: 600 1rem/1 var(--sans); transition-property: scale, filter, background-color, color, box-shadow; transition-duration: .15s; transition-timing-function: var(--ease); }
.btn.gold { color: #1d1408; background: linear-gradient(180deg, var(--gold-hi), var(--gold) 55%, var(--gold-lo)); box-shadow: inset 0 1px 0 rgba(255,250,230,.6), 0 0 0 1px rgba(60,40,10,.9), 0 12px 32px -8px rgba(231,194,124,.5); }
.btn.gold:hover { color: #1d1408; filter: brightness(1.06); box-shadow: inset 0 1px 0 rgba(255,250,230,.6), 0 0 0 1px rgba(60,40,10,.9), 0 16px 40px -8px rgba(231,194,124,.65); }
.btn .arrow { display: inline-block; transition: translate .2s var(--ease); }
.btn:hover .arrow { translate: 3px 0; }
.btn.ghost { min-height: 44px; padding: 0 18px; color: var(--ink); background: rgba(255,240,210,.06); box-shadow: inset 0 0 0 1px rgba(240,220,180,.14); }
.btn.ghost:hover { color: var(--ink); background: rgba(255,240,210,.11); }
.btn:active, .top nav a:active, .tablist label:active, .more-line summary:active { scale: .96; }

/* Sample chat (light, like the assistant's own window) */
.pane { position: relative; display: grid; align-content: start; gap: 10px; padding: 18px; border-radius: 18px; background: #f6f3ee; color: #231d14; font-size: .8125rem; overflow: hidden; }
.hero .chat { width: min(44rem, 100%); margin-top: 36px; text-align: left; box-shadow: var(--glow); }
.chat { gap: 10px; padding: 16px 20px 18px; font-size: .9375rem; }
.chat-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding-bottom: 8px; box-shadow: 0 1px 0 #e7e0d5; }
.chat-assistant { height: 26px; overflow: hidden; }
.sample { color: #66594a; font-size: .75rem; }
@keyframes rot { to { translate: 0 -75%; } }
.rot { display: grid; grid-auto-rows: 26px; animation: rot 12s steps(4, jump-none) infinite; }
.assistant-name { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: .875rem; color: #231d14; }
.rot .logo-svg, .rot .logo-img { width: 18px; height: 18px; }
.demos .tablist { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); width: 100%; padding: 4px; gap: 4px; border-radius: 12px; background: #eae3d8; box-shadow: none; }
.demos .tablist label { min-height: var(--hit); padding: 0 4px; border-radius: 8px; color: #625445; font-size: .8125rem; }
.demos .tablist label:hover { color: #231d14; background: #f6f3ee; }
.demos .panels { margin-top: 12px; }
.demo { display: none; gap: 8px; }
${tabRules('demo', ['gold', 'fight', 'ready', 'auction']).replaceAll('display: block', 'display: grid')}
.bubble { justify-self: end; max-width: 100%; padding: 8px 12px; border-radius: 14px 14px 4px 14px; background: #e9e2d7; font-size: .9375rem; }
.chat .chip { display: inline-flex; align-items: center; justify-self: start; gap: 6px; padding: 4px 9px; border-radius: 999px; background: #ebe6dd; color: #514538; font-size: .75rem; font-weight: 600; line-height: 1.4; }
.chat .chip span { color: #276032; }
.ans { margin: 0; color: #231d14; font-size: .9375rem; line-height: 1.55; }
.ans strong { color: #1d1408; }
.mini { display: grid; gap: 4px; margin: 2px 0 0; font-size: .8125rem; }
.mini li { display: flex; align-items: center; gap: 10px; padding: 6px 10px 6px 6px; border-radius: 14px; background: #fff; color: #3d352a; }
.mini span { flex: 1; }
.mini b { font-weight: 700; color: #393026; text-align: right; }
.mini b.fix { color: #a63724; }

/* Sections and blocks: one idea each */
section { padding: 88px 0 0; }
.head { max-width: 44rem; margin: 0 auto 28px; text-align: center; }
.block { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: clamp(28px, 5vw, 64px); align-items: center; padding: 32px 0; }
.approval .char { font-size: .75rem; }
.block-text { display: grid; justify-items: start; align-content: center; gap: 14px; min-width: 0; }
.block-title { margin: 0; font: 700 clamp(1.625rem, 2.6vw, 2.125rem)/1.2 var(--sans); letter-spacing: -.02em; color: #fbf6ec; text-wrap: balance; }
.block-title em { white-space: nowrap; }
.block-line { font-size: 1.0625rem; line-height: 1.6; }
.block-note { font-size: .875rem; color: var(--mute); }
.block-visual { min-width: 0; }
.pictured .block-visual { align-self: start; }
.note { max-width: 44rem; margin: 0 auto; text-align: center; font-size: .9375rem; }
.card { display: grid; gap: 14px; align-content: start; min-width: 0; padding: 20px; border-radius: 20px; background: linear-gradient(180deg, var(--panel), var(--raise)); box-shadow: var(--lift); }
.shot { overflow: hidden; border-radius: 16px; box-shadow: var(--glow); }
.shot img { display: block; width: 100%; height: auto; }
/* Keep the voice demo beside the instructions, then between the intro and steps on phones. */
.voice { max-width: 58rem; margin: auto; padding: 0; grid-template-columns: minmax(0, 1fr) 40%; row-gap: 24px; }
.voice .block-text { align-self: end; }
.voice .block-title span { white-space: nowrap; }
.voice video { grid-area: 1 / 2 / 3; width: 100%; height: auto; aspect-ratio: 3 / 4; background: var(--well); }
.voice-steps { align-self: start; text-wrap: pretty; }
.p-chatgpt .more-line { margin-top: 12px; }
/* The sample answer sits in the middle of its picture: show just the card. */
.crop-ask { aspect-ratio: 840 / 370; }
.crop-ask img { width: 121.9%; max-width: none; margin: -8.33% 0 0 -10.95%; }

/* Steps: gold diamonds, only where a short list is unavoidable */
.steps { display: grid; gap: 10px; }
.steps li { position: relative; padding-left: 22px; color: var(--soft); }
.steps li::before { content: ""; position: absolute; left: 3px; top: .6em; width: 7px; height: 7px; rotate: 45deg; background: linear-gradient(135deg, var(--gold-hi), var(--gold-lo)); }
.add-card .btn { justify-self: start; }
.fallback { font-size: .875rem; color: var(--mute); }
.fallback strong { color: var(--soft); }

/* Copyable values */
.copy-value { display: flex; align-items: flex-start; gap: 8px; min-width: 0; max-width: 100%; padding: 4px 6px 4px 12px; background: var(--well); border-radius: 10px; box-shadow: 0 0 0 1px var(--hair); }
.copy-value > :first-child { flex: 1; align-self: center; min-width: 0; margin: 0; padding: 0; background: none; box-shadow: none; overflow-wrap: anywhere; }
.copy-name, .copy-mac { display: inline-flex; align-items: center; vertical-align: middle; padding-block: 0; }
.copy-guide-code { display: flex; width: 100%; }
.copy-name { white-space: nowrap; }
${appIds.includes('kimi') ? `.copy-json, .copy-kimi { margin-top: 10px; }` : ''}
.copy-button { flex: none; display: grid; place-items: center; min-width: 60px; min-height: var(--hit); padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--gold-hi); font: 600 .75rem/1.2 var(--sans); cursor: pointer; }
.copy-button[hidden] { display: none; }
.copy-button span { display: grid; place-items: center; min-width: 100%; padding: 5px 6px; border-radius: inherit; background: var(--gold-dim); transition-property: color, background-color, scale; transition-duration: .15s; }
.copy-button:hover span { background: var(--edge); }
.copy-button:active span { scale: .96; }
.url { display: grid; gap: 2px; padding: 8px 8px 6px 14px; border-radius: 14px; background: var(--well); box-shadow: 0 0 0 1px rgba(231,194,124,.3); }
.url small { color: var(--mute); font-size: .75rem; }
.copy-url { align-items: center; padding: 0; background: none; box-shadow: none; }
.url code { font: 600 1rem/1.4 var(--mono); color: var(--gold-hi); white-space: nowrap; overflow-x: auto; user-select: all; -webkit-user-select: all; scrollbar-width: none; }

/* Tabs */
.tabs { position: relative; }
.tablist { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin: 0 auto; padding: 6px; border-radius: 16px; background: var(--raise); box-shadow: 0 0 0 1px var(--hair); width: fit-content; max-width: 100%; }
.tablist label { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-width: var(--hit); min-height: var(--hit); padding: 0 16px; border-radius: 10px; cursor: pointer; color: var(--soft); font-weight: 600; font-size: .9375rem;
  transition-property: color, background-color, box-shadow, scale; transition-duration: .15s; }
.tablist label:hover { color: var(--ink); }
.panels > .panel { display: none; }
${pickRules(appIds)}
${tabRules('os', ['windows', 'mac'])}
/* AI picker: one tile per assistant, logo over name */
.picker { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); width: 100%; max-width: 60rem; gap: 6px; padding: 6px; border-radius: 22px; }
.picker:has(> label:nth-child(7)) { grid-template-columns: repeat(5, minmax(0, 1fr)); }
.picker label { flex-direction: column; gap: 8px; min-height: 84px; padding: 10px 6px; border-radius: 16px; text-align: center; line-height: 1.25; font-size: .875rem; color: var(--ink); }
.picker label:hover { background: rgba(255,240,210,.05); }
.picker .logo-svg, .picker .logo-img { width: 26px; height: 26px; }
.os { margin: 0; justify-content: flex-start; }
.os label { padding-inline: 18px; }

/* Approval: the two real screens, in order */
.screens { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
.screen { position: relative; display: flex; flex-direction: column; align-items: center; gap: 8px; min-height: 172px; padding: 8px 8px 12px; border-radius: 16px; text-align: center; font-size: .8125rem; background: linear-gradient(180deg, var(--panel), var(--raise)); box-shadow: var(--lift); }
.screen:not(:last-child)::after { content: "→"; position: absolute; top: 50%; right: -18px; translate: 0 -50%; color: var(--gold); font-size: 1rem; }
.screen.local { box-shadow: 0 0 0 1px rgba(231,194,124,.35), 0 16px 40px -12px rgba(0,0,0,.55); }
.screen strong { padding: 2px 4px 0; font-size: .875rem; line-height: 1.35; color: var(--ink); }
.addr { align-self: stretch; padding: 4px 6px; border-radius: 8px; background: var(--well); color: var(--mute); font: .6875rem/1.4 var(--mono); overflow-wrap: anywhere; }
.char { color: var(--soft); font-size: .8125rem; }
.char b { color: var(--gold-hi); font-weight: 600; }
.fake-btn { margin-top: auto; display: inline-flex; align-items: center; justify-content: center; min-height: 32px; padding: 5px 12px; border-radius: 999px; color: #1d1408; background: linear-gradient(180deg, var(--gold-hi), var(--gold)); font-weight: 600; font-size: .75rem; line-height: 1.25; }

/* Small disclosures: fallback, Armory, trouble */
.more-line summary { display: inline-flex; align-items: center; gap: 8px; min-height: var(--hit); cursor: pointer; list-style: none; color: var(--gold); font-weight: 600; font-size: .9375rem; transition-property: color, scale; transition-duration: .15s; }
.more-line summary::-webkit-details-marker { display: none; }
.more-line summary::after { content: "+"; font-size: 1.125rem; font-weight: 400; transition: rotate .2s var(--ease); }
.more-line[open] summary::after { rotate: 45deg; }
.more-line summary:hover { color: var(--gold-hi); }
.more-line p { max-width: 36rem; margin-top: 4px; font-size: .875rem; }
.flow-foot { display: grid; justify-items: start; gap: 4px; padding-top: 8px; }
.flow-foot .note, .guide .note { margin: 0; text-align: left; }

/* Example prompts */
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.chips li { padding: 8px 14px; border-radius: 16px 16px 16px 4px; background: var(--raise); box-shadow: 0 0 0 1px var(--hair); font-size: .875rem; color: var(--ink); }

/* Self-host or local */
.host-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.host-option p { font-size: .875rem; }
.host-option .copy-value { display: grid; gap: 0; padding: 8px 8px 4px; border-radius: 12px; }
.host-option .copy-value > pre { font-size: .75rem; white-space: pre; overflow-x: auto; overflow-wrap: normal; word-break: normal; scrollbar-width: thin; scrollbar-color: var(--frame) transparent; }
.host-option .copy-button { justify-self: end; }
.host-link, .quiet-links a { display: inline-flex; justify-self: start; align-items: center; min-height: var(--hit); font-size: .875rem; font-weight: 600; }
.host-link:hover, .quiet-links a:hover { text-decoration: underline; text-underline-offset: .2em; }

/* Assistant logos */
.logo-svg, .logo-img { flex: none; width: 20px; height: 20px; }
.logo-img { border-radius: 6px; box-shadow: 0 0 0 1px rgba(255,255,255,.08); }
.btn .logo-svg, .btn .logo-img { width: 18px; height: 18px; }

/* FAQ */
.narrow { max-width: 48rem; }
.faq { box-shadow: 0 -1px 0 var(--hair); }
.faq details { box-shadow: 0 1px 0 var(--hair); }
.faq summary { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 60px; padding: 0 4px; cursor: pointer; list-style: none; font-weight: 600; font-size: 1.0625rem; color: var(--ink); }
.faq summary::-webkit-details-marker { display: none; }
.faq summary::after { content: "+"; flex: none; color: var(--gold); font-size: 1.375rem; font-weight: 400; transition: rotate .2s var(--ease); }
.faq details[open] summary::after { rotate: 45deg; }
.faq details p { padding: 0 4px 22px; max-width: 66ch; }
#faq .note { margin-top: 20px; text-align: center; margin-inline: auto; }

footer { margin-top: 96px; padding: 36px 0 48px; box-shadow: 0 -1px 0 var(--hair); font-size: .875rem; color: var(--mute); }
footer .wrap { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 24px; }
footer nav { display: flex; flex-wrap: wrap; gap: 2px; margin-left: -10px; }
footer nav a { display: inline-flex; align-items: center; min-height: var(--hit); padding: 0 10px; color: var(--soft); }
footer nav a:hover { color: var(--ink); }
footer .glama { display: inline-flex; align-items: center; min-height: var(--hit); }
footer .glama img { display: block; height: 20px; width: auto; opacity: .7; filter: saturate(.35); transition-property: opacity, filter; transition-duration: .2s; }
footer .glama:hover img { opacity: 1; filter: none; }
footer p { color: var(--mute); font-size: .8125rem; }

/* Long-form page */
.doc { max-width: 46rem; margin: 0 auto; padding: 56px 28px 0; }
.doc h1 { font-size: clamp(1.8rem, 4vw, 2.4rem); margin-bottom: 18px; }
.doc h2 { font: 600 1.125rem/1.3 var(--sans); color: var(--gold); margin: 30px 0 8px; letter-spacing: 0; }
.doc p { margin-bottom: 12px; }

/* Picture guide: the same blocks */
.guide-intro { display: grid; justify-items: start; gap: 12px; padding: clamp(40px, 6vw, 72px) 0 8px; }
.guide-intro h1 { display: block; font: 700 clamp(2rem, 4.4vw, 3rem)/1.1 var(--sans); letter-spacing: -.03em; color: #fbf6ec; }
.quiet-links { display: flex; flex-wrap: wrap; gap: 0 20px; }
.guide-step { padding-top: 32px; }
.guide-step + .guide-step { box-shadow: 0 -1px 0 var(--hair); margin-top: 24px; }
.guide-step > .os { margin-bottom: 4px; }
.guide-code, .guide-prompt { user-select: all; -webkit-user-select: all; }
.guide + footer { margin-top: 64px; }

@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } *, *::before, *::after { transition: none !important; animation: none !important; } }
@media (max-width: 900px) {
  .block { grid-template-columns: minmax(0, 1fr); gap: 20px; padding: 28px 0; }
  .voice { max-width: 30rem; padding: 0; }
  .voice video { grid-area: auto; max-width: 23rem; justify-self: center; }
  .picker { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .picker:has(> label:nth-child(7)) { grid-template-columns: repeat(5, minmax(0, 1fr)); }
}
@media (max-width: 640px), (pointer: coarse) { :root { --hit: 44px; } }
@media (max-width: 640px) {
  .wrap { padding: 0 18px; }
  .top .wrap { height: 56px; }
  .top .wrap:has(.nav-guide) { gap: 8px; }
  .top .wrap:has(.nav-guide) .brand { gap: 6px; font-size: .9375rem; }
  .top nav:has(.nav-guide) a { padding-inline: 7px; font-size: .8125rem; }
  .top nav:has(.nav-guide) .pill { margin-left: 2px; }
  .top nav a.hide { display: none; }
  .hero { padding-top: 32px; }
  .sub { margin-top: 16px; font-size: 1rem; }
  .hero-actions { margin-top: 18px; }
  .hero-actions .download-primary { width: 100%; }
  .hero .chat { margin-top: 24px; padding: 14px 14px 16px; }
  .chat .chip { font-size: .6875rem; }
  .bubble, .ans { font-size: .875rem; }
  .demos .tablist label { font-size: .75rem; }
  .download-page { padding-top: 36px; }
  .download-page .copy-value { display: grid; }
  .download-page .copy-button { justify-self: end; }
  .btn { min-height: 48px; padding: 0 18px; }
  section { padding-top: 72px; }
  .head { margin-bottom: 20px; }
  .block-line { font-size: 1rem; }
  .url { padding: 6px 4px 4px 10px; }
  .url code { font-size: clamp(.6875rem, 2.95vw, 1rem); }
  .copy-url .copy-button { min-width: 48px; }
  .card { padding: 16px; border-radius: 18px; }
  .picker, .picker:has(> label:nth-child(7)) { grid-template-columns: repeat(2, minmax(0, 1fr)); border-radius: 18px; }
  .picker label { flex-direction: row; justify-content: flex-start; min-height: 48px; padding: 0 12px; border-radius: 12px; font-size: .8125rem; text-align: left; }
  .picker .logo-svg, .picker .logo-img { width: 20px; height: 20px; }
  .screens { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .screen { display: grid; grid-template-columns: minmax(0, 1fr) auto; justify-items: start; align-items: center; gap: 2px 12px; min-height: 0; padding: 10px 12px; text-align: left; }
  .screen > * { grid-column: 1; }
  .screen .fake-btn { grid-column: 2; margin: 0; }
  .screen .addr { grid-column: 1 / -1; align-self: auto; justify-self: start; padding: 2px 6px; margin-bottom: 4px; }
  .screen .fake-btn { grid-row: 2 / span 2; }
  .screen strong { padding: 0; }
  .screen:not(:last-child)::after { content: ""; top: auto; bottom: -12px; right: auto; left: 50%; width: 2px; height: 10px; translate: -50% 0; background: var(--gold); opacity: .5; }
  .host-options { grid-template-columns: minmax(0, 1fr); }
  .faq summary { min-height: 56px; font-size: 1rem; }
  .os label { flex: 1; }
  .os { width: 100%; display: grid; grid-template-columns: 1fr 1fr; }
}
`
