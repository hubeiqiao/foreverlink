// docs/RELEASE-NOTES.md is the one source of what changed. It feeds the GitHub release, the update window and /changes.
import {REPO, content, page} from './pages.mjs'
import {latestAddon} from '../server/player-steps.mjs'
import {offeredHelper} from '../server/helper-offer.mjs'
import {newer, numeric} from './appcast.mjs'

const chinese = /[\u3400-\u9fff]/

// {version, en: [...], zh: [...]} for each numbered section, as written there: newest first.
export function releaseNotes(markdown) {
  return markdown.split(/^## /m).slice(1).flatMap(text => {
    const [version, ...lines] = text.trim().split(/\r?\n/)
    if (!numeric.test(version)) return []
    const notes = {version, en: [], zh: []}
    for (const line of lines) if (line.startsWith('- ')) notes[chinese.test(line) ? 'zh' : 'en'].push(line.slice(2).trim())
    return [notes]
  })
}

export const complete = ({en, zh}) => en.length > 0 && en.length === zh.length

const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const item = text => `<li>${escape(text).replace(/`([^`]+)`/g, '<code>$1</code>')}</li>`

export function changesPage(markdown, zh) {
  const t = zh ? content.zh : content.en, path = zh ? '/zh/changes' : '/changes'
  const latest = newer(latestAddon, offeredHelper) ? latestAddon : offeredHelper
  // The site is deployed before a release is published, so leave out what nobody can install yet.
  const versions = releaseNotes(markdown).filter(notes => complete(notes) && !newer(notes.version, latest))
  const title = zh ? '更新内容' : 'What changed'
  return page({...t, title: `ForeverLink | ${title}`, faq: null, other: {...t.other, path: zh ? '/changes' : '/zh/changes'},
    description: zh ? 'ForeverLink 客户端和《魔兽世界：无限》插件每个版本改了什么：新功能、修好的问题，以及更新后哪些地方会和以前不一样。最新版本排在最前面。'
      : 'What is new in each version of the ForeverLink desktop app and its World of Warcraft: Forever addon, newest first.'},
  `<main class="wrap catalog changes">
    <h1>${title}</h1>
    <p><a href="${zh ? '/zh' : ''}/data#updates">${zh ? '如何更新' : 'How to update'} →</a></p>
    ${versions.map(notes => `<section id="${notes.version}"><h2>${notes.version}</h2><ul>${notes[zh ? 'zh' : 'en'].map(item).join('')}</ul></section>`).join('\n    ')}
    <p><a href="${REPO}/blob/main/docs/RELEASE-NOTES.md" rel="noopener">${zh ? '更早的版本（英文）' : 'Older versions'} →</a></p>
  </main>`, {path})
}
