import {fmt} from './card-view.mjs'

const PAPER = '#f5ecde'
const MUTED = '#c4b29c'
const GOLD = '#f2c77f'
const LINE = '#63482d'
const SERIF = 'Georgia, serif'
const SANS = 'system-ui, sans-serif'
const WIDTH = 1080
const HEIGHT = 1350
const inset = 70

export function renderShareImage(view) {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  const background = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT)
  background.addColorStop(0, '#292016')
  background.addColorStop(.53, '#19130f')
  background.addColorStop(1, '#100e0c')
  ctx.fillStyle = background
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  const glow = ctx.createRadialGradient(892, 163, 12, 892, 163, 380)
  glow.addColorStop(0, '#99562c9c')
  glow.addColorStop(1, '#99562c00')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, WIDTH, 510)

  ctx.strokeStyle = '#946c41'
  ctx.strokeRect(26.5, 26.5, WIDTH - 53, HEIGHT - 53)
  ctx.strokeStyle = '#473523'
  ctx.strokeRect(35.5, 35.5, WIDTH - 71, HEIGHT - 71)
  ctx.save()
  ctx.translate(893, 170)
  for (const radius of [82, 93, 109, 126]) {
    ctx.beginPath()
    ctx.arc(0, 0, radius, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.rotate(Math.PI / 4)
  ctx.strokeStyle = '#c5965d'
  ctx.strokeRect(-40, -40, 80, 80)
  ctx.strokeRect(-23, -23, 46, 46)
  ctx.fillStyle = GOLD
  ctx.fillRect(-6, -6, 12, 12)
  ctx.restore()

  function write(value, x, y, font, color = PAPER, align = 'left', maxWidth = WIDTH - 2 * inset) {
    ctx.font = font
    ctx.textAlign = align
    ctx.fillStyle = color
    ctx.fillText(value, x, y, maxWidth)
  }

  function wrapped(value, x, y, width, font, color, step) {
    ctx.font = font
    let line = ''
    for (const word of value.split(/\s+/)) {
      const next = line ? line + ' ' + word : word
      if (line && ctx.measureText(next).width > width) {
        write(line, x, y, font, color, 'left', width)
        y += step
        line = word
      } else line = next
    }
    if (line) write(line, x, y, font, color, 'left', width)
    return y
  }

  function rule(y) {
    ctx.fillStyle = LINE
    ctx.fillRect(inset, y, WIDTH - 2 * inset, 1)
  }

  write('RAID READINESS CARD', inset, 94, `700 24px ${SANS}`, GOLD)
  write(view.raid, inset, 187, `76px ${SERIF}`, PAPER, 'left', 760)
  write(view.identity, inset, 245, `26px ${SANS}`, MUTED)
  rule(290)

  const color = view.tone === 'ready' ? '#c2d7a6' : view.tone === 'blocked' ? '#ffb49d' : GOLD
  write(view.verdict, inset, 366, `50px ${SERIF}`, color)
  let y = view.actions ? wrapped(view.actions, inset, 412, 938, `23px ${SANS}`, MUTED, 27) + 32 : 395
  if (view.entry) {
    ctx.fillStyle = '#38291b'
    ctx.fillRect(inset, y, 940, 65)
    write(view.entry[0], inset + 18, y + 41, `700 25px ${SANS}`)
    write(view.entry[1], 991, y + 41, `25px ${SANS}`, GOLD, 'right')
    y += 100
  }

  write('FIRE RESISTANCE', inset, y + 15, `700 23px ${SANS}`, GOLD)
  write(fmt(view.fire.current), inset, y + 94, `70px ${SERIF}`)
  write('Current', inset + 103, y + 91, `23px ${SANS}`, MUTED)
  if (view.fire.reachable != null) {
    write('→', 292, y + 92, `41px ${SANS}`, MUTED)
    write(fmt(view.fire.reachable), 362, y + 94, `70px ${SERIF}`, GOLD)
    write('Reachable', 495, y + 91, `23px ${SANS}`, MUTED)
  }
  y += 146
  for (const note of view.fire.notes) {
    write(note, inset, y, `23px ${SANS}`, MUTED)
    y += 29
  }
  if (view.fire.rows.length) {
    y += 18
    for (const [i, row] of view.fire.rows.entries()) {
      const x = inset + (i % 2) * 482
      write(`${row.name} · ${row.source}`, x, y, `21px ${SANS}`, PAPER, 'left', 385)
      write(`+${fmt(row.gain)}`, x + 440, y, `700 23px ${SANS}`, GOLD, 'right')
      if (i % 2 || i === view.fire.rows.length - 1) y += 43
    }
  }

  rule(y + 16)
  y += 55
  const rowHeight = view.checks.length > 4 ? 88 : 115
  for (const [i, [title, value]] of view.checks.entries()) {
    const x = inset + (i % 2) * 482
    write(title, x, y, `22px ${SANS}`, MUTED)
    wrapped(value, x, y + 33, 438, `25px ${SANS}`, PAPER, 28)
    if (i % 2) y += rowHeight
  }
  write(view.saved, inset, 1205, `21px ${SANS}`, MUTED)
  rule(1232)
  write('ForeverLink · free & open source · github.com/hubeiqiao/foreverlink',
    WIDTH / 2, 1284, `23px ${SANS}`, GOLD, 'center')
  return canvas
}

export function downloadShareImage(view) {
  const image = renderShareImage(view)
  return new Promise((resolve, reject) => image.toBlob(blob => {
    if (!blob) {
      reject(new Error('Could not create the PNG.'))
      return
    }
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'foreverlink-readiness.png'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    resolve()
  }, 'image/png'))
}
