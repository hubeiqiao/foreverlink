import images from '../data/foreverlink-icons.json' with {type: 'json'}

// Bundle the files for Workers and direct Node use without an asset binding.
// The icon checks compare these bytes against the originals in public/.
export const iconPath = '/icon.png'

export function serverIcons(origin) {
  return [
    {src: origin + iconPath, mimeType: 'image/png', sizes: ['512x512']},
    {src: origin + '/apple-touch-icon.png', mimeType: 'image/png', sizes: ['192x192']},
    {src: origin + '/favicon.png', mimeType: 'image/png', sizes: ['48x48']},
  ]
}

export function iconResponse(method, path) {
  if (method !== 'GET') return
  const file = path.slice(1)
  if (!Object.hasOwn(images, file)) return
  const bytes = Uint8Array.from(atob(images[file]), char => char.charCodeAt(0))
  return new Response(bytes, {headers: {
    'Content-Type': file.endsWith('.ico') ? 'image/vnd.microsoft.icon' : 'image/png',
    'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
  }})
}
