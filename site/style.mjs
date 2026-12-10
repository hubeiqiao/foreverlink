// Look for wowforeverlink.com, matching the README diagrams (tools/readme-art/wow.css): warm near-black,
// one restrained gold, Cinzel display type, game icons in gold-rimmed tiles, layered shadows over borders.
// Inline <style> under a CSP that allows no scripts. Cinzel is self-hosted (OFL, site/assets/Cinzel-OFL.txt).
export const css = `
@font-face { font-family: "Cinzel"; font-style: normal; font-weight: 600 700; font-display: swap; src: url("/fonts/cinzel.woff2") format("woff2"); }
:root {
  color-scheme: dark;
  --bg: #100e0b; --panel: #1b1813; --panel-lo: #15120e; --well: #0b0907;
  --ink: #f3ecdf; --soft: #b5aa96; --mute: #8a7f6c;
  --gold: #e7c27c; --gold-hi: #f6dc9c; --gold-lo: #b88a3e; --frame: #7d6236;
  --gold-dim: rgba(231,194,124,.12); --edge: rgba(231,194,124,.45); --hair: rgba(232,204,150,.10);
  --lift: 0 0 0 1px var(--hair), inset 0 1px 0 rgba(255,240,210,.05), 0 2px 4px rgba(0,0,0,.30), 0 12px 32px rgba(0,0,0,.35);
  --display: "Cinzel", "Trajan Pro", Georgia, serif;
  --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  font: 1rem/1.6 var(--sans);
  -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; font-synthesis: none;
  -webkit-text-size-adjust: 100%; text-size-adjust: 100%;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } * { transition: none !important; } }
body { margin: 0; color: var(--ink); background: var(--bg); }
a { color: var(--gold); text-decoration-color: var(--edge); text-underline-offset: .2em; text-decoration-thickness: 1px; }
a:hover { color: var(--gold-hi); text-decoration-color: currentColor; }
:focus-visible { outline: 2px solid var(--gold); outline-offset: 3px; border-radius: 4px; }
::selection { background: rgba(231,194,124,.32); color: #fff8ea; }
strong { color: var(--ink); font-weight: 600; }
code {
  font: .875em/1.4 var(--mono); color: var(--ink); background: var(--well);
  padding: .12em .4em; border-radius: 6px; box-shadow: 0 0 0 1px var(--hair); overflow-wrap: anywhere;
  -webkit-box-decoration-break: clone; box-decoration-break: clone;
}
pre {
  margin: 10px 0 0; padding: 12px 14px; background: var(--well); border-radius: 10px; box-shadow: 0 0 0 1px var(--hair);
  white-space: pre-wrap; word-break: break-word; font: .8125rem/1.55 var(--mono); color: var(--ink);
  user-select: all; -webkit-user-select: all;
}
.wrap { width: 100%; max-width: 68rem; margin: 0 auto; padding: 0 24px; }
.display { font-family: var(--display); font-weight: 700; letter-spacing: .02em; }

/* Icon tile, as in the README diagrams: dark-gold rim, bevel, icon at native size. Radii are concentric (10 = 7 + 3). */
.tile {
  position: relative; flex: none; display: inline-block; width: 46px; height: 46px; padding: 3px; border-radius: 10px;
  background: linear-gradient(160deg, #b08c4c, var(--frame) 45%, #3b2c16);
  box-shadow: 0 0 0 1px rgba(0,0,0,.85), 0 3px 8px rgba(0,0,0,.5);
}
.tile span { position: relative; display: block; width: 40px; height: 40px; overflow: hidden; border-radius: 7px; background: #000; }
.tile img { position: absolute; left: -1.5px; top: -1.5px; width: 43px; height: 43px; }
.tile span::after {
  content: ""; position: absolute; inset: 0; border-radius: inherit;
  box-shadow: inset 0 0 0 1px rgba(0,0,0,.7), inset 0 1px 0 1px rgba(255,235,190,.18), inset 0 -8px 12px rgba(0,0,0,.35);
}
.tile.lg { width: 62px; height: 62px; border-radius: 12px; }
.tile.lg span { width: 56px; height: 56px; border-radius: 9px; }
.tile.lg img { left: -2px; top: -2px; width: 60px; height: 60px; }

/* Header over the hero */
.top { position: absolute; inset: 0 0 auto; z-index: 2; }
.top .wrap { display: flex; align-items: center; justify-content: space-between; gap: 16px; height: 72px; }
.brand { display: flex; align-items: center; gap: 10px; color: var(--gold); text-decoration: none; font: 700 1.125rem/1 var(--display); letter-spacing: .04em; }
.brand img { width: 30px; height: 30px; }
.top nav { display: flex; align-items: center; gap: 4px; }
.top nav a {
  display: inline-flex; align-items: center; min-height: 40px; padding: 0 12px; border-radius: 999px;
  color: var(--soft); text-decoration: none; font-size: .9375rem; transition-property: color, background-color; transition-duration: .15s;
}
.top nav a:hover { color: var(--ink); background: rgba(255,240,210,.06); }

/* Hero: the ForeverLink banner illustration, faded into the page on the left and bottom. */
.hero {
  position: relative; min-height: min(92vh, 720px); display: flex; align-items: center; isolation: isolate;
  background: url("/hero.jpg") 70% 30% / cover no-repeat, #0d1517;
}
.hero::before {
  content: ""; position: absolute; inset: 0; z-index: -1;
  background:
    linear-gradient(90deg, rgba(16,14,11,.96) 0%, rgba(16,14,11,.82) 32%, rgba(16,14,11,.15) 62%, transparent 80%),
    linear-gradient(180deg, rgba(16,14,11,.55) 0%, transparent 22%, transparent 70%, var(--bg) 100%);
}
.hero .wrap { padding-top: 72px; padding-bottom: 48px; }
.mark { display: flex; align-items: center; gap: 16px; margin-bottom: 22px; }
.mark img { width: 64px; height: 64px; filter: drop-shadow(0 4px 12px rgba(0,0,0,.6)); }
.mark span {
  font: 700 clamp(2.4rem, 6vw, 4rem)/1 var(--display); letter-spacing: .03em;
  background: linear-gradient(180deg, #fbe7b4, var(--gold) 55%, var(--gold-lo)); -webkit-background-clip: text; background-clip: text; color: transparent;
  filter: drop-shadow(0 2px 10px rgba(0,0,0,.6));
}
h1 { margin: 0; max-width: 26rem; font: 500 clamp(1.2rem, 2.4vw, 1.5rem)/1.45 var(--sans); color: var(--ink); text-wrap: balance; text-shadow: 0 1px 12px rgba(0,0,0,.7); }
.cta { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 30px; }
.btn {
  display: inline-flex; align-items: center; justify-content: center; min-height: 46px; padding: 0 22px; border-radius: 12px;
  font: 600 .9375rem/1 var(--sans); text-decoration: none; transition-property: scale, filter, background-color; transition-duration: .15s;
}
.btn.gold { color: #1d1408; background: linear-gradient(180deg, var(--gold-hi), var(--gold) 50%, var(--gold-lo)); box-shadow: inset 0 1px 0 rgba(255,250,230,.6), 0 0 0 1px rgba(60,40,10,.9), 0 8px 22px rgba(0,0,0,.45); }
.btn.ghost { color: var(--ink); background: rgba(16,14,11,.55); box-shadow: inset 0 0 0 1px var(--edge); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); }
.btn:hover { filter: brightness(1.07); color: #1d1408; }
.btn.ghost:hover { color: var(--ink); background: rgba(16,14,11,.75); }
.btn:active { scale: .96; }

/* Sections */
section { padding: 56px 0; }
h2 { margin: 0 0 24px; font: 700 clamp(1.4rem, 3vw, 1.75rem)/1.2 var(--display); letter-spacing: .03em; color: var(--ink); }
:lang(zh) h2 { font-family: var(--sans); letter-spacing: .06em; }
h3 { margin: 0; font: 600 1.0625rem/1.3 var(--sans); color: var(--ink); }
p { margin: 0; color: var(--soft); text-wrap: pretty; }
.card { padding: 22px; border-radius: 18px; background: linear-gradient(180deg, var(--panel), var(--panel-lo)); box-shadow: var(--lift); }
.card > .head { display: flex; align-items: center; gap: 14px; margin-bottom: 14px; }
.grid { display: grid; gap: 16px; }

.answers { grid-template-columns: repeat(8, 1fr); gap: 12px; }
@media (max-width: 1000px) { .answers { grid-template-columns: repeat(4, 1fr); } }
.answers div { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 18px 6px 16px; text-align: center; border-radius: 16px; background: var(--panel-lo); box-shadow: 0 0 0 1px var(--hair); }
.answers span { font-size: .9375rem; color: var(--ink); line-height: 1.35; }

.two { grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr)); }
.three { grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); }
ol { margin: 0; padding: 0; list-style: none; }
ol li { position: relative; padding-left: 22px; margin-top: 10px; color: var(--soft); }
ol li:first-child { margin-top: 0; }
ol li::before {
  content: ""; position: absolute; left: 3px; top: .58em; width: 7px; height: 7px; rotate: 45deg;
  background: linear-gradient(135deg, var(--gold-hi), var(--gold-lo));
}
.note { margin-top: 16px; padding: 14px 18px; border-radius: 14px; background: var(--gold-dim); box-shadow: inset 0 0 0 1px rgba(231,194,124,.22); color: var(--soft); }

/* Server URL */
.url { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
.url code { font-size: 1rem; padding: .5em .8em; border-radius: 10px; color: var(--gold-hi); user-select: all; -webkit-user-select: all; }

/* Assistant accordion */
.apps { display: grid; gap: 10px; }
details { border-radius: 16px; background: linear-gradient(180deg, var(--panel), var(--panel-lo)); box-shadow: var(--lift); }
summary {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 56px; padding: 0 20px;
  cursor: pointer; list-style: none; font-weight: 600; font-size: 1.0625rem; color: var(--ink); border-radius: 16px;
}
summary::-webkit-details-marker { display: none; }
summary::after {
  content: ""; flex: none; width: 8px; height: 8px; margin-right: 4px; border: solid var(--gold); border-width: 0 2px 2px 0;
  rotate: 45deg; translate: 0 -2px; transition-property: rotate, translate; transition-duration: .2s; transition-timing-function: cubic-bezier(.2,0,0,1);
}
details[open] summary::after { rotate: 225deg; translate: 0 2px; }
summary:hover { background: rgba(255,240,210,.03); }
details > ol { padding: 4px 20px 20px; }

.cmds { display: grid; grid-template-columns: auto 1fr; gap: 10px 16px; align-items: baseline; margin-top: 4px; }
.more { margin-top: 18px; }

footer { padding: 40px 0 48px; margin-top: 24px; box-shadow: 0 -1px 0 var(--hair); text-align: center; font-size: .875rem; color: var(--mute); }
footer nav { display: flex; justify-content: center; flex-wrap: wrap; gap: 4px 6px; margin-bottom: 12px; }
footer nav a { display: inline-flex; align-items: center; min-height: 40px; padding: 0 10px; color: var(--soft); text-decoration: none; }
footer nav a:hover { color: var(--ink); }
footer p { color: var(--mute); }

/* Long-form page */
.doc { max-width: 46rem; margin: 0 auto; padding: 104px 24px 24px; }
.doc h1 { max-width: none; font: 700 clamp(1.6rem, 4vw, 2.1rem)/1.2 var(--display); text-shadow: none; margin-bottom: 16px; }
.doc h2 { font: 600 1.125rem/1.3 var(--sans); color: var(--gold); margin: 28px 0 8px; letter-spacing: 0; }
.doc p { margin-bottom: 12px; }

@media (max-width: 640px) {
  .wrap { padding: 0 18px; }
  .top nav a.hide { display: none; }
  .hero { min-height: 0; align-items: flex-end; background-position: 72% 0; background-size: auto 380px; background-color: var(--bg); padding-top: 250px; }
  .hero::before { background: linear-gradient(180deg, rgba(16,14,11,.5) 0%, transparent 18%, rgba(16,14,11,.2) 40%, var(--bg) 62%); }
  .hero .wrap { padding-top: 0; padding-bottom: 24px; }
  .mark img { width: 48px; height: 48px; }
  section { padding: 40px 0; }
  .answers { grid-template-columns: repeat(2, 1fr); }
  .card { padding: 18px; }
  .doc { padding-top: 92px; }
}
`
