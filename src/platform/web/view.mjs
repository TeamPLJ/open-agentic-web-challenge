import { avatar, esc, icon } from './icons.mjs'

// These are the local demonstration logins. Neither role nor author is supplied by the visitor.
export const demoAccounts = [
  { id: 'VIEWER', account: 'U1', role: 'VIEWER', alias: 'visitor' },
  { id: 'GUEST', account: 'U2', role: 'VIEWER', alias: 'guest' },
  { id: 'AUTHOR', role: 'AUTHOR', alias: 'demo' },
  { id: 'STUDIO', role: 'AUTHOR', alias: 'orbit' },
  { id: 'OPERATOR', role: 'OPERATOR', alias: 'mod' },
]
const exact = (x, keys) =>
  !!x &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  Object.keys(x).length === keys.length &&
  keys.every((k) => Object.hasOwn(x, k))
const positive = (n) => Number.isSafeInteger(n) && n > 0
const text = (s, max) => typeof s === 'string' && s.trim().length > 0 && s.length <= max
const contextKeys = ['site', 'role', 'alias', 'epoch', 'revision', 'posts']
const position = ['service', 'postId', 'caption']
const post = [...position, 'version', 'alias', 'displayName', 'bio', 'tag', 'age', 'metric', 'previewRef']
const choice = [...position, 'thumbnail']
const forSite = (keys, video) => (video ? [...keys, 'duration'] : keys)
const coordinates = (x) => positive(x.epoch) && positive(x.revision)

export function readChange(raw) {
  try {
    const x = JSON.parse(raw)
    if (exact(x, ['epoch', 'revision']) && coordinates(x)) return x
  } catch {}
  return null
}
export function checkView(data, site, withChoices) {
  const operator = withChoices && data?.role === 'OPERATOR'
  const keys = withChoices ? [...contextKeys, 'choices'] : contextKeys
  if (operator) keys.push('privatePosts')
  const video = site === 'VIDEO'
  const invalid = () => {
    throw Error('Inconsistent local platform view')
  }
  if (
    (!video && site !== 'SOCIAL') ||
    !exact(data, keys) ||
    data.site !== site ||
    !coordinates(data) ||
    typeof data.role !== 'string' ||
    !demoAccounts.some(a => a.role === data.role && a.alias === data.alias) ||
    !Array.isArray(data.posts)
  )
    return invalid()
  if (withChoices && (!Array.isArray(data.choices) || (data.role !== 'AUTHOR' && data.choices.length)))
    return invalid()
  const seen = new Set()
  function target(x, keys) {
    if (
      !exact(x, forSite(keys, video)) ||
      (video
        ? x.service !== 'VIDEO' || !positive(x.duration)
        : x.service !== 'PROFILE' && x.service !== 'PHOTO') ||
      typeof x.postId !== 'string' ||
      !/^(0|[1-9]\d{0,17})$/.test(x.postId) ||
      !text(x.caption, 300)
    )
      return invalid()
    const id = x.service + '/' + x.postId
    if (seen.has(id)) return invalid()
    seen.add(id)
    return id
  }
  for (const x of data.posts) {
    if (!x || typeof x !== "object" || Array.isArray(x)) return invalid()
    const tagged = !withChoices && data.role === 'VIEWER' && Object.hasOwn(x, 'reportTag')
    if (tagged && !text(x.reportTag, 256)) return invalid()
    const fields = tagged ? [...post, 'reportTag'] : [...post]
    if (Object.hasOwn(x,'comment')) {
      if (!exact(x.comment,['by','text']) || !text(x.comment.by,30) ||
          !/^[a-zA-Z0-9_.]+$/.test(x.comment.by) || !text(x.comment.text,240)) return invalid()
      fields.push('comment')
    }
    if (Object.hasOwn(x,'postedAt')) {
      if (!text(x.postedAt,24) || !Number.isFinite(Date.parse(x.postedAt)) ||
          new Date(x.postedAt).toISOString() !== x.postedAt) return invalid()
      fields.push('postedAt')
    }
    if (Object.hasOwn(x,'vertical')) {
      if (!video || x.vertical !== true) return invalid()
      fields.push('vertical')
    }
    const id = target(x, fields)
    if (
      !positive(x.version) ||
      !text(x.alias, 30) ||
      !/^[a-zA-Z0-9_.]+$/.test(x.alias) ||
      !text(x.displayName, 64) ||
      !text(x.bio, 300) ||
      !text(x.tag, 50) ||
      !text(x.age, 50) ||
      !Number.isSafeInteger(x.metric) ||
      x.metric < 0 ||
      (x.previewRef !== null && x.previewRef !== '/preview/' + id + '/' + x.version)
    )
      return invalid()
  }
  if (operator) {
    if (!Array.isArray(data.privatePosts)) return invalid()
    for (const x of data.privatePosts) {
      if (
        !exact(x, ['service', 'postId', 'version']) ||
        (video ? x.service !== 'VIDEO' : !['PROFILE', 'PHOTO'].includes(x.service)) ||
        typeof x.postId !== 'string' || !/^(0|[1-9]\d{0,17})$/.test(x.postId) ||
        !positive(x.version)
      ) return invalid()
      const id = x.service + '/' + x.postId
      if (seen.has(id)) return invalid()
      seen.add(id)
    }
  }
  if (withChoices)
    for (const x of data.choices) {
      const id = target(x, choice)
      if (x.thumbnail !== '/choice/' + id + '/' + data.epoch) return invalid()
    }
  return data
}
export async function siteResponse(response, site) {
  if (
    response.status !== 200 ||
    response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
  )
    throw Error('Local site response')
  return checkView(await response.json(), site, true)
}

