// Look for wowforeverlink.com: dark parchment, gold trim, serif display type. Original CSS only;
// no game art, logos or fonts. Inline <style> under a CSP that allows no scripts.
const noise = "data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="3" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .85  0 0 0 0 .7  0 0 0 0 .45  0 0 0 .07 0"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>')

export const css = `
:root {
  color-scheme: dark;
  --bg: #110c07; --leather: #1d150d; --vellum: #271d12; --well: #0c0805;
  --ink: #f1e6cb; --soft: #c2b08c; --mute: #8f7f62;
  --gold: #e2b85c; --gold-hi: #f6dc94; --gold-lo: #a5772a;
  --edge: rgba(226,184,92,.42); --hair: rgba(226,184,92,.16);
  --serif: "Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif;
  --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  font: 1.0625rem/1.65 var(--serif);
  -webkit-font-smoothing: antialiased; -webkit-text-size-adjust: 100%; text-size-adjust: 100%;
}
:lang(zh) {
  --serif: "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "Iowan Old Style", Georgia, serif;
  font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif;
  font-size: 1rem;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 16px; }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
body {
  margin: 0; color: var(--ink); min-height: 100vh;
  background:
    url("${noise}"),
    radial-gradient(70rem 36rem at 50% -10rem, rgba(226,150,60,.16), transparent 70%),
    radial-gradient(50rem 40rem at 50% 120%, rgba(120,60,20,.18), transparent 70%),
    var(--bg);
}
a { color: var(--gold); text-decoration-color: var(--edge); text-underline-offset: .2em; text-decoration-thickness: 1px; }
a:hover { color: var(--gold-hi); text-decoration-color: var(--gold-hi); }
:focus-visible { outline: 2px solid var(--gold-hi); outline-offset: 3px; border-radius: 3px; }
::selection { background: rgba(226,184,92,.35); color: #fff8e6; }
strong { color: var(--ink); font-weight: 600; }
code {
  font: .84em/1.4 var(--mono); color: var(--gold-hi); background: var(--well);
  padding: .1em .38em; border-radius: 4px; box-shadow: 0 0 0 1px var(--hair);
  overflow-wrap: anywhere; -webkit-box-decoration-break: clone; box-decoration-break: clone;
}
pre {
  margin: 10px 0 2px; padding: 12px 14px; background: var(--well); border-radius: 6px;
  box-shadow: 0 0 0 1px var(--hair); overflow-x: auto; white-space: pre-wrap; word-break: break-word;
  font: .8rem/1.5 var(--mono); color: var(--gold-hi); user-select: all; -webkit-user-select: all;
}
pre code { background: none; box-shadow: none; padding: 0; font-size: inherit; color: inherit; }
.wrap { width: 100%; max-width: 70rem; margin: 0 auto; padding: 0 20px; }

/* Top bar */
.top { display: flex; align-items: center; justify-content: space-between; gap: 12px 20px; flex-wrap: wrap; padding: 18px 0; }
.brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: var(--gold); }
.brand img { width: 34px; height: 34px; filter: drop-shadow(0 2px 6px rgba(0,0,0,.6)); }
.brand span { font: 600 1.3rem/1 var(--serif); font-variant: small-caps; letter-spacing: .05em; }
.top nav { display: flex; flex-wrap: wrap; gap: 4px 18px; font-size: .95rem; }
.top nav a { text-decoration: none; color: var(--soft); }
.top nav a:hover { color: var(--gold-hi); }
.top nav a.lang { color: var(--gold); }

/* Hero */
.hero { text-align: center; padding: clamp(36px, 8vh, 88px) 0 clamp(40px, 7vh, 72px); }
.sigil {
  width: 108px; height: 108px; margin: 0 auto 26px; border-radius: 50%; display: grid; place-items: center;
  background: radial-gradient(circle at 50% 40%, #3a2a16, #1a1209 70%);
  box-shadow: 0 0 0 1px var(--edge), 0 0 0 6px #140e07, 0 0 0 7px var(--hair), 0 0 48px rgba(226,170,80,.28);
}
.sigil img { width: 76px; height: 76px; }
h1 {
  margin: 0 auto; max-width: 24ch; font: 600 clamp(1.85rem, 4.6vw, 3.05rem)/1.16 var(--serif);
  letter-spacing: -.01em; text-wrap: balance; color: var(--ink); text-shadow: 0 2px 18px rgba(0,0,0,.6);
}
:lang(zh) h1 { max-width: 20em; letter-spacing: .01em; }
.cta { display: flex; justify-content: center; gap: 12px; flex-wrap: wrap; margin-top: 30px; }
.btn {
  display: inline-flex; align-items: center; min-height: 46px; padding: 0 22px; border-radius: 6px;
  font: 600 1rem/1 var(--serif); letter-spacing: .02em; text-decoration: none;
  transition: transform .15s ease, box-shadow .15s ease, filter .15s ease;
}
.btn.gold {
  color: #1d1207; background: linear-gradient(180deg, var(--gold-hi), var(--gold) 45%, var(--gold-lo));
  box-shadow: inset 0 1px 0 rgba(255,250,225,.6), 0 0 0 1px #5a3e12, 0 6px 18px rgba(0,0,0,.5);
}
.btn.ghost { color: var(--gold); box-shadow: inset 0 0 0 1px var(--edge); background: rgba(20,14,7,.6); }
.btn:hover { transform: translateY(-1px); filter: brightness(1.06); color: inherit; }
.btn.gold:hover { color: #1d1207; }
.btn.ghost:hover { color: var(--gold-hi); }
.btn:active { transform: translateY(0); }
.url { margin: 22px auto 0; display: inline-block; }
.url code { font-size: .95rem; padding: .45em .8em; user-select: all; -webkit-user-select: all; }

/* Sections */
section { padding: clamp(36px, 6vh, 64px) 0; }
h2 {
  display: flex; align-items: center; gap: 18px; margin: 0 0 28px; text-align: center; justify-content: center;
  font: 600 clamp(1.45rem, 3vw, 1.9rem)/1.2 var(--serif); color: var(--gold); letter-spacing: .01em;
}
h2::before, h2::after { content: ""; flex: 1; max-width: 9rem; height: 1px; }
h2::before { background: linear-gradient(90deg, transparent, var(--edge)); }
h2::after { background: linear-gradient(270deg, transparent, var(--edge)); }
h3 { margin: 0 0 8px; font: 600 1.18rem/1.3 var(--serif); color: var(--ink); }
p { margin: 0 0 12px; color: var(--soft); text-wrap: pretty; }
p:last-child { margin-bottom: 0; }
.lead { max-width: 44rem; margin: -8px auto 28px; text-align: center; }

/* Framed panels */
.frame {
  position: relative; padding: 24px 24px 22px; border-radius: 8px;
  background: linear-gradient(180deg, var(--vellum), var(--leather));
  box-shadow: 0 0 0 1px var(--edge), inset 0 0 0 4px var(--leather), inset 0 0 0 5px var(--hair),
    inset 0 1px 0 rgba(255,235,190,.06), 0 14px 34px rgba(0,0,0,.45);
}
.frame::before {
  content: ""; position: absolute; top: -5px; left: 50%; width: 9px; height: 9px; margin-left: -4.5px;
  background: linear-gradient(135deg, var(--gold-hi), var(--gold-lo)); transform: rotate(45deg);
  box-shadow: 0 0 0 2px var(--bg);
}
.grid { display: grid; gap: 20px; }
.answers { grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr)); }
.answers .frame { padding: 20px 20px 18px; }
.answers p { font-style: italic; }
:lang(zh) .answers p { font-style: normal; }
.two { grid-template-columns: repeat(auto-fit, minmax(19rem, 1fr)); }
.apps { grid-template-columns: repeat(auto-fill, minmax(19.5rem, 1fr)); align-items: start; }
.three { grid-template-columns: repeat(auto-fit, minmax(17rem, 1fr)); }
.need { font-size: .92rem; color: var(--mute); margin-bottom: 14px; }
.band { margin-top: 20px; text-align: center; padding: 22px 26px; }
.band p { max-width: 50rem; margin-left: auto; margin-right: auto; }
.after { margin-top: 22px; text-align: center; font-size: .95rem; }

ol.steps { list-style: none; margin: 0; padding: 0; }
ol.steps li { position: relative; padding-left: 20px; margin: 0 0 10px; color: var(--soft); }
ol.steps li:last-child { margin-bottom: 0; }
ol.steps li::before {
  content: ""; position: absolute; left: 2px; top: .62em; width: 6px; height: 6px;
  background: var(--gold); transform: rotate(45deg);
}

table { width: 100%; border-collapse: collapse; font-size: .95rem; }
td { padding: 9px 0; border-top: 1px solid var(--hair); vertical-align: top; color: var(--soft); }
tr:first-child td { border-top: 0; }
td:first-child { padding-right: 16px; color: var(--ink); width: 44%; }

footer { padding: 36px 0 44px; text-align: center; font-size: .9rem; color: var(--mute); border-top: 1px solid var(--hair); margin-top: 24px; }
footer nav { display: flex; justify-content: center; flex-wrap: wrap; gap: 6px 20px; margin-bottom: 14px; }
footer nav a { color: var(--soft); text-decoration: none; }
footer nav a:hover { color: var(--gold-hi); }
footer p { color: var(--mute); }

/* Long-form pages */
.doc { max-width: 44rem; margin: 8px auto 40px; padding: 32px; }
.doc h1 { font-size: clamp(1.6rem, 4vw, 2.1rem); margin: 0 0 14px; max-width: none; text-align: left; }
.doc h2 { display: block; text-align: left; font-size: 1.2rem; margin: 26px 0 8px; }
.doc h2::before, .doc h2::after { display: none; }

@media (max-width: 560px) {
  .wrap { padding: 0 16px; }
  .top { justify-content: center; }
  .top nav { justify-content: center; }
  .frame { padding: 20px 18px 18px; }
  .doc { padding: 24px 18px; }
  h2 { gap: 12px; }
  td:first-child { width: 48%; }
}
`
