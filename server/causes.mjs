// Why something is missing, said the same way in every view. Each cause is read from what the server holds.
// When the records cannot tell two causes apart, the text names both.
import {fullScan, loadedAddonVersion} from './live-tools.mjs'
import {scanProblem} from './addon-hints.mjs'
import {steps} from './player-steps.mjs'

const STALE = 86400
const minute = at => new Date(at * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'

export const firstData = 'No character data has arrived yet. Log in to WoW with ForeverLink enabled and type /reload.' + steps('login', 'save')

// What is known about full scans of one house, and the sentence that says so. A fresh scan needs no sentence.
export function scanState(c, snapshot, char, now, house = 'faction') {
  const scan = fullScan(c, snapshot, char, house), other = house === 'faction' ? 'neutral' : 'faction'
  const at = scan?.at > 0 ? scan.at : null, elsewhere = fullScan(c, snapshot, char, other)?.at
  const problem = at ? undefined : scanProblem(c)
  const code = at ? now - at > STALE ? 'stale' : 'arrived' : elsewhere > 0 ? 'other_house' : problem ? 'not_kept' : 'none'
  const name = house === 'faction' ? 'Faction' : 'Neutral'
  return {code, at, when: at && minute(at), sibling: !!scan?.sibling,
    text: code === 'stale' ? `The newest ${house} full scan is from ${minute(at)}, over 24 hours ago.`
      : code === 'other_house' ? `Your ${other} auction house scan from ${minute(elsewhere)} arrived. ${name} prices need a scan at a ${house} auctioneer.`
      : code === 'not_kept' ? problem
      : code === 'none' ? `No full scan of the ${house} auction house has reached ForeverLink.` : ''}
}

// The skill list was read and holds no profession. An older record without kinds, or an open window, decides nothing.
export function noProfessions(c, zh) {
  const section = c?.sections?.skills, rows = section?.data?.skills
  if (!Array.isArray(rows) || rows.some(row => !row.kind || row.kind === 'profession') || Object.keys(c.recipes ?? {}).length) return
  return zh ? `游戏显示这个角色还没有学任何专业（读取于 ${minute(section.eventTime)}），所以没有配方可读。先在主城找专业训练师学一门。`
    : `The game reports no profession on this character (read ${minute(section.eventTime)}), so there is nothing to open. A profession trainer in a city teaches the first one.`
}

// Why no word of the damage meter is here. Before 0.4.79 the addon sends nothing while it has no fight, whether or not the
// meter is on. Later addons report the meter at every login, so a missing report was lost on its way and proves nothing.
export function meterUnreported(c) {
  const worked = c?.sections?.mobfights?.data?.fights?.[0]
  if (worked) return `The game’s damage meter worked at ${minute(worked.start + worked.secs)}, when it measured an ordinary fight, so it does not need to be turned on. No record of a boss fight has arrived.` + steps('reload')
  if (!loadedBefore(c, '0.4.79')) return `The loaded addon (${loadedAddonVersion(c)}) reports the game’s damage meter at every login, but that report has not arrived. ` +
    'This does not mean that the meter is off. After /reload the addon sends the report and the last boss fights again.' + steps('reload')
  return 'The addon has not reported whether the game’s damage meter is on. Either it is off, or no fight has finished since it was turned on.'
}
export const meterOff = data => 'The game’s damage meter is not available' + (data.reason ? ': ' + data.reason : '') + '.'
// What a newer addon read of the meter itself, at login and at every change. The game can hold numbers while the box is
// not ticked, so an empty box is told as an empty box and never as proof. Nothing when the addon did not report it.
export function meterCause(c) {
  const section = c?.sections?.ownfights, data = section?.data, meter = data?.meter
  if (data?.status === 'unavailable') return {state: 'unavailable', text: meterOff(data)}
  if (!meter) return
  const read = ` (read ${minute(section.eventTime)})`
  if (!meter.available) return {state: 'unavailable', text: `The game says that its damage meter cannot be used${read}` + (meter.reason ? `: ${meter.reason.replace(/[.。\s]+$/, '')}.` : ', without a reason.')}
  if (meter.setting === 1) return {state: 'on', text: `The game’s damage meter is on${read}.`}
  return meter.setting === 0 ? {state: 'off', text: `Enable Damage Meter is not ticked in the game’s options${read}. Without it the game may record no numbers.`}
    : {state: 'unknown', text: `The game says that its damage meter can be used, but not whether it is switched on${read}.`}
}
export const loadedBefore = (c, version) => {
  const loaded = loadedAddonVersion(c)
  return !loaded || loaded.localeCompare(version, 'en', {numeric: true}) < 0
}

// A game quest list has IDs only. Without the Questie database there is no name to look up.
export const questNames = questieSeen => ({status: 'unknown', why: 'The game gives only quest IDs. Names and dungeon checklists need the Questie addon' +
  (questieSeen ? ', enabled, and its quest database.' + steps('enable:Questie') : '.' + steps('install:Questie', 'enable:Questie'))})