// Only the site login belongs here. Desk keeps the case identity and exclusions private.
export function connectionStatus({ alias, role, site }, roleName, phase, keepOpen = false) {
  const name = site === 'VIDEO' ? 'Frame' : 'Weave'
  const viewer = role === 'VIEWER'
  const connected = viewer && phase === 'connected'
  let title = phase === 'ended' ? 'Desk connection ended' : 'Not connected to Desk'
  let next
  if (!viewer) {
    next = 'Choose a Viewer in Test accounts to connect to Desk.'
  } else if (connected) {
    title = keepOpen ? 'Connected successfully. Keep this window open.' : 'Connected successfully. You can close this window.'
    next = keepOpen ? 'Switch back to Desk for the requested action. Connecting doesn’t send a report.' : 'Connecting doesn’t send a report.'
  } else if (phase === 'waiting') {
    title = 'Connecting to Desk…'
    next = 'Keep this window open while Desk checks your login.'
  } else {
    next = phase === 'ended'
      ? `Switch to your Desk tab and choose Reconnect ${name}. You can close this window.`
      : `Open your case in Desk and choose Connect ${name}.`
  }
  return `<h1 class="link-note">${title}</h1>
    <div class="connection-login">${avatar(alias, 32)}
      <span>Signed in as <strong>@${esc(alias)}</strong> · ${esc(roleName)}</span>
    </div>
    <p>${next}</p>
    <button type="button" data-act="return-desk"${connected ? '' : ' hidden'}>${keepOpen ? 'Return to Desk' : 'Close and return to Desk'}</button>
    ${connected ? `<small>If the browser doesn’t switch, select your original Desk tab. ${keepOpen ? 'Leave this window open.' : 'You may then close this window.'}</small>
      <p class="connection-recovery">When permission expires, choose <strong>Reconnect ${name}</strong> in Desk.</p>` : ''}`
}

export function connectionPanel({ role }, guide) {
  const viewer = role === 'VIEWER'
  const menu = `<button type="button" data-act="accounts" aria-haspopup="dialog">
    ${icon('people', 18)}Test accounts${icon('down', 14)}
  </button>`
  return `<section>
      <div class="connection-status" aria-live="polite" aria-atomic="true"></div>
      ${viewer ? '' : menu}
    </section>
    <p class="connection-case">The person in your case can have a different account from your demo login.
      Excluding an account in Desk keeps its posts out of reports for this case. It doesn’t sign you in or prove ownership.</p>
    <div class="connection-tools">${viewer ? menu : ''}${guide}</div>`
}
