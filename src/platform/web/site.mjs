import { demoAccounts, readChange, siteResponse } from './view.mjs'
import { localPath, watchSession } from './session.mjs'
import { icon, logo, avatar, esc } from './icons.mjs'
import { socialPage } from './social.mjs'
import { videoPage } from './video.mjs'
const video = document.body.dataset.site === 'VIDEO',
  root = document.querySelector('#root'),
  modal = document.querySelector('#modal'),
  toast = document.querySelector('#toast')
const roles = { VIEWER: 'Viewer', AUTHOR: 'Creator', OPERATOR: 'Moderator' }
const stored = () => ({ liked: new Set(), saved: new Set(), history: new Set(), following: new Set() })
let state,
  local = stored(),
  busy = false,
  timer,
  generation = 0,
  visit = 0,
  stream,
  eventTimer,
  waiting = false
const latest = { epoch: 0, revision: 0 }
const superseded = (next) => next.epoch < latest.epoch || next.revision < latest.revision
function observe({ epoch, revision }) {
  latest.epoch = Math.max(epoch, latest.epoch)
  latest.revision = Math.max(revision, latest.revision)
}
const key = (p) => p.service + '/' + p.postId
const find = (k) => state.posts.find((p) => key(p) === k)
const route = () => location.hash.slice(1) || 'home'
function navigate(hash) {
  if (hash === route()) render()
  else location.hash = hash
}
function notify(msg) {
  clearTimeout(timer)
  toast.dataset.route = route()
  toast.textContent = msg
  toast.classList.add('show')
  timer = setTimeout(() => toast.classList.remove('show'), 3000)
}
function cleanup() {
  for (const media of document.querySelectorAll('video')) {
    media.pause()
    media.removeAttribute('src')
    media.removeAttribute('poster')
    media.load()
  }
  if (modal.open) modal.close()
  modal.replaceChildren()
}
function popup(title, body) {
  modal.innerHTML =
    '<header><h2 id="dialog-title">' +
    title +
    '</h2><button type="button" data-act="close" aria-label="Close">' +
    icon('close') +
    '</button></header>' +
    body
  if (!modal.open) modal.showModal()
}
function showAccounts() {
  const choices = demoAccounts.map(({ id, role, alias }) => {
    const current = state.alias === alias
    return `<button type="button" data-act="role" data-id="${id}" aria-current="${current}">
      ${avatar(alias, 38)}
      <span><strong>@${alias}</strong><small>${roles[role]}</small></span>
      ${current ? '<span class="current-account">Current ' + icon('check', 16) + '</span>' : ''}
    </button>`
  })
  popup('Switch account', '<div class="account-list">' + choices.join('') +
    '<p>Switching accounts changes all open tabs on this site and clears local activity. Posts stay until the demo restarts.</p></div>')
}
function accountButton() {
  return [...root.querySelectorAll('[data-act=accounts]')].find(el => el.getClientRects().length)
}
function accountAttrs() {
  const label = 'Account @' + esc(state.alias) + ' · ' + roles[state.role]
  return 'data-act="accounts" aria-haspopup="dialog" aria-label="' + label + '" title="' + label + '"'
}
const brand = () =>
  '<a class="brand" href="#home" aria-label="' +
  (video ? 'Frame' : 'Weave') +
  ' home">' +
  logo(video) +
  '</a>'
const composeButton = () =>
  '<button class="create" aria-label="' +
  (video ? 'Upload' : 'New post') +
  '" data-act="compose">' +
  icon(video ? 'upload' : 'plus', 20) +
  '<span>' +
  (video ? 'Upload' : 'New post') +
  '</span></button>'
const badge = () =>
  '<button data-act="guide" class="sandbox" aria-label="Demo guide" aria-haspopup="dialog">Demo ' +
  icon('down', 12) +
  '</button>'
const operator = (post) =>
  state.role !== 'OPERATOR'
    ? ''
    : '<div class="manage"><span>' +
      icon('shield', 16) +
      'Moderation</span><button data-act="moderate" data-id="' +
      key(post) +
      '" data-op="' +
      (post.previewRef ? 'HIDE' : 'SHOW') +
      '">' +
      (post.previewRef
        ? video
          ? 'Disable playback'
          : 'Hide preview'
        : video
          ? 'Enable playback'
          : 'Show preview') +
      '</button>' +
      (post.previewRef
        ? '<button data-act="moderate" data-id="' + key(post) + '" data-op="REVISE">Simulate edit</button>'
        : '') +
      '<button data-act="moderate" data-id="' + key(post) + '" data-op="REMOVE">Remove post</button></div>'
