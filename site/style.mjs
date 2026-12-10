// Look for wowforeverlink.com: warm near-black, one gold, modern sans headings, Cinzel only for the wordmark,
// game icons in gold-rimmed tiles (as in the README diagrams), layered shadows instead of borders.
// No scripts: tabs are radio inputs. Cinzel is self-hosted (OFL, site/assets/Cinzel-OFL.txt).
export const appIds = ['chatgpt', 'claude', 'workbuddy', 'doubao', 'qwen', 'kimi']
const tabRules = appIds.map(id => `
#app-${id}:checked ~ .tablist label[for="app-${id}"] { color: #1d1408; background: linear-gradient(180deg, var(--gold-hi), var(--gold)); box-shadow: inset 0 1px 0 rgba(255,250,230,.6), 0 4px 14px rgba(0,0,0,.35); }
#app-${id}:focus-visible ~ .tablist label[for="app-${id}"] { outline: 2px solid var(--gold); outline-offset: 2px; }
#app-${id}:checked ~ .panels .p-${id} { display: grid; }`).join('')

export const css = `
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
  --ease: cubic-bezier(.2,0,0,1);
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

/* Hero */
.hero { position: relative; isolation: isolate; overflow: hidden; padding: 72px 0 88px; background: url("/hero.jpg") 78% 30% / cover no-repeat, #0d1517; }
.hero::before { content: ""; position: absolute; inset: 0; z-index: -1;
  background: linear-gradient(90deg, rgba(12,10,8,.97) 0%, rgba(12,10,8,.86) 38%, rgba(12,10,8,.35) 70%, rgba(12,10,8,.2) 100%),
    linear-gradient(180deg, transparent 60%, var(--bg) 100%); }
.hero .wrap { display: grid; grid-template-columns: 1.05fr .95fr; gap: 56px; align-items: center; }
h1 { margin: 0; font: 650 clamp(2.4rem, 5vw, 3.9rem)/1.04 var(--sans); letter-spacing: -.035em; text-wrap: balance; }
h1 em { font-style: normal; background: linear-gradient(180deg, var(--gold-hi), var(--gold) 60%, var(--gold-lo)); -webkit-background-clip: text; background-clip: text; color: transparent; }
:lang(zh) h1 { letter-spacing: -.01em; line-height: 1.15; }
.sub { margin: 20px 0 0; max-width: 30rem; font-size: 1.125rem; color: var(--soft); }
.cta { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 32px; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 48px; padding: 0 22px; border-radius: 14px;
  font: 600 1rem/1 var(--sans); transition-property: scale, filter, background-color, color; transition-duration: .15s; transition-timing-function: var(--ease); }
.btn.gold { color: #1d1408; background: linear-gradient(180deg, var(--gold-hi), var(--gold) 55%, var(--gold-lo)); box-shadow: inset 0 1px 0 rgba(255,250,230,.6), 0 0 0 1px rgba(60,40,10,.9), 0 10px 28px -8px rgba(231,194,124,.45); }
.btn.gold:hover { color: #1d1408; filter: brightness(1.06); }
.btn.ghost { color: var(--ink); background: rgba(255,240,210,.06); box-shadow: inset 0 0 0 1px var(--hair); }
.btn.ghost:hover { color: var(--ink); background: rgba(255,240,210,.1); }
.btn:active { scale: .96; }

/* Chat preview */
.chat { padding: 18px; border-radius: 24px; background: rgba(18,15,11,.78); -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px);
  box-shadow: 0 0 0 1px rgba(240,220,180,.12), inset 0 1px 0 rgba(255,240,210,.06), 0 30px 80px -20px rgba(0,0,0,.8); }
.ask { margin-left: auto; width: fit-content; max-width: 85%; padding: 10px 16px; border-radius: 18px 18px 6px 18px; background: #2c261d; color: var(--ink); font-size: .9375rem; }
.reply { margin-top: 14px; padding: 16px; border-radius: 16px; background: var(--well); box-shadow: 0 0 0 1px var(--hair); }
.who { display: flex; align-items: center; gap: 10px; padding-bottom: 12px; margin-bottom: 4px; box-shadow: 0 1px 0 var(--hair); font-size: .875rem; color: var(--soft); }
.who b { color: var(--ink); font-weight: 600; }
.live { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; font-size: .75rem; color: var(--ok); }
.live::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; box-shadow: 0 0 0 3px rgba(159,211,154,.18); }
.row { display: flex; align-items: center; gap: 12px; padding: 9px 0; font-size: .9375rem; }
.row + .row { box-shadow: 0 -1px 0 var(--hair); }
.row span { flex: 1; color: var(--ink); }
.row small { font-size: .875rem; color: var(--ok); white-space: nowrap; }
.row small.fix { color: var(--warn); }

/* Works with */
.with { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px 10px; padding: 28px 0 8px; }
.with a { display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; border-radius: 999px; color: var(--soft); font-size: .9375rem; background: var(--raise); box-shadow: 0 0 0 1px var(--hair);
  transition-property: color, background-color; transition-duration: .15s; }
.with a:hover { color: var(--ink); background: var(--panel); }

/* Sections */
section { padding: 88px 0 0; }
.head { max-width: 40rem; margin-bottom: 36px; }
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
.url { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 14px 14px 14px 20px; border-radius: 16px; background: var(--well); box-shadow: 0 0 0 1px var(--hair); margin-bottom: 16px; }
.url small { color: var(--mute); font-size: .8125rem; }
.url code { background: none; box-shadow: none; padding: 0; font-size: 1.0625rem; color: var(--gold-hi); user-select: all; -webkit-user-select: all; }
.tabs { position: relative; }
.tablist { display: flex; flex-wrap: wrap; gap: 6px; padding: 6px; border-radius: 16px; background: var(--raise); box-shadow: 0 0 0 1px var(--hair); width: fit-content; max-width: 100%; }
.tablist label { display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; border-radius: 11px; cursor: pointer; color: var(--soft); font-weight: 600; font-size: .9375rem;
  transition-property: color, background-color; transition-duration: .15s; }
.tablist label:hover { color: var(--ink); }
.panels { margin-top: 14px; }
.panel { display: none; grid-template-columns: 1fr auto; gap: 20px 32px; align-items: start; padding: 28px; border-radius: 20px; background: linear-gradient(180deg, var(--panel), var(--raise)); box-shadow: var(--lift); }
.panel aside { display: grid; gap: 12px; align-content: start; }
.status { grid-column: 1 / -1; display: flex; gap: 10px; padding: 12px 14px; border-radius: 14px; background: var(--gold-dim); box-shadow: inset 0 0 0 1px rgba(231,194,124,.22); font-size: .875rem; color: var(--soft); }
.status::before { content: ""; flex: none; width: 8px; height: 8px; margin-top: .45em; border-radius: 50%; background: var(--gold); box-shadow: 0 0 0 4px rgba(231,194,124,.18); }
.status b { color: var(--gold-hi); font-weight: 600; }
${tabRules}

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

@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } *, *::before { transition: none !important; } }
@media (max-width: 960px) {
  .hero { padding: 48px 0 64px; background-position: 70% 0; }
  .hero::before { background: linear-gradient(180deg, rgba(12,10,8,.55) 0%, rgba(12,10,8,.88) 45%, var(--bg) 100%); }
  .hero .wrap { grid-template-columns: 1fr; gap: 40px; }
  .answers { grid-template-columns: repeat(2, 1fr); }
  .two, .three { grid-template-columns: 1fr; }
  .addons { grid-template-columns: repeat(2, 1fr); }
  .panel { grid-template-columns: 1fr; gap: 20px; }
  .featured { grid-template-columns: auto 1fr; }
  .featured .links { grid-column: 1 / -1; }
}
@media (max-width: 560px) {
  .wrap { padding: 0 18px; }
  .top nav a.hide { display: none; }
  section { padding-top: 64px; }
  .card, .panel { padding: 20px; }
  .answers .card { padding: 16px; }
  .tablist { width: 100%; }
  .addons { grid-template-columns: 1fr; }
  .tablist label { flex: 1 0 auto; justify-content: center; padding: 0 12px; }
  .url code { font-size: .9375rem; }
}
`
