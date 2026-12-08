import {parseSave, readSave, buildReadiness} from './card-data.mjs'
import {cardView, fmt, raidTitle} from './card-view.mjs'
import {defaultRaid, raidProfiles} from './raid-profiles.mjs'
import {downloadShareImage} from './share-image.mjs'

const byId = id => document.getElementById(id)
const raidSelect = byId('raid')
const hideName = byId('hide-name')
const fileInput = byId('file-input')
const sample = byId('sample')
const saveButton = byId('save')
const dropZone = byId('drop-zone')
const loadNote = byId('load-note')
const loadError = byId('load-error')
const exportNote = byId('export-note')
const results = byId('card-body')
let capture = null
let savedAt = null
let isSample = false
let loading = 0
let view = null

function node(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text != null) element.textContent = text
  return element
}

for (const raid of [defaultRaid, ...raidProfiles.filter(raid => raid !== defaultRaid)]) {
  raidSelect.append(new Option(raidTitle(raid.name), raid.name))
}

function render() {
  const raid = raidProfiles.find(raid => raid.name === raidSelect.value)
  byId('raid-heading').textContent = raidTitle(raid.name)
  results.replaceChildren()
  if (!capture) {
    results.append(node('p', 'placeholder', 'Choose a save file or try the sample to build your card.'))
    return
  }

  view = cardView(buildReadiness(capture, raid), {hideName: hideName.checked, savedAt, isSample})
  byId('character').textContent = view.identity
  const verdict = node('div', 'verdict-line')
  verdict.append(node('h3', view.tone, view.verdict))
  results.append(verdict)
  if (view.actions) results.append(node('p', 'actions', view.actions))
  if (view.entry) {
    const entry = node('dl', 'amulettag')
    entry.append(node('dt', null, view.entry[0]), node('dd', null, view.entry[1]))
    results.append(entry)
  }

  const fire = node('section', 'fire')
  fire.append(node('h3', 'eyebrow', 'Fire resistance'))
  const metrics = node('div', 'fire-values')
  const current = node('div')
  current.append(node('strong', null, fmt(view.fire.current)), node('span', null, 'Current'))
  metrics.append(current)
  if (view.fire.reachable != null) {
    const arrow = node('span', 'arrow', '→')
    arrow.setAttribute('aria-hidden', 'true')
    const reachable = node('div', 'reach')
    reachable.append(node('strong', null, fmt(view.fire.reachable)), node('span', null, 'Reachable'))
    metrics.append(arrow, reachable)
  }
  fire.append(metrics)
  for (const note of view.fire.notes) fire.append(node('p', 'fire-note', note))
  if (view.fire.rows.length) {
    const list = node('ul', 'items')
    for (const row of view.fire.rows) {
      const item = node('li')
      const name = node('span', null, row.name)
      name.append(node('span', 'item-source', '· ' + row.source))
      item.append(name, node('span', 'item-gain', `+${fmt(row.gain)}`))
      list.append(item)
    }
    fire.append(list)
  }
  results.append(fire)

  if (view.checks.length) {
    const checks = node('dl', 'checks')
    for (const [title, value] of view.checks) {
      const row = node('div')
      row.append(node('dt', null, title), node('dd', null, value))
      checks.append(row)
    }
    results.append(checks)
  }
  results.append(node('p', 'saved', view.saved))
  saveButton.disabled = false
}

function note(element, message) {
  element.textContent = message
  element.hidden = !message
}

function showCapture(data, time, sampleCapture) {
  capture = data
  savedAt = time
  isSample = sampleCapture
  hideName.checked = true
  exportNote.textContent = ''
  render()
}

async function loadFiles(files) {
  const request = ++loading
  note(loadError, '')
  note(loadNote, '')
  try {
    if (files.length > 2) throw new Error('Choose one account save and, optionally, one character save.')
    const parsed = []
    for (const file of files) parsed.push({data: await readSave(file), file})
    if (request !== loading) return
    const accounts = parsed.filter(row => row.data.kind === 'account')
    const supplemental = parsed.some(row => row.data.kind === 'character')
    if (accounts.length > 1) throw new Error('Choose only one account save.')
    if (!accounts.length && (!capture || isSample)) throw new Error('This is a character save. Choose the account ForeverLink.lua file to build the card.')
    if (accounts.length) {
      const {data, file} = accounts[0]
      showCapture(data, file.lastModified || null, false)
    }
    note(loadNote, supplemental ?
      'Character file read. Raid checks use the account save’s captures.' : 'Account save loaded.')
  } catch (error) {
    if (request !== loading) return
    note(loadError, error.message)
    byId('paths').open = true
  }
}

fileInput.addEventListener('change', () => {
  if (fileInput.files.length) loadFiles([...fileInput.files])
  fileInput.value = ''
})
window.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('Files')) return
  event.preventDefault()
  const over = dropZone.contains(event.target)
  dropZone.classList.toggle('is-over', over)
  event.dataTransfer.dropEffect = over ? 'copy' : 'none'
})
window.addEventListener('dragleave', event => {
  if (!event.relatedTarget || !dropZone.contains(event.relatedTarget)) dropZone.classList.remove('is-over')
})
window.addEventListener('drop', event => {
  if (!event.dataTransfer.files.length) return
  event.preventDefault()
  dropZone.classList.remove('is-over')
  if (dropZone.contains(event.target)) loadFiles([...event.dataTransfer.files])
})
sample.addEventListener('click', async () => {
  const request = ++loading
  note(loadError, '')
  note(loadNote, '')
  try {
    const response = await fetch(new URL('./sample/ForeverLink.lua', import.meta.url))
    if (!response.ok) throw new Error('Could not load the synthetic sample.')
    const data = parseSave(await response.text())
    if (request !== loading) return
    raidSelect.value = defaultRaid.name
    showCapture(data, data.capturedAt * 1000, true)
    note(loadNote, 'Synthetic sample loaded.')
  } catch (error) {
    if (request === loading) note(loadError, error.message)
  }
})
raidSelect.addEventListener('change', render)
hideName.addEventListener('change', render)
saveButton.addEventListener('click', async () => {
  saveButton.disabled = true
  try {
    await downloadShareImage(view)
    exportNote.textContent = 'PNG download started.'
  } catch {
    exportNote.textContent = 'Could not save the image. Try again.'
  } finally {
    saveButton.disabled = false
  }
})
render()
