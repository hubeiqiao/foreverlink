// CI signs these exact bytes. Keep the format stable for published manifests.
export const updateFiles = {windows: 'ForeverLinkSetup.exe', mac: 'ForeverLink-macos.dmg'}
export const numeric = /^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}$/
export function newer(a, b) {
  const parts = b.split('.').map(Number)
  return a.split('.').map((n, i) => Number(n) - parts[i]).find(n => n) > 0
}

// Releases up to 0.4.86 carry one sentence. Later ones carry {en: [...], zh: [...]}, shown as a web page in the update
// window. Sparkle picks the player's language. WinSparkle joins all descriptions, so it gets one with both.
const xml = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const list = (lang, items) => `<ul lang="${lang}">${items.map(text => `<li>${xml(text.replaceAll('`', ''))}</li>`).join('')}</ul>`
const look = '<style>body{font:14px/1.5 "Segoe UI","Microsoft YaHei",sans-serif;margin:12px}ul{margin:0 0 14px;padding-left:20px}li{margin-bottom:6px}</style>'
function description(notes, platform) {
  if (typeof notes === 'string') return `<description>${notes}</description>`
  // A note that starts with the other system's name is not for this player. Both languages keep the same notes.
  const own = notes.en.map(text => !text.startsWith(platform === 'mac' ? 'On Windows,' : 'On a Mac,'))
  const [en, zh] = [['en', notes.en], ['zh-CN', notes.zh]].map(([lang, items]) => list(lang, own.includes(true) ? items.filter((_, i) => own[i] ?? true) : items))
  return platform === 'mac'
    ? `<description xml:lang="en">${xml(en)}</description><description xml:lang="zh-Hans">${xml(zh)}</description>`
    : `<description>${xml(look + en + zh)}</description>`
}

const line = text => typeof text === 'string' && /^[^\x00-\x1f]{1,400}$/.test(text)
const lines = items => Array.isArray(items) && items.length > 0 && items.length <= 20 && items.every(line)
export const validNotes = notes => typeof notes === 'string' ? /^[^<>&\x00-\x1f]{1,400}$/.test(notes) : lines(notes?.en) && lines(notes?.zh)

export function appcast(doc, platform) {
  const name = updateFiles[platform], asset = doc.assets[name], version = doc.updates.helper
  const url = 'https://github.com/hubeiqiao/foreverlink/releases/download/' + doc.tag + '/' + name
  const notes = description(doc.updates.notes, platform)
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
<channel><title>ForeverLink</title>
<sparkle:bundleIdentifier>com.wowforeverlink.ForeverLink</sparkle:bundleIdentifier>
<item><title>ForeverLink ${version}</title>${notes}
<sparkle:version>${version}</sparkle:version>
<enclosure url="${url}" length="${asset.size}" type="application/octet-stream" sparkle:edSignature="${asset.edSignature}"/>
</item></channel></rss>
`
}

export function signedXml(body, signature) {
  return body + `<!-- sparkle-signatures:
edSignature: ${signature}
length: ${new TextEncoder().encode(body).length}
-->
`
}