const search = (placeholder) =>
  '<form class="search" role="search"><label>' +
  icon('search') +
  '<input type="search" name="query" aria-label="Search" placeholder="' +
  placeholder +
  '" maxlength="48" value="' +
  esc(query()) +
  '"></label><button type="submit" aria-label="Submit search">' +
  icon('arrow') +
  '</button></form>'
function query() {
  try {
    return route().startsWith('search/') ? decodeURIComponent(route().slice(7)).slice(0, 48) : ''
  } catch {
    return ''
  }
}
function framePlayer() {
  if (matchMedia('(orientation:landscape) and (max-height:620px)').matches)
    root.querySelector('video')?.scrollIntoView({ block: 'center' })
}
function render() {
  if (!state || waiting) return
  cleanup()
  const [page, id, no] = route().split('/'),
    post = page === 'post' ? find(id + '/' + no) : null
  const q = query().toLowerCase().trim().replace(/^@/, '')
  const posts = state.posts
    .slice()
    .sort((a, b) => Number(b.age === 'Just now') - Number(a.age === 'Just now'))
    .filter((p) => {
      if (page === 'saved' || page === 'history' || page === 'liked') return local[page].has(key(p))
      if (page === 'following') return local.following.has(p.alias)
      if (page === 'channel') return p.alias === id
      if (page === 'tag') return p.tag === { scenery: 'Nature', travel: 'Travel', city: 'City' }[id]
      if (page === 'search')
        return (
          !!q &&
          [p.alias, p.displayName, p.caption, p.tag, key(p), p.postId].some((s) =>
            s?.toLowerCase().includes(q),
          )
        )
      return true
    })
  if (page === 'history')
    posts.sort((a, b) => [...local.history].indexOf(key(b)) - [...local.history].indexOf(key(a)))
  const helpers = {
    state,
    page,
    id,
    post,
    posts,
    local,
    key,
    brand,
    accountAttrs,
    badge,
    composeButton,
    operator,
    search,
    query,
    roles,
  }
  root.innerHTML =
    '<a class="skip" href="#content" data-act="skip">Skip to content</a>' +
    (video ? videoPage(helpers) : socialPage(helpers))
  root.dataset.page = page
  root.dataset.role = state.role
  root.dataset.alias = state.alias
  const main = root.querySelector('main') ?? root.querySelector('.empty')
  if (main) {
    main.tabIndex = -1
    main.id = 'content'
  }
  const description =
    post?.caption ??
    (page === 'channel' ? (posts.length ? '@' + posts[0].alias : 'No posts') : page === 'search' ? 'Search results' : '')
  document.title = (description ? description + ' · ' : '') + (video ? 'Frame' : 'Weave')
  if (video && post?.previewRef) {
    const player = root.querySelector('video')
    const elapsed = root.querySelector('#elapsed')
    const tick = () => {
      if (elapsed)
        elapsed.textContent =
          String(Math.floor(player.currentTime / 60)).padStart(2, '0') +
          ':' +
          String(Math.floor(player.currentTime % 60)).padStart(2, '0')
    }
    player.addEventListener('timeupdate', tick)
    player.addEventListener('seeked', tick)
    framePlayer()
    player.addEventListener('play', () => {
      framePlayer()
      toast.classList.remove('show')
      local.history.delete(key(post))
      local.history.add(key(post))
    })
    player.addEventListener('error', () => {
      if (player.isConnected && player.hasAttribute('src'))
        notify('This video couldn’t play. Refresh the page and try again.')
    })
  }
}
function showGuide() {
  const intro = video
    ? 'Frame is a demo video site with fictional channels and animated clips.'
    : 'Weave is a demo social network with fictional accounts and original illustrations.'
  const trigger = accountButton()
  const where = trigger?.closest('.bottom') ? 'Account at the bottom right' : 'your profile icon at the top right'
  const steps = video
    ? '<li>Open <a href="#channel/demo">@demo</a> to see videos 51 and 52.</li><li>Select @demo (Creator), choose Upload, and publish video 53.</li><li>Switch back to @visitor (Viewer), play the new video, and jump to 00:12.</li>'
    : '<li>Compare <a href="#post/PHOTO/17">the lighthouse photo</a> by @tide with <a href="#post/PROFILE/17">the balloon illustration</a> by @demo. Both have the ID 17.</li><li>Select @demo (Creator), then New post to share a sample image.</li>'
  popup(
    'Demo guide',
    '<div class="dialog-body guide"><p>' +
      intro +
      '</p><p>To switch accounts, open ' + where + '.</p><ol>' +
      steps +
      '</ol><p>Select @mod (Moderator) to manage posts. Disabling media keeps the post in search. Remove post also removes it from feeds, search and shared links. Restarting the server resets the demo.</p></div>',
  )
}
function showLinks(id) {
  const row = find(id)
  if (!row) return
  const sample = 'https://' + state.site.toLowerCase() + '.example/' + id
  const local = location.origin + '/#post/' + id
  const option = (kind, title, description, url) =>
    '<div class="link-option"><h3>' +
    title +
    '</h3><p>' +
    description +
    '</p><code>' +
    esc(url) +
    '</code><button data-act="copy" data-id="' +
    kind +
    '">' +
    icon('send', 16) +
    'Copy ' +
    title.toLowerCase() +
    '</button></div>'
  popup(
    'Post links',
    '<div class="dialog-body guide">' +
      option(
        'sample',
        'Sample URL',
        'For the separate victim desk demo. This sample URL won’t open in a browser or work in site search.',
        sample,
      ) +
      option('local', 'Local link', 'Use this link to reopen the post on this computer.', local) +
      '<p id="copied" role="status"></p></div>',
  )
}
function showComposer() {
  if (state.role !== 'AUTHOR')
    return popup(
      video ? 'Upload video' : 'Create post',
      '<div class="dialog-body"><p>Switch to the <b>@demo</b> creator account to share a sample ' +
        (video ? 'video' : 'post') +
        '.</p><button class="primary" data-act="become">Switch to Creator</button></div>',
    )
  const options = state.choices
  popup(
    video ? 'Upload video' : 'Create post',
    '<div class="dialog-body"><div class="identity">' +
      avatar(state.alias) +
      '<strong>@' +
      esc(state.alias) +
      '</strong><button data-act="swap">Switch account</button></div>' +
      (options.length
        ? '<form id="publish"><p>Choose a sample ' +
          (video ? 'video' : 'image') +
          '.</p>' +
          options
            .map(
              (p, i) =>
                '<label class="option"><input type="radio" name="choice" value="' +
                i +
                '" ' +
                (i === 0 ? 'checked' : '') +
                '><img alt="" src="' +
                localPath(p.thumbnail) +
                '"><span><b>' +
                esc(p.caption) +
                '</b><small>' +
                key(p) +
                (p.duration ? ' · ' + p.duration + 's' : '') +
                '</small></span></label>',
            )
            .join('') +
          '<button class="primary" type="submit">Post to @' +
          state.alias +
          '</button></form>'
        : '<p>You’ve shared all the samples for this account.</p><button class="primary" data-act="mine">View my ' +
          (video ? 'channel' : 'profile') +
          '</button>') +
      '</div>',
  )
}
let interrupted
function rememberView() {
  const player = root.querySelector('video')
  const composing = modal.open && !!modal.querySelector('[data-act="swap"]')
  if (!player && !composing) return
  const choice = state.choices[modal.querySelector('input[name=choice]:checked')?.value]
  interrupted = {
    route: route(), epoch: state.epoch, composing, choice: choice && key(choice),
    src: player?.getAttribute('src'), time: player?.currentTime, playing: player && !player.paused,
  }
}
function restoreView() {
  const saved = interrupted
  interrupted = undefined
  if (!saved || saved.epoch !== state.epoch || saved.route !== route()) return
  const player = root.querySelector('video')
  // The media path includes the post version. Never revive a withdrawn preview.
  if (saved.src && saved.src === player?.getAttribute('src')) {
    player.currentTime = saved.time
    if (saved.playing) player.play().catch(() => {})
  }
  if (saved.composing && state.role === 'AUTHOR') {
    const index = state.choices.findIndex(p => key(p) === saved.choice)
    if (saved.choice && index < 0) return
    showComposer()
    if (index >= 0) modal.querySelectorAll('input[name=choice]')[index].checked = true
  }
}
// Clear media before a permission-changing request. A hash change must not
// rebuild old posts while a newer role or revision is already known.
function suspend() {
  cleanup()
  clearTimeout(timer)
  toast.classList.remove('show')
  toast.textContent = ''
  if (!waiting) root.style.minHeight = root.offsetHeight + 'px'
  waiting = true
  delete root.dataset.role
  delete root.dataset.alias
  document.title = video ? 'Frame' : 'Weave'
  root.innerHTML = '<div class="updating" role="status">Loading your account and posts…</div>'
}
function resume() {
  root.style.removeProperty('min-height')
  waiting = false
}
function stopListening() {
  clearTimeout(eventTimer)
  stream?.close()
  stream = undefined
}
function disconnected() {
  generation++
  interrupted = undefined
  busy = false
  root.removeAttribute('inert')
  stopListening()
  state = undefined
  local = stored()
  suspend()
  resume()
  root.innerHTML =
    '<div class="lost"><p>Connection lost.</p><button data-act="reload">Reconnect</button></div>'
}
function apply(next) {
  if (superseded(next)) return false
  observe(next)
  if (state && next.epoch !== state.epoch) local = stored()
  state = next
  resume()
  render()
  restoreView()
  return true
}
async function refresh() {
  const seq = ++generation
  try {
    const requested = { ...latest }
    const res = await fetch(localPath('/state'), {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) throw Error()
    const data = await siteResponse(res, document.body.dataset.site)
    if (seq !== generation || apply(data)) return
    // A tab changed accounts during conflict recovery. Only repeat the read,
    // and only when a newer event actually arrived during this request.
    if (superseded(requested)) return refresh()
    disconnected()
  } catch {
    if (seq === generation) disconnected()
  }
}
function listen() {
  stopListening()
  // Subscribe before GET /state. Otherwise the first delayed response can render
  // a former operator's controls or media after they were withdrawn in another tab.
  const source = watchSession()
  stream = source
  eventTimer = setTimeout(() => {
    if (stream === source) disconnected()
  }, 5500)
  source.onmessage = (e) => {
    if (source !== stream) return
    clearTimeout(eventTimer)
    const event = readChange(e.data)
    if (!event) return disconnected()
    if (superseded(event)) return
    observe(event)
    if (state && event.epoch === state.epoch && event.revision === state.revision) return
    if (state && !waiting && event.epoch === state.epoch) rememberView()
    if (state) suspend()
    if (!state || !busy) refresh()
  }
  source.onerror = () => {
    if (source === stream) disconnected()
  }
}
async function mutate(path, data, after) {
  if (busy || waiting || !state) return
  busy = true
  const seq = ++generation
  const epoch = state.epoch
  const page = visit
  if (path === 'moderate') rememberView()
  suspend()
  root.setAttribute('inert', '')
  try {
    const res = await fetch(localPath('/' + path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, epoch }),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
    if (seq !== generation) return
    if (!res.ok) {
      await refresh()
      if (state)
        notify(
          res.status === 409
            ? 'Your account changed. Try again with the current account.'
            : 'Couldn’t complete this action. Check the post and your permissions.',
        )
      return
    }
    const next = await siteResponse(res, document.body.dataset.site)
    if (seq !== generation) return
    // Never run the success callback (e.g. opening the author dialog) for
    // an obsolete reply. The finally block reads the latest server state.
    if (apply(next)) after?.()
  } catch {
    if (seq === generation) disconnected()
  } finally {
    // A delayed response from a suspended page cannot unlock the next visit's operation.
    if (page === visit) {
      busy = false
      root.removeAttribute('inert')
      if (state && superseded(state)) {
        suspend()
        await refresh()
      }
    }
  }
}
async function role(identity, compose = false) {
  await mutate('role', { identity }, () => {
    if (compose) showComposer()
    else notify('@' + state.alias + ' · ' + roles[state.role] + '')
  })
}
function toggle(act, id, button) {
  const set = local[act]
  const active = !set.delete(id)
  if (active) set.add(id)
  if (route() === act) return render()
  if (act === 'following') {
    const label = video ? (active ? 'Subscribed' : 'Subscribe') : (active ? 'Following' : 'Follow')
    for (const control of root.querySelectorAll('[data-act="following"]')) {
      if (control.dataset.id !== id) continue
      control.setAttribute('aria-pressed', String(active))
      control.textContent = label
    }
    return
  }
  button.setAttribute('aria-pressed', String(active))
  const num = button.querySelector('.like-count')
  if (num) {
    num.textContent = (find(id).metric + Number(active)).toLocaleString('en-US')
  }
  if (act === 'saved') notify(active ? 'Saved' : 'Removed from saved items')
}
document.addEventListener('click', async (event) => {
  const b = event.target.closest('[data-act]')
  if (!b || busy || waiting) return
  const { act, id, op } = b.dataset
  if (act === 'reload') {
    location.reload()
    return
  }
  if (!state) return
  if (act === 'close') {
    modal.close()
    return
  }
  if (act === 'skip') {
    event.preventDefault()
    root.querySelector('#content')?.focus()
    return
  }
  if (act === 'guide') {
    showGuide()
    return
  }
  if (act === 'share') {
    showLinks(id)
    return
  }
  if (act === 'back') {
    if (history.state?.inSiteBack) history.back()
    else navigate('home')
    return
  }
  if (act === 'accounts') return showAccounts()
  if (act === 'role') {
    const account = demoAccounts.find(a => a.id === id)
    if (!account) return
    if (account.alias === state.alias) return modal.close()
    await role(id)
    accountButton()?.focus({ preventScroll: true })
    return
  }
  if (act === 'compose') showComposer()
  if (act === 'mine') {
    modal.close()
    navigate('channel/' + state.alias)
  }
  if (act === 'become') await role('AUTHOR', true)
  if (act === 'swap') await role(state.alias === 'demo' ? 'STUDIO' : 'AUTHOR', true)
  if (act === 'confirm-remove') {
    const { service, postId } = find(id)
    return mutate('moderate', { service, postId, version: Number(b.dataset.version), operation: 'REMOVE' },
      () => notify('Post removed'))
  }
  if (act === 'moderate') {
    const { service, postId, version, alias, caption } = find(id)
    if (op === 'REMOVE') {
      return popup('Remove post?', `<div class="dialog-body">
        <strong>@${esc(alias)} · ${esc(id)} · v${version}</strong>
        <p>${esc(caption)}</p>
        <p>This post will disappear from feeds and search. Shared links will stop working.
        You can’t undo this without restarting the demo.</p>
        <div class="remove-actions">
          <button data-act="close">Cancel</button>
          <button data-act="confirm-remove" data-id="${esc(id)}" data-version="${version}">Remove post</button>
        </div></div>`)
    }
    await mutate('moderate', { service, postId, version, operation: op }, () =>
      notify('Post updated · v' + find(id).version),
    )
  }
  if (['liked', 'saved', 'following'].includes(act)) toggle(act, id, b)
  if (act === 'copy') {
    const url = b.closest('.link-option')?.querySelector('code')?.textContent
    const status = modal.querySelector('#copied')
    if (url && status) {
      try {
        await navigator.clipboard.writeText(url)
        status.textContent = (id === 'sample' ? 'Sample URL' : 'Local link') + ' copied.'
      } catch {
        status.textContent = 'Select the link and copy it manually.'
      }
      status.scrollIntoView({ block: 'nearest' })
    }
  }
  if (act === 'seek') {
    const player = root.querySelector('video')
    if (player) player.currentTime = Number(id)
  }
  if (act === 'focus') root.querySelector('input[type=search]')?.focus()
})
document.addEventListener('submit', async (e) => {
  e.preventDefault()
  if (!state || busy || waiting) return
  const form = e.target,
    f = new FormData(form)
  if (form.id === 'publish') {
    const choice = state.choices[Number(f.get('choice'))]
    if (!choice) return
    const { service, postId } = choice
    await mutate('publish', { service, postId }, () => {
      navigate('post/' + key(choice))
      notify('Published · ' + key(choice) + ' · v1')
    })
  } else if (form.id === 'seek-form') {
    const value = String(f.get('time')).trim()
    const m = /^(\d{1,4}):([0-5]\d)$/.exec(value)
    const player = root.querySelector('video'),
      seconds = m ? Number(m[1]) * 60 + Number(m[2]) : -1
    if (!Number.isFinite(player.duration) || seconds < 0 || seconds >= player.duration) {
      notify('Enter a time within the video in MM:SS format.')
      return
    }
    player.currentTime = seconds
  } else if (form.classList.contains('search')) {
    const q = String(f.get('query')).trim()
    navigate(q ? 'search/' + encodeURIComponent(q) : 'home')
  }
})
modal.addEventListener('click', (e) => {
  if (e.target.closest('a[href^="#"]')) modal.close()
})
modal.addEventListener('close', () => {
  if (!modal.open) modal.replaceChildren()
})
// Keep the first entry distinct even after returning to it via browser Back.
// New hash entries start with null state. Traversal restores the original flag.
if (history.state === null) history.replaceState({ inSiteBack: false }, '')
window.addEventListener('hashchange', () => {
  if (toast.dataset.route !== route()) toast.classList.remove('show')
  if (history.state === null) history.replaceState({ inSiteBack: true }, '')
  render()
  root.querySelector('#content')?.focus({ preventScroll: true })
  window.scrollTo(0, 0)
  framePlayer()
})
window.addEventListener('pagehide', () => {
  generation++
  visit++
  interrupted = undefined
  stopListening()
  // A restored page must learn both counters from its new live subscription.
  latest.epoch = latest.revision = 0
  busy = false
  root.removeAttribute('inert')
  suspend()
  local = stored()
  state = undefined
})
window.addEventListener('pageshow', (e) => {
  if (e.persisted) listen()
})
listen()
