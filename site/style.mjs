// The portal, quest objectives and guide share a dark leather field and brass edges.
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
@font-face { font-family: "Cinzel"; font-style: normal; font-weight: 600 700; font-display: swap; src: url("/fonts/cinzel.woff2") format("woff2"); }
:root {
  color-scheme: dark;
  --display: Georgia, "Songti SC", STSong, "Noto Serif CJK SC", "Source Han Serif SC", SimSun, serif;
  --brass: linear-gradient(115deg, #53381d, #c49750 16%, #71502c 38%, #543c23 62%, #b3894b 88%, #4a311c);
  --leather: radial-gradient(ellipse at top, #34261b, #18120f 88%);
  --paper: radial-gradient(ellipse at 47% 36%, #f1ddaf, #d8b87d 78%, #bd9259);
  --bg: #100e0c; --raise: #15120e; --panel: #1a1611; --well: #090806;
  --ink: #f5efe3; --soft: #d0c2a8; --mute: #b1a28b;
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
body { margin: 0; color: var(--ink); background:
  repeating-linear-gradient(118deg, #c4a76d04 0 1px, transparent 1px 4px),
  repeating-linear-gradient(42deg, #220e070d 0 1px, transparent 1px 3px),
  radial-gradient(ellipse 72% 65rem at 50% 34rem, #2a2017, transparent), var(--bg); }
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
/* No text-wrap: pretty here: Safari evens out every line, which leaves paragraphs well short of the edge. */
p { margin: 0; color: var(--soft); }
ol, ul { margin: 0; padding: 0; list-style: none; }
h2 { margin: 0; font: 700 clamp(1.875rem, 3.2vw, 2.75rem)/1.15 var(--display); letter-spacing: -.025em; text-wrap: balance; color: #fbf6ec; }
h3 { margin: 0; font: 600 1.0625rem/1.3 var(--sans); letter-spacing: -.01em; }
h1, h2, h3, summary { word-break: keep-all; text-wrap: balance; }
:lang(zh) :is(h2, .block-title) { letter-spacing: 0; }

/* Icon tile (README diagrams): dark-gold rim, bevel. Radii are concentric: outer = inner + padding. */
.tile { position: relative; flex: none; display: inline-block; width: 40px; height: 40px; padding: 2px; border-radius: 9px;
  background: linear-gradient(160deg, #b08c4c, var(--frame) 45%, #3b2c16); box-shadow: 0 0 0 1px rgba(0,0,0,.85), 0 3px 8px rgba(0,0,0,.45); }
.tile span { position: relative; display: block; width: 36px; height: 36px; overflow: hidden; border-radius: 7px; background: #000; }
.tile img { position: absolute; inset: -1px; width: 38px; height: 38px; }
.tile span::after { content: ""; position: absolute; inset: 0; border-radius: inherit;
  box-shadow: inset 0 0 0 1px rgba(0,0,0,.7), inset 0 1px 0 1px rgba(255,235,190,.16), inset 0 -8px 12px rgba(0,0,0,.3); }

/* Top bar */
.top { position: sticky; top: 0; z-index: 10; background: rgba(15,12,10,.94); -webkit-backdrop-filter: saturate(140%) blur(14px); backdrop-filter: saturate(140%) blur(14px); box-shadow: 0 1px #80603b, 0 3px 12px #0009; }
.top .wrap { display: flex; align-items: center; justify-content: space-between; gap: 16px; height: 60px; }
.brand { display: flex; align-items: center; min-height: var(--hit); gap: 10px; color: var(--gold); font: 700 1.0625rem/1 "Cinzel", Georgia, serif; letter-spacing: .04em; }
.brand img { width: 26px; height: 26px; }
.top nav { display: flex; align-items: center; gap: 2px; }
.top nav a { white-space: nowrap; display: inline-flex; align-items: center; min-width: var(--hit); min-height: var(--hit); justify-content: center; padding: 0 12px; border-radius: 10px; color: var(--soft); font-size: .9375rem;
  transition-property: color, background-color, scale; transition-duration: .15s; }
.top nav a:hover { color: var(--ink); background: rgba(255,240,210,.06); }
/* The link keeps the full tap height; only the painted button is shorter. */
.top nav a.pill { position: relative; isolation: isolate; margin-left: 8px; padding: 0 14px; color: #1d1408; font-weight: 600; background: none; }
.top nav a.pill::before { content: ""; position: absolute; z-index: -1; inset: calc((100% - 34px) / 2) 0; border-radius: 5px; background: linear-gradient(180deg, var(--gold-hi), var(--gold)); box-shadow: inset 0 1px 0 rgba(255,250,230,.6); }
.top nav a.pill:hover { color: #1d1408; filter: brightness(1.06); }

/* Hero and its voice clip */
.hero { position: relative; isolation: isolate; padding: 0; background: url("/hero.jpg") center 40% / cover no-repeat, #0d191d; }
.hero::before { content: ""; position: absolute; inset: 0; z-index: -1;
  background: linear-gradient(90deg, #070d12a6, transparent 70%), linear-gradient(0deg, var(--bg), transparent 45%); }
.hero .wrap { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, clamp(23rem, 31vw, 28rem)); gap: 5%; align-items: center; padding-block: 48px 88px; }
.promise { text-shadow: 0 2px 10px #000; }
h1 { margin: 0; font: 700 clamp(2rem, 4.2vw, 3.75rem)/1.08 var(--display); letter-spacing: -.035em; }
.hero h1 { font-size: clamp(1.75rem, 4.1vw, 3.75rem); color: #fff4d9; }
.hero h1 span, .hero h1 em { white-space: nowrap; }
.hero h1 em { display: block; color: #ffd77d; }
:lang(zh) h1 { letter-spacing: .02em; }
:lang(zh) .hero h1 { font-size: clamp(2rem, 5vw, 4.5rem); line-height: 1.2; }
.sub { margin-top: 18px; font-size: clamp(1.0625rem, 1.55vw, 1.3rem); line-height: 1.55; text-wrap: balance; color: #f1e6cf; }
.hero-actions { display: grid; justify-items: start; gap: 6px; margin-top: 26px; text-shadow: none; }
.hero-actions [hidden] { display: none; }
.download-note { margin-top: 6px; font-size: .8125rem; }
.download-links { display: flex; justify-content: center; gap: 0 16px; }
.download-links a, .download-retry { display: inline-flex; align-items: center; gap: 4px; min-width: var(--hit); min-height: var(--hit); padding-inline: 4px; color: var(--soft); font-size: .875rem; transition-property: color, scale; transition-duration: .15s; }
.download-links a { color: var(--ink); }
.download-links a:hover, .download-retry:hover { color: var(--gold-hi); text-decoration: underline; text-underline-offset: .2em; }
.download-links a:active, .download-retry:active { scale: .96; }
.addon-link { display: inline-flex; align-items: center; gap: 8px; min-height: var(--hit); margin-top: 4px; color: var(--gold-hi); font-weight: 600; font-size: .9375rem; text-decoration: underline; text-decoration-color: var(--edge); text-underline-offset: .24em; transition-property: color, scale; transition-duration: .15s; }
.hero-links { display: flex; flex-wrap: wrap; justify-content: center; gap: 0 24px; margin-top: 20px; }
.addon-link:hover { color: #fff4d9; text-decoration-color: currentColor; }
.addon-link:active { scale: .96; }
.addon-link svg { width: 18px; height: 18px; }

/* Data guide and release details */
.wrap.catalog { max-width: 59rem; padding-top: clamp(36px, 6vw, 80px); overflow-wrap: anywhere; }
.catalog h1 { font-size: clamp(2.05rem, 5vw, 3.6rem); }
.catalog h2 { font-size: clamp(1.65rem, 3vw, 2.25rem); }
.catalog-intro { max-width: 46rem; font-size: 1.125rem; }
.catalog nav { display: flex; flex-wrap: wrap; gap: 0 24px; margin-top: 18px; border-block: 1px solid var(--edge); }
.catalog nav a, .release-line, .download-data a { display: inline-flex; align-items: center; min-height: 44px; }
.catalog nav a { font-weight: 600; }
.catalog section { padding-top: 42px; }
.catalog p { color: var(--soft); margin-top: 14px; }
.catalog .record-groups, .catalog table, .catalog section > dl { margin-top: 22px; }
.record-groups { box-shadow: var(--lift); border: 1px solid var(--edge); border-radius: 12px; background: var(--panel); overflow: hidden; }
.record-groups details + details { border-top: 1px solid var(--edge); }
.record-groups summary { display: flex; align-items: center; justify-content: space-between; list-style: none; color: var(--gold-hi); padding: 16px 22px; background: var(--leather); font: 600 1.28rem/1.35 var(--display); }
.record-groups summary::-webkit-details-marker { display: none; }
.record-groups summary::after { content: '+'; font: 400 1.5rem/1 var(--sans); color: var(--gold); }
.record-groups details[open] summary::after { content: '−'; }
.record-groups summary:focus-visible { outline-offset: -4px; }
.catalog dl, .catalog dd { margin: 0; }
.record-groups dl { padding: 0 22px; }
.catalog .record { display: grid; grid-template-columns: 27% 1fr; gap: 18px; padding: 16px 0; }
.catalog .record + .record, .catalog tr { border-top: 1px solid var(--hair); }
.catalog dt, .catalog th { font-weight: 600; }
.catalog dt a { display: block; }
.catalog dd, .catalog td { color: var(--soft); }
.catalog dd strong { font-weight: 500; color: var(--ink); }
.catalog dd p { margin: 4px 0 0; color: var(--ok); }
.catalog table { width: 100%; border-collapse: collapse; text-align: left; }
.catalog td, .catalog th { padding: 12px 14px 12px 0; vertical-align: top; }
.catalog th:first-child { width: 33%; }
.catalog thead { color: var(--mute); }
.catalog .release-line { color: var(--gold-hi); font-weight: 600; }
.download-instructions .release-line { font-size: 1rem; }
.download-instructions .mac-app { justify-self: start; }
.download-data { margin: -10px 0; }
@media (max-width: 600px) {
  .catalog .record { grid-template-columns: minmax(0,1fr); gap: 4px; }
  .catalog nav { column-gap: 18px; }
  .catalog dt a { display: inline; margin-left: 8px; }
  .record-groups summary { padding: 14px; }
  .record-groups dl { padding: 0 14px; }
  .catalog table, .catalog tbody, .catalog tr, .catalog td, .catalog th:first-child { display: block; width: 100%; }
  .catalog thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .catalog th { padding: 12px 0 2px; }
  .catalog td { padding: 0 0 12px; }
}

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
.download-more { display: grid; gap: 12px; padding-top: 16px; border-top: 1px solid var(--hair); font-size: 1rem; color: var(--soft); }
.download-finish { display: grid; justify-items: start; gap: 12px; padding-top: 16px; border-top: 1px solid var(--hair); }

/* Buttons */
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 52px; padding: 0 26px; border-radius: 5px;
  font: 600 1rem/1 var(--sans); transition-property: scale, filter, background-color, color, box-shadow; transition-duration: .15s; transition-timing-function: var(--ease); }
.btn.gold { color: #1d1408; background: linear-gradient(180deg, var(--gold-hi), var(--gold) 55%, var(--gold-lo)); box-shadow: inset 0 1px 0 rgba(255,250,230,.6), 0 0 0 1px rgba(60,40,10,.9), 0 12px 32px -8px rgba(231,194,124,.5); }
.btn.gold:hover { color: #1d1408; filter: brightness(1.06); box-shadow: inset 0 1px 0 rgba(255,250,230,.6), 0 0 0 1px rgba(60,40,10,.9), 0 16px 40px -8px rgba(231,194,124,.65); }
.btn .arrow { display: inline-block; transition: translate .2s var(--ease); }
.btn:hover .arrow { translate: 3px 0; }
.btn.ghost { min-height: 44px; padding: 0 18px; color: var(--ink); background: rgba(255,240,210,.06); box-shadow: inset 0 0 0 1px rgba(240,220,180,.14); }
.btn.ghost:hover { color: var(--ink); background: rgba(255,240,210,.11); }
.btn:active, .top nav a:active, .tablist label:active, .more-line summary:active { scale: .96; }

/* Shared brass frame */
.journey a, .card, .shot, .picker, .screens, .addon-scene {
  border: 2px solid transparent; border-radius: 8px;
  background: var(--leather) padding-box, var(--brass) border-box;
  box-shadow: inset 0 0 0 2px #110d08, inset 0 0 0 3px #ffe2a422, 0 2px 2px #000a, 0 12px 30px -12px #000b;
}
/* Video player: a brass frame (outer 8 = inner 6 + 2 padding), the picture, one centre button,
   a thin progress bar and two corner buttons. Controls fade with opacity only. */
.player { --bar: 22px; position: relative; margin: 0; padding: 2px; aspect-ratio: 3 / 4; border-radius: 8px; background: var(--brass);
  box-shadow: 0 0 0 1px oklch(0.82 0.1 80 / .3), 0 1px 2px oklch(0 0 0 / .5), 0 12px 24px -8px oklch(0 0 0 / .6), 0 30px 60px -20px oklch(0 0 0 / .8), 0 0 80px -20px oklch(0.82 0.1 80 / .3); }
.player:focus-visible { outline: 2px solid var(--gold); outline-offset: 3px; }
.player [hidden] { display: none; }
.player-screen { position: relative; height: 100%; overflow: hidden; border-radius: 6px; background: var(--well) center / cover no-repeat; }
.player video { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: inherit; outline: 1px solid oklch(1 0 0 / .1); outline-offset: -1px; background: var(--well); cursor: pointer; transition: opacity .3s var(--ease); }
.player[data-state="ended"] video { opacity: 0; }
.player:not(.ready) :is(.player-big, .player-ui) { display: none; }
.player button { display: grid; place-items: center; padding: 0; border: 0; border-radius: 50%; cursor: pointer; -webkit-tap-highlight-color: transparent;
  transition-property: scale, opacity, background-color, color; transition-duration: .15s, .25s, .15s, .15s; transition-timing-function: var(--ease); }
.player button:active { scale: .96; }
.player button:focus-visible, .player-bar:focus-visible { outline: 2px solid var(--gold-hi); outline-offset: 2px; }
.player-big { position: absolute; left: 50%; top: 50%; translate: -50% -50%; width: clamp(56px, 22%, 76px); aspect-ratio: 1; color: #1d1408;
  background: linear-gradient(180deg, var(--gold-hi), var(--gold) 55%, var(--gold-lo));
  box-shadow: inset 0 1px 0 oklch(1 0 0 / .5), 0 0 0 1px oklch(0 0 0 / .35), 0 2px 4px oklch(0 0 0 / .3), 0 12px 32px -6px oklch(0 0 0 / .6); }
.player-big:hover { background: linear-gradient(180deg, #fff0c4, var(--gold-hi) 55%, var(--gold)); }
.player-big svg { width: 44%; height: 44%; }
.player-big .icon-a { translate: 8% 0; }
@media (max-width: 600px) { .player-big { width: 60px; } }
/* On the watch posters the centre holds the title, so the disc waits in the empty band under the caption line,
   between the coins and boots icons. Paused mid-play it returns to the centre of the frame. */
.player[data-mode="watch"]:is([data-state="poster"], [data-state="ended"]) .player-big { top: 80%; }
.addon-voice .player-big { width: 48px; }
.player[data-state="playing"] .player-big { opacity: 0; pointer-events: none; }
.swap { display: grid; place-items: center; width: 100%; height: 100%; }
.swap > svg { grid-area: 1 / 1; transition-property: opacity, scale, filter; transition-duration: .3s; transition-timing-function: cubic-bezier(.2,0,0,1); }
.swap > .icon-b, :is(.player[data-state="ended"] .player-big, .player[data-muted] .player-mute, .player[data-fullscreen] .player-full) .icon-a { opacity: 0; scale: .25; filter: blur(4px); }
:is(.player[data-state="ended"] .player-big, .player[data-muted] .player-mute, .player[data-fullscreen] .player-full) .icon-b { opacity: 1; scale: 1; filter: blur(0); }
.player-ui { transition: opacity .25s var(--ease); }
.player:is([data-state="poster"], [data-state="ended"]) .player-ui,
.player.idle:not(:focus-visible, :has(:focus-visible)) .player-ui { opacity: 0; pointer-events: none; }
.player.idle:not(:focus-visible, :has(:focus-visible)) video { cursor: none; }
/* The bar's hit area runs the full width of the bottom edge; the corner buttons sit above it. */
.player-bar { position: absolute; left: 0; right: 0; bottom: 0; height: var(--bar); cursor: pointer; touch-action: none; }
.player-bar:focus-visible { outline-offset: -2px; }
.player-track { position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: oklch(1 0 0 / .25); transform-origin: bottom; transition: scale .15s var(--ease); }
.player-bar:is(:hover, .dragging, :focus-visible) .player-track { scale: 1 1.5; }
.player-fill { position: absolute; inset: 0; background: var(--gold); transform-origin: left; transform: scaleX(var(--p, 0)); }
.player-corner { position: absolute; right: 8px; bottom: calc(var(--bar) + 4px); display: flex; gap: 8px; }
.player-corner button { width: var(--hit); height: var(--hit); color: #fff4d9; background: oklch(0.16 0.01 70 / .6); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px);
  box-shadow: 0 0 0 1px oklch(1 0 0 / .1), 0 1px 2px oklch(0 0 0 / .3), 0 4px 12px -2px oklch(0 0 0 / .45); }
.player-corner button:hover { background: oklch(0.16 0.01 70 / .85); }
.player-corner svg { width: 20px; height: 20px; }
.player:fullscreen { padding: 0; border-radius: 0; background: #000; box-shadow: none; }
.player:fullscreen .player-screen { border-radius: 0; background-color: #000; background-size: contain; }
.player:fullscreen video { object-fit: contain; outline: 0; background: #000; }
.hero-video { justify-self: end; width: 100%; aspect-ratio: 4 / 5; }

/* Quest strip */
.journey { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: clamp(16px, 2vw, 32px); position: relative; margin-top: -40px; }
.journey li { position: relative; }
.journey a { display: flex; flex-direction: column; padding: 7px; height: 100%; text-decoration: none; transition: filter .2s; }
.journey a:hover { filter: brightness(1.1); }
.scene { display: block; position: relative; overflow: hidden; border-radius: 3px; aspect-ratio: 2; background: #16120f; }
.scene img { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); height: auto; }
/* Crop the Windows illustration to the button and wordmark. */
.mac-download, .show-mac img, .guide:has(#os-mac:checked) .scene-download img { display: none; }
.show-mac .mac-download, .guide:has(#os-mac:checked) .mac-download { display: grid; height: 100%; place-content: center; justify-items: center; gap: 12px; color: #53432d; background: var(--paper); font-weight: 500; }
.scene-download:has(img[src*="/download-"]) { background: white; }
.scene-download img[src*="/download-"] { width: 179%; top: 67%; clip-path: inset(15% 0 36%); }
.scene-chatgpt img { width: 100%; }
.scene-login { display: grid; place-items: center; padding: 0 4%; background: radial-gradient(ellipse at 50% 0%, #2a2017, #0d0b09 80%); }
.game-button { justify-self: center; padding: 9px 14px; border-radius: 4px; color: #ffd76a; font: 700 .9375rem/1.25 var(--display); text-align: center; text-wrap: balance; background: linear-gradient(#8f1d12, #5a0d07); box-shadow: inset 0 0 0 1px #c98a3a, 0 2px 6px #000a; }
.scene-ask { display: grid; align-content: center; gap: 14px; padding: 0 6%; }
.scene-ask .question { justify-self: end; margin: 0; padding: 10px 15px; text-wrap: pretty; background: var(--paper); color: #2b1a0c; border-radius: 16px 16px 3px 16px; font-weight: 500; font-size: 1.125rem; line-height: 1.4; }
.linked { justify-self: start; padding: 3px 12px; border: 1px solid var(--edge); border-radius: 99px; background: var(--gold-dim); color: var(--gold-hi); font-size: .9375rem; font-weight: 600; }
.objective { display: flex; align-items: center; flex: 1; font: 700 1.08rem/1.25 var(--display); word-break: keep-all; text-wrap: balance; color: #34210d; background: var(--paper); padding: 10px 12px; gap: 10px; }
.journey li:not(:last-child)::after { content: ""; position: absolute; z-index: 1; top: 50%; left: 100%; width: clamp(16px, 2vw, 32px); height: 16px; transform: translateY(-50%); background: var(--gold); clip-path: polygon(0 42%, 64% 42%, 50% 0, 100% 50%, 50% 100%, 64% 58%, 0 58%); }

/* Sections and blocks: one idea each */
section { padding: 72px 0 0; }
.head { max-width: 44rem; margin: 0 auto 28px; text-align: center; display: flex; align-items: center; justify-content: center; gap: .25em; white-space: nowrap; }
.head::before, .head::after { content: ""; flex: 1; height: 1px; margin: 0 .45em; background: linear-gradient(90deg, transparent, var(--gold-lo)); }
.head::after { transform: scaleX(-1); }
.block { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: clamp(28px, 5vw, 64px); align-items: center; padding: 32px 0; }
.approval, .ask { border-top: 1px solid var(--edge); }
.ask { padding: 32px 0; }
.block-text { display: grid; justify-items: start; align-content: center; gap: 14px; min-width: 0; }
.block-title { margin: 0; font: 700 clamp(1.55rem, 2.45vw, 2.125rem)/1.2 var(--display); letter-spacing: -.02em; color: #fbf6ec; text-wrap: balance; }
.block-title em { white-space: nowrap; }
.block-line { font-size: 1.0625rem; line-height: 1.6; }
.block-note { font-size: .875rem; color: var(--mute); }
.block-visual { min-width: 0; }
.pictured .block-text > .card { width: 100%; }
.note { max-width: 44rem; margin: 0 auto; text-align: center; font-size: .9375rem; }
.definition { max-width: 44rem; margin-top: 56px; text-align: center; font-size: 1.0625rem; line-height: 1.6; color: var(--soft); text-wrap: pretty; }
.card { display: grid; gap: 14px; align-content: start; min-width: 0; padding: 20px; }
.shot { overflow: hidden; }
.enlarge { display: block; cursor: zoom-in; }
.enlarge:focus-visible { outline-offset: -3px; }
.shot img { display: block; width: 100%; height: auto; }
/* Keep the voice demo beside the instructions, then between the intro and steps on phones. */
.voice { max-width: 58rem; margin: auto; padding: 0; grid-template-columns: minmax(0, 1fr) 40%; row-gap: 24px; }
.voice .block-text { align-self: end; }
.voice .block-title span { white-space: nowrap; }
.voice .block-title { line-height: 1.25; }
.voice .player { grid-area: 1 / 2 / 3; width: 100%; }
.voice-steps { align-self: start; }
.plugin-film { aspect-ratio: 4 / 5; }
.chapters[hidden] { display: none; }
.chapters { align-self: start; width: 100%; max-width: 24rem; }
.chapters li + li { border-top: 1px solid var(--hair); }
.chapters button { display: flex; align-items: baseline; gap: 16px; width: 100%; min-height: var(--hit); padding: 10px 0; border: 0; background: none; color: var(--soft); font: inherit; text-align: start; cursor: pointer; transition: color .15s var(--ease); }
.chapters button:hover { color: var(--gold-hi); }
.chapters button:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
.chapters span { min-width: 2.5em; color: var(--gold); font-variant-numeric: tabular-nums; }
.guide-film { padding-top: 32px; }
.p-chatgpt .more-line { margin-top: 12px; }

/* Steps: gold diamonds, only where a short list is unavoidable */
.steps { display: grid; gap: 10px; }
.steps li { position: relative; padding-left: 22px; color: var(--soft); }
.steps li::before { content: ""; position: absolute; left: 3px; top: .6em; width: 7px; height: 7px; rotate: 45deg; background: linear-gradient(135deg, var(--gold-hi), var(--gold-lo)); }
.add-card { container-type: inline-size; grid-template-columns: minmax(0, 1fr); }
.add-card .btn { justify-self: start; }
.instructions .fallback { margin-top: 12px; }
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

/* Keep the full URL in view when the screenshot shares the row. */
@container (max-width: 28rem) {
  .url { position: relative; padding: 4px 8px 10px; }
  .url small { display: flex; align-items: center; min-height: var(--hit); }
  .copy-url .copy-button { position: absolute; top: 3px; right: 6px; }
  .copy-url code { font-size: min(4.35cqi, 1rem); }
}

/* Tabs */
.tabs { position: relative; }
.tablist.os { background: var(--raise); box-shadow: 0 0 0 1px var(--hair); }
.tablist { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin: 0 auto; padding: 6px; border-radius: 8px; width: fit-content; max-width: 100%; }
.tablist label { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-width: var(--hit); min-height: var(--hit); padding: 0 16px; border-radius: 10px; cursor: pointer; color: var(--soft); font-weight: 600; font-size: .9375rem;
  transition-property: color, background-color, box-shadow, scale; transition-duration: .15s; }
.tablist label:hover { color: var(--ink); }
.panels > .panel { display: none; }
${pickRules(appIds)}
${tabRules('os', ['windows', 'mac'])}
/* AI picker: one tile per assistant, logo over name */
.picker { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); width: 100%; max-width: 60rem; gap: 6px; padding: 6px; border-radius: 8px; }
.picker:has(> label:nth-child(7)) { grid-template-columns: repeat(5, minmax(0, 1fr)); }
.picker label { flex-direction: column; gap: 8px; min-height: 84px; padding: 10px 6px; border-radius: 5px; text-align: center; line-height: 1.25; font-size: .875rem; color: var(--ink); }
.picker label:hover { background: rgba(255,240,210,.05); }
.picker .logo-svg, .picker .logo-img { width: 26px; height: 26px; }
.os { margin: 0; justify-content: flex-start; }
.os label { padding-inline: 18px; }

/* Match the two approval actions without drawing imitations of clickable controls. */
.screens { display: grid; gap: 14px; padding: 18px 22px; }
.screen { display: grid; grid-template-columns: 1fr auto; gap: 4px 12px; align-items: center; }
.screen + .screen { border-top: 1px solid var(--edge); padding-top: 14px; }
.screen strong { grid-area: 1 / 1; font-weight: 500; }
.char { font-size: .8125rem; color: var(--mute); grid-column: 1; }
.action-name { grid-area: 1 / 2 / 3; color: var(--gold-hi); font-weight: 600; }
.approval img { display: block; width: 100%; height: auto; margin-top: 12px; }
/* Small disclosures: fallback, Armory, trouble */
.more-line summary { display: inline-flex; align-items: center; gap: 8px; min-height: var(--hit); cursor: pointer; list-style: none; color: var(--gold); font-weight: 600; font-size: .9375rem; transition-property: color, scale; transition-duration: .15s; }
.more-line summary::-webkit-details-marker { display: none; }
.more-line summary::after { content: "+"; font-size: 1.125rem; font-weight: 400; transition: rotate .2s var(--ease); }
.more-line[open] summary::after { rotate: 45deg; }
.more-line summary:hover { color: var(--gold-hi); }
.more-line p { max-width: 36rem; margin-top: 4px; font-size: .875rem; }
.flow-foot { display: grid; justify-items: start; gap: 4px; padding-top: 8px; }
.guide .note { margin: 0; text-align: left; }

/* Example prompts */
.uses { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 14px; }
.use { position: relative; grid-column: span 2; grid-template-columns: auto minmax(0, 1fr) auto; align-content: start; align-items: center; gap: 10px 12px; }
.use:nth-child(-n + 2) { grid-column: span 3; }
.use h3 { font: 700 1.25rem/1.3 var(--display); color: #fbf6ec; }
.copy-use { display: contents; }
.copy-use > p { grid-area: 2 / 1 / auto / -1; line-height: 1.6; text-wrap: balance; word-break: keep-all; overflow-wrap: anywhere; }
.copy-use .copy-button::after { content: ""; position: absolute; inset: 0; border-radius: inherit; }
.use:hover .copy-button span { background: var(--edge); }
.ask .uses { margin-top: 24px; }

/* Real answers: question bubble, then ChatGPT's own words */
.chats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.chat { grid-template-rows: auto auto 1fr auto; font-size: .9375rem; line-height: 1.55; }
.chat .question { justify-self: end; max-width: 92%; margin: 0 0 4px; padding: 10px 15px; background: var(--paper); color: #2b1a0c; border-radius: 16px 16px 3px 16px; font: 500 1rem/1.4 var(--sans); }
.chat strong { color: #fbf6ec; }
.chat table { width: 100%; align-self: start; border-collapse: collapse; }
.chat th { font-weight: 600; color: var(--mute); }
.chat :is(th, td) { padding: 8px 0; text-align: left; border-bottom: 1px solid var(--hair); }
.chat :is(th, td):last-child { padding-left: 12px; text-align: right; font-variant-numeric: tabular-nums; }
.chats-more { margin-top: 12px; text-align: center; }

/* What it reads, how fast, and which addon it needs */
.data-line { margin: -12px auto 28px; text-align: center; font-size: 1.0625rem; }
.data-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.data-card:last-child { grid-template-rows: auto auto 1fr; }
.data-card h3 { display: flex; align-items: center; gap: 10px; min-height: 32px; font: 700 1.35rem/1.3 var(--display); color: #fbf6ec; }
.data-card h4 { justify-self: start; margin: 4px 0 -4px; padding: 4px 12px; border-radius: 6px; font: 600 .875rem/1.4 var(--sans); color: var(--gold-hi); background: rgba(231,194,124,.12); }
.data-kinds { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; }
.data-kinds li { display: flex; align-items: center; gap: 12px; line-height: 1.35; }
.data-kinds li:only-child { grid-column: 1 / -1; }
.data-addons { display: grid; align-content: space-between; }
.data-addons li { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 12px; align-items: center; padding: 9px 0; line-height: 1.35; }
.data-addons li + li { border-top: 1px solid var(--hair); }
.data-addons .tile { grid-row: 1 / 3; }
.data-addons a { align-self: end; justify-self: start; font-weight: 600; }
.data-addons li > span { align-self: start; color: var(--soft); font-size: .9375rem; }
.data-card li > span { text-wrap: balance; word-break: keep-all; overflow-wrap: anywhere; }

/* Self-host or local */
.advanced { padding: 0 20px; border-block: 1px solid var(--edge); }
.advanced summary { cursor: pointer; padding: 16px 0; font: 700 1.35rem/1.35 var(--display); }
.host-options { margin: 18px 0 24px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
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
.faq summary { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 60px; padding: 12px 4px; cursor: pointer; list-style: none; font-weight: 600; font-size: 1.0625rem; color: var(--ink); }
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

/* One question, answered */
.answer { max-width: 46rem; margin: 0 auto; padding: clamp(40px, 6vw, 72px) 28px 0; }
.answer h1 { display: block; font: 700 clamp(1.75rem, 4.4vw, 2.75rem)/1.2 var(--display); letter-spacing: -.02em; color: #fbf6ec; text-wrap: balance; text-spacing-trim: trim-start; }
.answer strong { white-space: nowrap; }
.answer code { white-space: nowrap; }
.answer-lead { margin: 20px 0 24px; font-size: 1.125rem; line-height: 1.7; color: var(--ink); text-wrap: pretty; }
.answer section { padding: 0; margin-top: 40px; }
.donate { padding-bottom: 72px; }
.donate > p:not(.answer-lead) { margin-top: 20px; line-height: 1.7; }
.answer h2 { margin-bottom: 12px; font: 700 1.375rem/1.3 var(--display); color: #fbf6ec; }
.answer section > p, .answer li { line-height: 1.7; }
.answer ol { display: grid; gap: 10px; padding-left: 1.4em; color: var(--soft); list-style: decimal; }
.answer ol li::marker { color: var(--gold); font-weight: 600; }
.answer .use { grid-column: 1 / -1; }
.answer-links { display: flex; flex-wrap: wrap; justify-content: center; gap: 0 24px; margin-top: 24px; }
.answer .answer-links { justify-content: start; margin-block: 40px 56px; padding-top: 16px; box-shadow: 0 -1px 0 var(--edge); }
.answer-links a { display: inline-flex; align-items: center; min-height: var(--hit); }

/* Picture guide: the same blocks */
.guide-map { display: flex; align-items: center; flex-wrap: wrap; justify-content: center; gap: 0 14px; font: 600 1.125rem/1.3 var(--display); }
.guide-map a { display: inline-flex; align-items: center; min-height: var(--hit); }
.guide-map a + a::before { content: "→"; margin-right: 14px; color: var(--gold-lo); }
.guide-intro { display: grid; justify-items: center; gap: 12px; padding: clamp(40px, 6vw, 72px) 0 8px; }
.guide-intro h1 { display: block; font: 700 clamp(2rem, 4.4vw, 3rem)/1.1 var(--display); letter-spacing: -.03em; color: #fbf6ec; }
.quiet-links a { color: var(--soft); }
.quiet-links { display: flex; flex-wrap: wrap; gap: 0 20px; }
.guide-why { max-width: 42rem; font-size: 1.125rem; line-height: 1.6; text-wrap: pretty; color: #f1e6cf; }
.guide-intro .guide-why { text-align: center; }
.download-page .guide-why { margin-top: 14px; }
.phone-note { display: none; margin-top: 12px; padding: 12px 16px; border-radius: 8px; text-align: center; color: var(--ink); background: var(--gold-dim); box-shadow: inset 0 0 0 1px var(--edge); }
@media (hover: none) and (pointer: coarse) { .phone-note { display: block; } }
.step-done::before { content: "✓ "; color: var(--gold-hi); font-weight: 700; }
#guide-others { display: grid; gap: 8px; }
#guide-others .quiet-links { justify-content: start; }
.guide-step { padding-top: 32px; }
.guide-step + .guide-step { box-shadow: 0 -1px 0 var(--edge); margin-top: 24px; }
.guide-step .ask { border-top: 0; padding-top: 0; }
.copy-shortcuts { margin-top: 10px; padding-block: 10px; }
.guide-step > .os { margin-bottom: 4px; }
.guide-code, .guide-prompt { user-select: all; -webkit-user-select: all; }
.guide + footer { margin-top: 64px; }

/* Addon flow: one block per step, order alone shows the sequence */
.addon-head { display: grid; justify-items: center; gap: 8px; padding-bottom: 8px; text-align: center; }
.addon-head h2 { font-size: clamp(1.75rem, 3.4vw, 2.5rem); }
.addon-flow .block + .block { border-top: 1px solid var(--hair); }
.addon-get { display: flex; flex-wrap: wrap; gap: 10px; }
.addon-get .btn { min-height: 48px; padding: 0 20px; }
.addon-card p { color: var(--ink); }
.addon-sites { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.addon-sites a { text-decoration: none; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; min-height: 92px; padding: 12px 6px; border-radius: 6px; color: var(--ink); font-weight: 600; font-size: .9375rem; text-align: center; background: rgba(255,240,210,.05); box-shadow: inset 0 0 0 1px rgba(240,220,180,.14); transition-property: background-color, color, scale; transition-duration: .15s; }
.addon-sites a:hover { color: var(--gold-hi); background: rgba(255,240,210,.1); }
.addon-sites a:active { scale: .96; }
.addon-sites img { width: 36px; height: 36px; border-radius: 6px; }
.addon-sites span { white-space: nowrap; }
.addon-flow .host-link { gap: 6px; }
.addon-sites i { font-style: normal; color: var(--mute); font-weight: 400; }
.addon-card .more-line p { max-width: none; }
.addon-card code { font-size: .8125rem; }
.addon-art { display: grid; gap: 12px; justify-items: center; padding: 28px 20px; border-radius: 8px; background: radial-gradient(ellipse at 50% 0%, #2a2017, #0d0b09 80%); box-shadow: inset 0 0 0 1px var(--hair); }
.addon-window { display: grid; gap: 8px; width: min(100%, 22rem); padding: 14px 16px 16px; border: 2px solid transparent; border-radius: 6px; background: linear-gradient(#17120d, #100c09) padding-box, var(--brass) border-box; box-shadow: 0 12px 30px -12px #000; }
.addon-window strong { justify-self: center; padding-bottom: 4px; color: var(--gold); font: 700 1rem/1.2 var(--display); }
.addon-row { display: flex; align-items: center; gap: 10px; min-height: 34px; padding: 0 10px; border-radius: 4px; color: var(--ink); font-weight: 600; background: rgba(255,240,210,.04); }
.addon-row.on { background: var(--gold-dim); box-shadow: inset 0 0 0 1px var(--edge); }
.addon-row i { flex: none; display: grid; place-items: center; width: 18px; height: 18px; border-radius: 3px; background: var(--well); box-shadow: inset 0 0 0 1px rgba(240,220,180,.3); }
.addon-row.on i::after { content: ""; width: 9px; height: 5px; margin-top: -3px; border: solid var(--gold-hi); border-width: 0 0 2.5px 2.5px; rotate: -45deg; }
.addon-row b { height: 8px; width: 62%; border-radius: 4px; background: rgba(240,220,180,.14); }
.addon-row b.short { width: 44%; }
.addon-chat { width: min(100%, 22rem); padding: 8px 12px; border-radius: 4px; font: 600 .9375rem/1.4 var(--mono); color: #fff; background: rgba(0,0,0,.55); box-shadow: inset 0 0 0 1px rgba(240,220,180,.18); }
.addon-chat::before { content: "> "; color: var(--gold); }
.addon-scene { display: block; width: min(100%, 30rem); margin-inline: auto; padding: 7px; }
.addon-voice { width: min(100%, 15rem); margin-inline: auto; }

@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } *, *::before, *::after { transition: none !important; animation: none !important; } }
/* Four steps across leave each scene about 240 px wide. */
@media (min-width: 1080px) {
  .journey .save-window { gap: 4px; padding: 6px 10px 10px; }
  .journey .game-button { padding: 7px 10px; font-size: .875rem; }
  .scene-ask { gap: 8px; }
  .scene-ask .question { padding: 7px 12px; font-size: 1rem; line-height: 1.3; }
}
/* Give each screenshot at least a full phone column before switching to four across. */
@media (max-width: 1079px) {
  .journey { max-width: 46rem; grid-template-columns: minmax(0, 1fr); gap: 18px; }
  .journey li:not(:last-child)::after { width: 16px; left: 50%; top: 100%; transform: translate(-50%, 1px) rotate(90deg); }
}
@media (min-width: 641px) and (max-width: 1079px) {
  .journey a { flex-direction: row; }
  .scene { width: 52%; }
}
@media (max-width: 900px) {
  .hero .wrap { grid-template-columns: minmax(0, 1fr) 42%; }
  .block { grid-template-columns: minmax(0, 1fr); gap: 20px; padding: 28px 0; }
  .voice { max-width: 30rem; padding: 0; }
  .uses { max-width: 34rem; margin-inline: auto; }
  .use, .use:nth-child(-n + 2) { grid-column: 1 / -1; }
  .chats { max-width: 34rem; margin-inline: auto; grid-template-columns: minmax(0, 1fr); }
  .data-cards { max-width: 34rem; margin-inline: auto; grid-template-columns: minmax(0, 1fr); }
  .voice .player { grid-area: auto; max-width: 23rem; justify-self: center; }
  .picker { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .picker:has(> label:nth-child(7)) { grid-template-columns: repeat(5, minmax(0, 1fr)); }
}
@media (max-width: 640px), (pointer: coarse) { :root { --hit: 44px; } }
@media (max-width: 640px) {
  .wrap { padding: 0 18px; }
  .answer { padding-inline: 18px; }
  .top .wrap { height: 56px; }
  .top .wrap:has(.nav-guide) { gap: 8px; }
  .top .wrap:has(.nav-guide) .brand { gap: 6px; font-size: .9375rem; }
  .top nav a { padding-inline: 8px; }
  .top nav:has(.nav-guide) a { padding-inline: 7px; font-size: .8125rem; }
  .top nav:has(.nav-guide) .pill { margin-left: 2px; }
  .top nav a.hide { display: none; }
  .hero { background-position: 81% top; }
  .hero::before { background: linear-gradient(180deg, #06151cd6, #0b171a7d 37%, #0002 62%, var(--bg)); }
  .hero .wrap { grid-template-columns: minmax(0, 1fr); gap: 40px; padding-block: 40px 28px; text-align: center; }
  .hero h1, :lang(zh) .hero h1 { font-size: clamp(1.65rem, 9vw, 3.1rem); }
  .sub { margin-top: 12px; font-size: 1rem; }
  .hero-actions { margin-top: 18px; justify-items: center; }
  .hero-actions .download-primary { width: 100%; }
  .hero-video { justify-self: center; max-width: 26rem; }
  .journey { margin-top: 0; max-width: 26rem; }
  .objective { justify-content: center; }
  .guide-map { font-size: 1rem; gap: 8px; }
  .guide-map a + a::before { margin-right: 8px; }
  .quiet-links { justify-content: center; column-gap: 12px; }
  .quiet-links a { font-size: .8125rem; }
  .guide-intro h1 { text-align: center; font-size: clamp(1.45rem, 6.9vw, 2rem); }
  .download-page { padding-top: 36px; }
  .download-page .copy-value, .copy-shortcuts { display: grid; }
  .download-page .copy-button, .copy-shortcuts .copy-button { justify-self: end; }
  .btn { min-height: 48px; padding: 0 18px; }
  section { padding-top: 72px; }
  .head { margin-bottom: 20px; }
  .block-title { font-size: clamp(1.15rem, 5.7vw, 1.55rem); }
  .block-line { font-size: 1rem; }
  .definition { margin-top: 44px; font-size: 1rem; }
  .card { padding: 16px; }
  .picker, .picker:has(> label:nth-child(7)) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .picker label { flex-direction: row; justify-content: flex-start; min-height: 48px; padding: 0 12px; border-radius: 12px; font-size: .8125rem; text-align: left; }
  .picker .logo-svg, .picker .logo-img { width: 20px; height: 20px; }
  .screen { grid-template-columns: 1fr; }
  .action-name { grid-area: auto; }
  .host-options { grid-template-columns: minmax(0, 1fr); }
  .faq summary { min-height: 56px; font-size: 1rem; }
  .os label { flex: 1; }
  .os { width: 100%; display: grid; grid-template-columns: 1fr 1fr; }
  .addon-get { display: grid; width: 100%; }
  .addon-sites a { min-height: 84px; padding-inline: 4px; font-size: .8125rem; }
  .addon-sites i { display: none; }
}
@media (max-width: 359px) {
  #data .head { font-size: 1.7rem; }
  .data-kinds { grid-template-columns: minmax(0, 1fr); }
  .top .brand img { display: none; }
  .top .wrap { gap: 4px; }
  .top nav a.pill { margin-left: 2px; padding-inline: 10px; }
  .addon-sites { grid-template-columns: minmax(0, 1fr); }
  .addon-sites a { flex-direction: row; justify-content: flex-start; gap: 12px; min-height: 52px; padding: 8px 12px; }
}
`
