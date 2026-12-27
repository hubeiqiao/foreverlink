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

// The addon sends nothing while it has no fight, whether or not the meter is on.
export const meterUnreported = 'The addon has not reported whether the game’s damage meter is on. Either it is off, or no fight has finished since it was turned on.'
export const meterOff = data => 'The game’s damage meter is not available' + (data.reason ? ': ' + data.reason : '') + '.'
export const loadedBefore = (c, version) => {
  const loaded = loadedAddonVersion(c)
  return !loaded || loaded.localeCompare(version, 'en', {numeric: true}) < 0
}

// A game quest list has IDs only. Without the Questie database there is no name to look up.
export const questNames = questieSeen => ({status: 'unknown', why: 'The game gives only quest IDs. Names and dungeon checklists need the Questie addon' +
  (questieSeen ? ', enabled, and its quest database.' + steps('enable:Questie') : '.' + steps('install:Questie', 'enable:Questie'))})
