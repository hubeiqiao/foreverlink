// A page of the site only. Blizzard's addon policy keeps requests for donations out of the game, so the addon never mentions it.
// pages.mjs imports this file, so the address is written out here.
const REPO = 'https://github.com/hubeiqiao/foreverlink'

export const DONATE = 'https://donate.stripe.com/14A28rgIxbfO4iu2RfcQU03'

export const donate = {
  en: {
    path: '/donate',
    title: 'ForeverLink: support a free, open-source project',
    description: 'ForeverLink is free and open source. We pay the basic running costs. Donate if it helps you, or host it yourself on Cloudflare.',
    h1: 'Support ForeverLink',
    lead: 'ForeverLink is free and open source, and we pay the basic running costs. If it helps you, you can help with them.',
    button: 'Donate with Stripe',
    note: 'You choose the amount. Donating unlocks nothing: every feature is free for everyone. Donations go to Just Joe Technologies Inc. and are not tax-deductible.',
    host: 'Host it yourself',
    hostLine: `You can also run ForeverLink in your own Cloudflare account. All the code is <a href="${REPO}">on GitHub</a>, with <a href="${REPO}#developers-and-self-hosting">setup steps</a>.`,
  },
  zh: {
    path: '/zh/donate',
    title: 'ForeverLink 捐赠：支持这个免费开源项目',
    description: 'ForeverLink 免费、开源，基础运行费用由我们承担。觉得有用，可以用微信支付、支付宝或银行卡捐赠支持，也可以自己部署在 Cloudflare 上。',
    h1: '支持 ForeverLink',
    lead: 'ForeverLink 免费、开源，基础运行费用由我们承担。如果它帮到了你，欢迎一起分担。',
    button: '用 Stripe 捐赠',
    note: '金额由你决定，可以用微信支付、支付宝或银行卡。捐赠不会解锁任何功能，所有功能对所有人免费。款项由 Just Joe Technologies Inc. 收取，不能用于抵税。',
    host: '自己部署',
    hostLine: `你也可以把 ForeverLink 部署在自己的 Cloudflare 账号上，全部代码和<a href="${REPO}/blob/main/README.zh-CN.md#开发者与自托管">部署方法</a>都在 <a href="${REPO}">GitHub</a>。`,
  },
}

export const donateBody = d => `<main class="answer donate">
  <h1>${d.h1}</h1>
  <p class="answer-lead">${d.lead}</p>
  <div class="answer-actions"><a class="btn gold" href="${DONATE}" rel="noopener">${d.button}</a></div>
  <p>${d.note}</p>
  <section><h2>${d.host}</h2><p>${d.hostLine}</p></section>
</main>`
