// CI signs these exact bytes. Keep the format stable for published manifests.
export const updateFiles = {windows: 'ForeverLinkSetup.exe', mac: 'ForeverLink-macos.dmg'}
export const numeric = /^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}$/
export function newer(a, b) {
  const parts = b.split('.').map(Number)
  return a.split('.').map((n, i) => Number(n) - parts[i]).find(n => n) > 0
}

export function appcast(doc, platform) {
  const name = updateFiles[platform], asset = doc.assets[name], version = doc.updates.helper
  const url = 'https://github.com/hubeiqiao/foreverlink/releases/download/' + doc.tag + '/' + name
  const notes = doc.updates.notes
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
<channel><title>ForeverLink</title>
<sparkle:bundleIdentifier>com.wowforeverlink.ForeverLink</sparkle:bundleIdentifier>
<item><title>ForeverLink ${version}</title><description>${notes}</description>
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
