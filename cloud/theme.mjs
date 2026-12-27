// Shared look for every HTML page the Cloud Worker serves. Inline <style> only:
// the page CSP allows 'unsafe-inline' styles and same-origin images, nothing remote.
const headingCss = `
:is(h1, h2, h3, h4, h5, h6) { text-wrap: balance; word-break: keep-all; overflow-wrap: anywhere; }
.heading-phrase { display: inline-block; max-inline-size: 100%; }
`

const css = `
:root {
  color-scheme: dark;
  --bg: #100e0b; --panel: #1b1813; --well: #0d0b08;
  --ink: #f3ecdf; --soft: #b5aa96; --gold: #e7c27c; --gold-deep: #c99a4a;
  --gold-dim: rgba(231,194,124,.13); --gold-edge: rgba(231,194,124,.55);
  --red: #ef8f7a; --hair: rgba(232,204,150,.10);
  --lift: 0 0 0 1px var(--hair), inset 0 1px 0 rgba(255,240,210,.05), 0 2px 4px rgba(0,0,0,.30), 0 12px 32px rgba(0,0,0,.35);
  --r-card: 22px; --pad: 32px; --r-inner: 12px;
  font: 1rem/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;
  -webkit-text-size-adjust: 100%; text-size-adjust: 100%;
}
* { box-sizing: border-box; }
body {
  margin: 0; min-height: 100vh; min-height: 100dvh; color: var(--ink);
  background: radial-gradient(60rem 32rem at 50% -8rem, rgba(231,194,124,.10), transparent 70%), var(--bg);
  display: flex; flex-direction: column; align-items: center;
  padding: clamp(24px, 7vh, 72px) 16px 32px;
}
.brand { display: flex; align-items: center; gap: 10px; margin-bottom: 24px; }
.brand img { width: 40px; height: 40px; filter: drop-shadow(0 2px 6px rgba(0,0,0,.5)); }
.brand span {
  font: 600 1.375rem/1 Georgia, "Times New Roman", serif; font-variant: small-caps;
  letter-spacing: .04em; color: var(--gold);
}
main {
  width: 100%; max-width: 40rem; padding: var(--pad); border-radius: var(--r-card);
  background: linear-gradient(180deg, #201c16, var(--panel)); box-shadow: var(--lift);
}
main.consent { max-width: 28rem; }
h1 {
  margin: 0 0 12px; font: 600 1.625rem/1.2 Georgia, "Times New Roman", serif;
  letter-spacing: -.005em;
}
h2 { margin: 28px 0 6px; font-size: 1.0625rem; line-height: 1.35; color: var(--gold); }
p { margin: 0 0 14px; color: var(--soft); text-wrap: pretty; }
p:last-child { margin-bottom: 0; }
strong { color: var(--ink); font-weight: 600; }
a { color: var(--gold); text-decoration-color: var(--gold-edge); text-underline-offset: .2em; text-decoration-thickness: 1px; }
a:hover { text-decoration-color: var(--gold); }
code {
  font: .875em/1.4 ui-monospace, "SF Mono", Menlo, Consolas, monospace; color: var(--ink);
  background: var(--well); padding: .12em .4em; border-radius: 6px; box-shadow: 0 0 0 1px var(--hair);
  overflow-wrap: anywhere; -webkit-box-decoration-break: clone; box-decoration-break: clone;
}
::selection { background: rgba(231,194,124,.35); color: var(--ink); }
:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }

.dest { margin-bottom: 20px; font-size: .9375rem; line-height: 2; }
.pill {
  display: inline-block; margin-left: 4px; padding: 0 12px; line-height: 28px; border-radius: 999px; white-space: nowrap;
  background: var(--gold-dim); box-shadow: inset 0 0 0 1px rgba(231,194,124,.28);
  color: var(--ink); font-weight: 600; letter-spacing: .01em;
}
.scope { color: var(--ink); }
.safe { display: flex; gap: 10px; align-items: flex-start; }
.safe svg { flex: none; margin-top: 3px; color: var(--gold); }
.who {
  display: flex; align-items: center; gap: 10px; margin: 20px 0 0; padding: 12px 14px;
  border-radius: var(--r-inner); background: var(--well); box-shadow: 0 0 0 1px var(--hair); color: var(--soft);
}
.who strong { overflow-wrap: anywhere; }
.alert {
  margin: 20px 0 0; padding: 12px 14px; border-radius: var(--r-inner); color: #ffd9cf;
  background: rgba(239,143,122,.10); box-shadow: inset 0 0 0 1px rgba(239,143,122,.40);
}
form.decide { margin-top: 24px; }
.consent ol { margin: 14px 0; padding-left: 1.4em; color: var(--soft); font-size: .9375rem; line-height: 1.5; }
.consent li + li { margin-top: 8px; }
label { display: block; margin-bottom: 8px; font-weight: 600; color: var(--ink); }
.code {
  display: block; width: 100%; min-height: 64px; margin: 0; padding: 10px 12px 10px calc(12px + .4em);
  border: 0; border-radius: var(--r-inner); background: var(--well); color: var(--gold);
  box-shadow: inset 0 0 0 1px rgba(232,204,150,.18), inset 0 2px 6px rgba(0,0,0,.45);
  font: 600 1.75rem/1 ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  letter-spacing: .4em; text-align: center; text-transform: uppercase; caret-color: var(--gold);
  transition-property: box-shadow; transition-duration: .15s;
}
.code:focus { outline: none; box-shadow: inset 0 0 0 1px var(--gold-edge), 0 0 0 4px var(--gold-dim), inset 0 2px 6px rgba(0,0,0,.45); }
.hint { margin: 8px 0 0; font-size: .875rem; }
.local-consent .approve-hint { margin-bottom: 8px; }
.local-consent .decide { margin-top: 12px; }
.local-consent details.other { margin-top: 20px; padding-top: 16px; }
details.other { margin-top: 28px; padding-top: 20px; box-shadow: 0 -1px 0 var(--hair); }
details.other summary { cursor: pointer; color: var(--soft); font-size: .9375rem; }
details.other form.armory { margin-top: 20px; padding-top: 0; box-shadow: none; }
form.unlink { margin-top: 20px; }
form.armory { margin-top: 28px; padding-top: 24px; box-shadow: 0 -1px 0 var(--hair); }
form.armory h2 { margin: 0 0 12px; }
form.armory .alert { margin: 0 0 12px; }
.name {
  display: block; width: 100%; min-height: 48px; margin: 0; padding: 0 14px;
  border: 0; border-radius: var(--r-inner); background: var(--well); color: var(--ink);
  box-shadow: inset 0 0 0 1px rgba(232,204,150,.18), inset 0 2px 6px rgba(0,0,0,.45);
  font: 1rem/1.2 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; caret-color: var(--gold);
  transition-property: box-shadow; transition-duration: .15s;
}
.name::placeholder { color: var(--soft); opacity: .6; }
.name:focus { outline: none; box-shadow: inset 0 0 0 1px var(--gold-edge), 0 0 0 4px var(--gold-dim), inset 0 2px 6px rgba(0,0,0,.45); }
.region { display: flex; gap: 8px; margin-top: 10px; }
.region label { position: relative; flex: 1; margin: 0; }
.region input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
.region span {
  display: flex; align-items: center; justify-content: center; min-height: 44px; border-radius: var(--r-inner);
  color: var(--soft); font-weight: 600; letter-spacing: .04em; box-shadow: inset 0 0 0 1px var(--hair);
  transition-property: background-color, box-shadow, color; transition-duration: .15s;
}
.region input:checked + span { color: var(--ink); background: var(--gold-dim); box-shadow: inset 0 0 0 1px var(--gold-edge); }
.region input:focus-visible + span { outline: 2px solid var(--gold); outline-offset: 2px; }
.actions { display: flex; flex-direction: column; gap: 8px; margin-top: 20px; }
button {
  min-height: 48px; width: 100%; padding: 0 20px; border: 0; border-radius: var(--r-inner);
  font: 600 1rem/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; cursor: pointer;
  transition-property: scale, background-color, box-shadow; transition-duration: .15s;
}
button:active { scale: .96; }
.primary {
  color: #1d1408; background: linear-gradient(180deg, #f0d08f, var(--gold) 55%, var(--gold-deep));
  box-shadow: inset 0 1px 0 rgba(255,248,230,.55), 0 0 0 1px rgba(120,80,20,.6), 0 2px 6px rgba(0,0,0,.35);
}
.primary:hover { background: linear-gradient(180deg, #f5dba3, #ecc986 55%, #d3a555); }
.quiet { color: var(--soft); background: transparent; box-shadow: inset 0 0 0 1px var(--hair); }
.quiet:hover { color: var(--ink); background: rgba(255,240,210,.04); }
footer { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 8px; margin-top: 20px; }
footer a {
  display: inline-flex; align-items: center; min-height: 44px; padding: 0 10px;
  color: var(--soft); text-decoration: none; font-size: .875rem;
}
footer a:hover { color: var(--gold); }
@media (max-width: 480px) {
  :root { --pad: 22px; --r-card: 18px; --r-inner: 10px; }
  body { padding-top: 20px; }
  h1 { font-size: 1.4375rem; }
  .brand:has(+ .local-consent) { margin-bottom: 12px; }
  .brand:has(+ .local-consent) img { width: 32px; height: 32px; }
  main.local-consent { padding: 16px; }
  .local-consent .dest, .local-consent .scope, .local-consent .safe { margin-bottom: 8px; line-height: 1.45; }
  .local-consent .actions { margin-top: 12px; }
  .local-consent .decide .actions { flex-direction: row; margin-top: 8px; }
  .local-consent .code { min-height: 52px; }
  .code { font-size: 1.5rem; letter-spacing: .32em; padding-left: calc(12px + .32em); }
}
@media (prefers-reduced-motion: reduce) { button, .code, .name, .region span { transition: none; } button:active { scale: none; } }
`

const brand = '<header class="brand"><img src="/icon.png" alt="" width="40" height="40"><span>ForeverLink</span></header>'
const footer = '<footer><a href="/support">Support</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></footer>'
const footerZh = '<footer><a href="/zh/support">帮助</a><a href="https://wowforeverlink.com/zh/privacy">隐私政策</a><a href="/zh/terms">服务条款</a></footer>'

export const themed = html => html
  .replace('</title>', `$&\n<style>${headingCss}</style>`)
  .replace('<link rel="icon" href="/favicon.png" type="image/png">',
    `$&\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n<style>${css}</style>`)
  .replace(/<main\b[^>]*>/, m => `<body>\n${brand}\n${m}`)
  .replace('</main>', `</main>\n${/<html lang="zh(?:-[a-z]+)?"/i.test(html) ? footerZh : footer}\n</body>`)
