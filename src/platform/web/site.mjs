import { shareOrigin } from './desk-origin.mjs'
import { watchDrafts } from './draft-context.mjs'
import { openStatus } from './status.mjs'
import { openQueue } from './moderation.mjs'
import { connectionPanel, connectionStatus, demoAccounts, readChange, siteResponse } from './view.mjs'
import { localPath, watchSession, continueSession } from './session.mjs'
import { icon, logo, avatar, esc } from './icons.mjs'
import { socialPage } from './social.mjs'
import { videoPage } from './video.mjs'
const video = document.body.dataset.site === 'VIDEO',
  siteName = video ? 'Frame' : 'Weave',
  root = document.querySelector('#root'),
  modal = document.querySelector('#modal'),
  toast = document.querySelector('#toast')
const roles = { VIEWER: 'Viewer', AUTHOR: 'Creator', OPERATOR: 'Moderator' }
const stored = () => ({ liked: new Set(), saved: new Set(), history: new Set(), following: new Set(), returns: new Map(), sizes: new Map() })
let state,
  local = stored(),
  busy = false,
  timer,
  generation = 0,
  visit = 0,
  stream,
  eventTimer,
  waiting = false
const route = () => location.hash.slice(1) || 'home'
const connectionPage = () => route() === 'connect'
const openedForDesk = connectionPage() && !!window.opener
// The existing watcher signals both success and termination, including timeouts.
let connectionSettled = false
const { invalidate: invalidateDrafts, allowed: linked, returnToDesk, keepOpen, returnFailure } =
  watchDrafts(() => waiting ? undefined : state, () => stream?.group, () => {
    connectionSettled = true
    refreshConnection()
  })
function refreshConnection() {
  const status = root.querySelector('.connection-status')
  if (!status || !state || waiting) return
  let phase = 'idle'
  if (connectionSettled) phase = linked() ? 'connected' : 'ended'
  else if (openedForDesk && window.opener && !window.opener.closed) phase = 'waiting'
  if (status.dataset.phase === phase) return
  status.dataset.phase = phase
  status.innerHTML = connectionStatus(state, roles[state.role], phase, keepOpen())
}
// Timers may have been paused while the user was in Desk.
if (openedForDesk) window.addEventListener('focus', refreshConnection)
const latest = { epoch: 0, revision: 0 }
const superseded = (next) => next.epoch < latest.epoch || next.revision < latest.revision
function observe({ epoch, revision }) {
  latest.epoch = Math.max(epoch, latest.epoch)
  latest.revision = Math.max(revision, latest.revision)
}
const key = (p) => p.service + '/' + p.postId
const find = (k) => state.posts.find((p) => key(p) === k)
const privatePost = (id) => state.privatePosts?.find(p => key(p) === id)
// Do not render a shared address from an earlier feed or an example row.
// Keep the address through re-login until this visitor's live read succeeds.
const direct = /^\/(PROFILE|PHOTO|VIDEO)\/(0|[1-9]\d{0,17})$/.exec(location.pathname)
let shared = direct && (direct[1] === 'VIDEO') === video ? direct[1] + '/' + direct[2] : null
const visibility = new WeakMap()
async function checkShared(data, id) {
  const res = await fetch(localPath('/visibility/' + id), {
    cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(5000),
  })
  if (res.status !== 200) throw Error()
  const { status, version } = await res.json()
  const post = data.posts.find(p => key(p) === id)
  if (![null, 'PUBLIC', 'PRIVATE', 'DELETED'].includes(status) || (status === 'PUBLIC') !== !!post ||
      (post && version !== undefined && version !== post.version)) throw Error()
  visibility.set(data, { id, status })
}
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
function cleanup(keepStatus = false) {
  for (const media of document.querySelectorAll('video')) {
    media.pause()
    media.removeAttribute('src')
    media.removeAttribute('poster')
    media.load()
  }
  // Only a catalog refresh in the same viewer login can keep this dialog alive.
  if (keepStatus && modal.open && modal.querySelector('.report-status')) return
  if (modal.open) modal.close()
  modal.replaceChildren()
}
function popup(title, body) {
  root.querySelector('video')?.pause()
  modal.innerHTML =
    '<header><h2 id="dialog-title">' +
    title +
    '</h2><button type="button" data-act="close" aria-label="Close">' +
    icon('close') +
    '</button></header>' +
    body
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
  modal.querySelector('[data-act="close"]').focus({ preventScroll: true })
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
  const privateLinks = state.privatePosts?.length
    ? '<div class="private-list"><strong>Private posts</strong>' + state.privatePosts.map(p =>
        '<a href="#post/' + key(p) + '">' + key(p) + ' · v' + p.version + icon('right', 16) + '</a>'
      ).join('') + '</div>'
    : ''
  const review = state.role === 'OPERATOR'
    ? '<button data-act="reports" class="report-link">' + icon('right', 18) + 'Review reports</button>'
    : state.role === 'VIEWER'
      ? '<button data-act="status" class="report-link">' + icon('right', 18) + 'Check report status</button>' : ''
  const cutoff = new Date(Number(document.body.dataset.demoEnd) || Date.parse('2027-01-19T01:00:00Z'))
  const until = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'long' }).format(cutoff)
  const connection = connectionPage()
  const intro = connection ? `<div class="test-accounts">
    <p>Choose a Viewer to connect to Desk. Creators post samples. Moderators review reports.</p>
    <strong>Switching accounts or signing out disconnects Desk.</strong>
  </div>` : ''
  popup(connection ? 'Test accounts' : 'Switch account', '<div class="account-list">' + intro +
    (connection ? choices.join('') + review : review + choices.join('')) + privateLinks +
    `<p>Switching accounts affects all tabs on this site. Sign out to end this login.
      Reset before sharing this browser. Demo records expire on reset or by ${esc(until)}.</p>
      <button data-act="logout">Sign out</button><button data-act="reset">Reset this demo…</button></div>`)
}
async function endSession(path) {
  const epoch = state.epoch
  busy = true
  stopListening()
  suspend()
  invalidateDrafts()
  generation++
  state = undefined
  local = stored()
  try {
    const response = await fetch(localPath('/' + path), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({epoch}),
      redirect: 'error', signal: AbortSignal.timeout(6000),
    })
    if (response.status !== 204) throw Error()
    location.replace('/')
  } catch { disconnected() }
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
const postOptions = (p) =>
  `<button type="button" class="post-options" data-act="more" data-id="${key(p)}"
    data-version="${p.version}" aria-label="More options for ${key(p)}" aria-haspopup="dialog">⋯</button>`
function showReportGuide(target) {
  // Compare the whole reference against the validated public catalog. Never echo the hash.
  const post = state.posts.find(p => key(p) + '/' + p.version === target)
  const site = video ? 'Frame' : 'Weave'
  const notice = `<footer><h3>Demo only</h3>
    <p>${site} is a fictional service for a competition demo. These instructions are for guidance only.
    No real report is filed and no information is sent to any outside organization.</p></footer>`
  const steps = post
    ? `<strong>${key(post)} · v${post.version} · @${esc(post.alias)}</strong>
       <p>${esc(post.caption)}</p>
       <ol>
         <li>Open the ⋯ menu on this ${video ? 'video' : 'post'} and choose <b>Report</b>.</li>
         <li>Choose the reason that best describes the issue. ${video
           ? 'For a specific scene, note when it starts in this video.'
           : 'Identify the image or part of the post that concerns you.'}</li>
         <li>Check the details before sending a report to ${site} for review. This demo stops here.</li>
       </ol>`
    : '<p>This link may have expired, or the post may no longer be public. Check for a current public version before trying again.</p>'
  popup(post ? 'How to report on ' + site : 'Report guide unavailable',
    `<div class="dialog-body guide direct-guide">${steps}${notice}</div>`)
  if (post && root.dataset.page !== 'report') modal.querySelector('.direct-guide').dataset.target = target
  modal.querySelector('[data-act="close"]').focus()
}
function operator(post, isPrivate = false) {
  if (state.role !== 'OPERATOR') return ''
  const action = (op, text) =>
    '<button data-act="moderate" data-id="' + key(post) + '" data-op="' + op + '">' + text + '</button>'
  return '<div class="manage"><span>' + icon('shield', 16) +
    (isPrivate ? 'Private' : 'Public') + '</span>' +
    (isPrivate
      ? action('PUBLIC', 'Make public')
      : action('PRIVATE', 'Make private') + action('REVISE', 'Simulate edit')) +
    action('DELETE', 'Delete post') + '</div>'
}
// A missing public post could be private, deleted or an unknown link.
// Keep the check local to this particular render so late replies can't replace another post.
async function explainLink(id) {
  const label = root.querySelector('.empty b')
  if (!label || !/^(VIDEO|PROFILE|PHOTO)\/(0|[1-9]\d{0,17})$/.test(id)) return
  const item = privatePost(id)
  const subject = video ? 'video' : 'post'
  const unavailable = label.textContent
  label.setAttribute('role', 'status')
  label.textContent = 'Checking ' + subject + '…'
  try {
    let status = 'PRIVATE'
    const checked = visibility.get(state)
    if (checked?.id === id) status = checked.status
    else if (!item) {
      const res = await fetch(localPath('/visibility/' + id), {
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
      })
      if (!res.ok && res.status !== 404) throw Error()
      status = res.ok ? (await res.json()).status : null
    }
    if (!label.isConnected) return
    if (status === 'PRIVATE') {
      label.textContent = 'This ' + subject + ' is private.'
      if (item) label.insertAdjacentHTML('afterend', '<small>' + key(item) + ' · v' + item.version + '</small>' + operator(item, true))
    } else if (status === 'DELETED') label.textContent = 'This ' + subject + ' has been deleted.'
    else label.textContent = unavailable
  } catch {
    label.textContent = 'Couldn’t check this ' + subject + '. Try again later.'
  }
}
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
function render(keepStatus = false) {
  if (!state || waiting) return
  const [page, id, no] = route().split('/'),
    post = page === 'post' ? find(id + '/' + no) : null
  cleanup(keepStatus && page !== 'report')
  root.dataset.page = page
  root.dataset.role = state.role
  root.dataset.alias = state.alias
  if (connectionPage()) {
    root.innerHTML = '<main class="empty connection"><div class="brand">' + logo(video) +
      '</div><p>Fictional accounts · Demo only</p>' + connectionPanel(state, badge()) + '</main>'
    refreshConnection()
    return
  }
  if (page === 'prepare') {
    root.innerHTML = '<main class="empty">' + brand() +
      '<p>Report preparation · Keep this window open to check post versions. No report has been sent.</p></main>'
    return
  }
  if (page === 'report') {
    // A desk link opens instructions only, without loading a feed, preview or player.
    document.title = video ? 'Frame' : 'Weave'
    root.innerHTML = '<main class="empty">' + brand() + '</main>'
    return showReportGuide(route().slice('report/'.length))
  }
  const q = query().toLowerCase().trim().replace(/^@/, '')
  const posts = state.posts
    .slice()
    .sort((a, b) => Number(b.age === 'Just now') - Number(a.age === 'Just now'))
    .filter((p) => {
      if (page === 'saved' || page === 'history' || page === 'liked') return local[page].has(key(p))
      if (page === 'following') return local.following.has(p.alias)
      if (page === 'channel') return p.alias === id
      if (video && page === 'tag' && id === 'vertical') return p.vertical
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
    postOptions,
    operator,
    search,
    query,
    roles,
  }
  root.innerHTML =
    '<a class="skip" href="#content" data-act="skip">Skip to content</a>' +
    (video ? videoPage(helpers) : socialPage(helpers))
  if (page === 'post' && !post) void explainLink(id + '/' + no)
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
  if (connectionPage()) {
    return popup('Demo guide', `<div class="dialog-body guide">
      <p>Choose a Viewer account to connect to Desk. Changing accounts disconnects your case.</p>
      <p>After confirmation, return to your original Desk tab to review posts from ${siteName}.</p>
      <p>Only your approval sends a demo report. A receipt confirms delivery. Check the report status separately for the outcome.</p>
      <button type="button" class="primary" data-act="close">Back to connection</button>
    </div>`)
  }
  const intro = video
    ? 'Frame is a demo video site with fictional channels, animations and AI-generated clips.'
    : 'Weave is a demo social network with fictional accounts, illustrations and AI-generated photos.'
  const trigger = accountButton()
  const where = trigger?.closest('.bottom') ? 'Account at the bottom right' : 'your profile icon at the top right'
  const steps = video
    ? '<li>Open <a href="#channel/demo">@demo</a> to see public videos.</li>' +
      (find('VIDEO/53')
        ? '<li>Play <a href="#post/VIDEO/53">video 53</a> and jump to 00:12.</li>'
        : '<li>Switch to @demo (Creator) and open Upload to see available samples.</li>')
    : (find('PHOTO/17') && find('PROFILE/17')
        ? '<li>Compare <a href="#post/PHOTO/17">the lighthouse photo</a> by @tide with <a href="#post/PROFILE/17">the balloon illustration</a> by @demo. Both have the ID 17.</li>'
        : '<li>Browse the public posts in your feed.</li>') +
      '<li>Select @demo (Creator), then New post to share a sample image.</li>'
  popup(
    'Demo guide',
    '<div class="dialog-body guide"><p>' +
      intro +
      '</p><p>To switch accounts, open ' + where + '.</p><ol>' +
      steps +
      '</ol><p>Select @mod (Moderator) to manage posts. Select Make private to hide a post from feeds and search. Find it under Private posts in your account menu to make it public again. Delete post cannot be undone. Use Reset this demo in your account menu to clear your records.</p></div>',
  )
}
function showLinks(id) {
  const row = find(id)
  if (!row) return
  const secure = location.protocol === 'https:'
  const sample = shareOrigin + '/' + id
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
        secure ? 'Post URL' : 'Sample URL',
        secure ? 'Use this address to open the current post or share it with the victim desk.' : 'For the separate victim desk demo. This sample URL won’t open in a browser or work in site search.',
        sample,
      ) +
      (secure ? '' : option('local', 'Local link', 'Use this link to reopen the post on this computer.', local)) +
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
                '><img loading="lazy" decoding="async" alt="" src="' +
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
  const report = modal.open && modal.querySelector('.direct-guide')?.dataset.target
  if (!player && !composing && !report) return
  const choice = state.choices[modal.querySelector('input[name=choice]:checked')?.value]
  interrupted = {
    route: route(), epoch: state.epoch, report, composing, choice: choice && key(choice),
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
  if (saved.report) return showReportGuide(saved.report)
  if (saved.composing && state.role === 'AUTHOR') {
    const index = state.choices.findIndex(p => key(p) === saved.choice)
    if (saved.choice && index < 0) return
    showComposer()
    if (index >= 0) modal.querySelectorAll('input[name=choice]')[index].checked = true
  }
}
// Clear media before a permission-changing request. A hash change must not
// rebuild old posts while a newer role or revision is already known.
function suspend(keepStatus = false) {
  cleanup(keepStatus)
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
  invalidateDrafts()
  generation++
  interrupted = undefined
  busy = false
  root.removeAttribute('inert')
  stopListening()
  state = undefined
  local = stored()
  suspend()
  resume()
  root.innerHTML = connectionPage()
    ? `<main class="lost connection"><section><h1 class="link-note">Can’t check your ${siteName} login</h1>
      <p>Switch to Desk and choose Reconnect ${siteName}. If Desk is still waiting, reload this window.</p>
      <button data-act="reload">Reload ${siteName}</button></section></main>`
    : '<div class="lost"><p>Connection lost.</p><button data-act="reload">Reconnect</button></div>'
}
function apply(next) {
  if (superseded(next)) return false
  observe(next)
  if (state && next.epoch !== state.epoch) local = stored()
  const sameViewer = state?.epoch === next.epoch && state.alias === next.alias && next.role === 'VIEWER'
  state = next
  invalidateDrafts(next)
  resume()
  render(sameViewer)
  restoreView()
  if (stream?.onReady) {
    const ready = stream.onReady
    stream.onReady = undefined
    ready(next)
  }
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
    if (shared && seq === generation && !superseded(data)) {
      await checkShared(data, shared)
      if (seq !== generation) return
      history.replaceState({ inSiteBack: false }, '', '/#post/' + shared)
      shared = null
    }
    if (seq !== generation || apply(data)) return
    // A tab changed accounts during conflict recovery. Only repeat the read,
    // and only when a newer event actually arrived during this request.
    if (superseded(requested)) return refresh()
    disconnected()
  } catch {
    if (seq === generation) disconnected()
  }
}
function listen(onReady) {
  stopListening()
  // Subscribe before GET /state. Otherwise the first delayed response can render
  // a former operator's controls or media after they were withdrawn in another tab.
  const source = watchSession()
  stream = source
  source.onReady = onReady
  source.addEventListener('role-change', () => {
    if (stream !== source) return
    disconnected()
    suspend()
    listen()
  })
  for (const type of ['login', 'ended']) source.addEventListener(type, () => {
    if (stream !== source) return
    disconnected()
    if (type === 'login' && connectionPage()) {
      root.innerHTML = `<main class="lost connection"><section>
        <h1 class="link-note">Sign in to connect ${siteName}</h1>
        <p>Use the demo Viewer account to continue. Your case stays in Desk.</p>
        <button data-act="continue">Continue as @visitor</button></section></main>`
      return
    }
    root.innerHTML = type === 'login'
      ? '<div class="lost"><p>Your demo is saved on this browser. Sign in to check previous requests.</p><button data-act="continue">Continue as @visitor (U1)</button></div>'
      : '<div class="lost"><p>This demo has ended or was reset. Previous requests are unavailable.</p></div>'
  })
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
    if (state && state.epoch !== event.epoch) invalidateDrafts()
    if (state) suspend(state.role === 'VIEWER' && event.epoch === state.epoch)
    if (!state || !busy) refresh()
  }
  source.onerror = () => {
    if (source === stream) disconnected()
  }
}
// Keep the loading view until this subscription confirms the new role.
// Continuations update the UI only. A replaced stream discards them.
function rejoinRole(ready) {
  interrupted = undefined
  state = undefined
  local = stored()
  listen(ready)
}
async function mutate(path, data, after) {
  if (busy || waiting || !state) return
  busy = true
  const seq = ++generation
  const epoch = state.epoch
  const page = visit
  if (path === 'moderate') rememberView()
  // This tab will receive both an HTTP reply and an old-socket close.
  // Retire its socket first so neither arrival order loses the user's action.
  const rebind = path === 'role' && stream?.websocket
  if (path === 'role') invalidateDrafts()
  if (rebind) stopListening()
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
      if (rebind && res.status !== 409) return disconnected()
      let message = 'Couldn’t complete this action. Check the post and your permissions.'
      if (res.status === 409) {
        const conflict = await res.json().catch(() => null)
        if (conflict?.error === 'POST_DELETED') message = 'This post has already been deleted.'
        else if (conflict?.error === 'POST_CHANGED')
          message = 'This post changed. Review the latest version before trying again.'
        else if (conflict?.error === 'CHANGED') message = 'Your account changed. Try again with the current account.'
      }
      if (seq !== generation) return
      if (rebind) return rejoinRole(() => {
        notify(message)
        accountButton()?.focus({ preventScroll: true })
      })
      await refresh()
      if (state) notify(message)
      return
    }
    const next = await siteResponse(res, document.body.dataset.site)
    if (seq !== generation) return
    if (rebind) {
      const destination = route()
      return rejoinRole(confirmed => {
        if (destination !== route() || confirmed.epoch !== next.epoch ||
            confirmed.alias !== next.alias || confirmed.role !== next.role) return
        after?.()
        if (!modal.open) accountButton()?.focus({ preventScroll: true })
      })
    }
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
  if (act === 'return-desk') {
    if (!await returnToDesk()) {
      refreshConnection()
      const recovery = root.querySelector('.connection-recovery')
      if (recovery) {
        recovery.setAttribute('role', 'status')
        const outcome = returnFailure()
        const reason = outcome === 'not-closed' ? 'Desk was active but this window stayed open.' :
          outcome === 'no-focus' ? 'Connected. Desk responded but the tab switch was not confirmed.' :
          'No confirmation came back from Desk.'
        const action = keepOpen() ? 'Keep this window open and select your original Desk tab.' :
          'Select your original Desk tab. You can close this connection window manually.'
        recovery.textContent = reason + ' ' + action
      }
    }
    return
  }
  if (act === 'reload') {
    location.reload()
    return
  }
  if (act === 'continue') {
    b.disabled = true
    try { await continueSession(); location.reload() } catch { disconnected() }
    return
  }
  if (!state) return
  if (act === 'logout' || act === 'confirm-reset') return endSession(act === 'logout' ? 'logout' : 'reset')
  if (act === 'reset') return popup('Reset this demo?', `<div class="dialog-body">
    <p>This clears all accounts’ demo posts, reports, receipts, pending work, protections and alerts
    in this browser on ${video ? 'Frame' : 'Weave'}. All tabs on this site will disconnect.
    Saved files and the other site are unchanged. This cannot be undone.</p>
    <button class="primary" data-act="confirm-reset">Reset this demo</button></div>`)
  if (act === 'status' && state.role === 'VIEWER') {
    popup('Check report status', '<div class="report-status"></div>')
    return openStatus(modal.querySelector('.report-status'), state)
  }
  if (act === 'reports' && state.role === 'OPERATOR') {
    popup('Review reports', '<div class="review-list"></div>')
    return openQueue(modal.querySelector('.review-list'))
  }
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
  if (act === 'expand' && !video) {
    const post = find(id)
    if (post?.previewRef) popup('Photo · ' + key(post),
      '<img class="full-preview" src="' + localPath(post.previewRef) + '" alt="' + esc(post.caption) + '">')
    return
  }
  if (act === 'more') {
    return popup('Post options', `<div class="account-list">
      <button type="button" class="report-link" data-act="report" data-id="${esc(id)}"
        data-version="${esc(b.dataset.version)}">${icon('shield', 18)}Report</button></div>`)
  }
  if (act === 'report') return showReportGuide(id + '/' + b.dataset.version)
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
  if (act === 'confirm-delete' || act === 'moderate') {
    const item = find(id) ?? privatePost(id)
    if (!item || state.role !== 'OPERATOR') return
    const { service, postId, version, alias, caption } = item
    if (op === 'DELETE') {
      return popup('Delete post?', `<div class="dialog-body">
        <strong>${alias ? '@' + esc(alias) + ' · ' : ''}${esc(id)} · v${version}</strong>
        ${caption ? '<p>' + esc(caption) + '</p>' : ''}
        <p>This will delete the post. Anyone with a shared link will see a deletion notice.
        You can’t undo this action.</p>
        <div class="remove-actions">
          <button data-act="close">Cancel</button>
          <button data-act="confirm-delete" data-id="${esc(id)}" data-version="${version}">Delete post</button>
        </div></div>`)
    }
    const deleting = act === 'confirm-delete'
    const operation = deleting ? 'DELETE' : op
    const messages = { DELETE: 'Post deleted', PRIVATE: 'Post is now private', PUBLIC: 'Post is now public' }
    return mutate('moderate', { service, postId, version: deleting ? Number(b.dataset.version) : version, operation },
      () => notify(messages[operation] ?? ('Post updated · v' + (version + 1))))
  }
  if (['liked', 'saved', 'following'].includes(act)) toggle(act, id, b)
  if (act === 'copy') {
    const url = b.closest('.link-option')?.querySelector('code')?.textContent
    const status = modal.querySelector('#copied')
    if (url && status) {
      try {
        await navigator.clipboard.writeText(url)
        status.textContent = (id === 'sample' ? (location.protocol === 'https:' ? 'Post URL' : 'Sample URL') : 'Local link') + ' copied.'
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
    const input = form.elements.namedItem('time')
    const hint = form.querySelector('#seek-error')
    const clear = () => {
      input.removeAttribute('aria-invalid')
      hint.textContent = ''
      input.oninput = null
    }
    if (seconds < 0 || !Number.isFinite(player?.duration) || seconds >= player.duration) {
      const waiting = seconds >= 0 && !Number.isFinite(player?.duration)
      if (!waiting) input.setAttribute('aria-invalid', 'true')
      hint.textContent = waiting ? 'Wait for the video to load, then try again.' :
        'Use MM:SS before ' + form.querySelector('#duration').textContent + '.'
      toast.classList.remove('show')
      input.oninput = clear
      input.focus({ preventScroll: true })
      input.select()
      form.scrollIntoView({ block: 'nearest' })
      return
    }
    clear()
    player.currentTime = seconds
    player.focus({ preventScroll: true })
    player.scrollIntoView({ block: 'nearest' })
  } else if (form.classList.contains('search')) {
    const q = String(f.get('query')).trim()
    navigate(q ? 'search/' + encodeURIComponent(q) : 'home')
  }
})
modal.addEventListener('click', (e) => {
  if (e.target.closest('a[href^="#"]')) modal.close()
})
modal.addEventListener('close', () => {
  if (modal.open) return
  if (modal.querySelector('.direct-guide') && root.dataset.page === 'report') {
    history.replaceState(history.state, '', '#home')
    render()
  }
  modal.replaceChildren()
})
// Keep the first entry distinct even after returning to it via browser Back.
// New hash entries start with null state. Traversal restores the original flag.
if (history.state === null) history.replaceState({ inSiteBack: false }, '')
// A post can be opened from several independently scrolled lists. Only an
// opaque entry number survives navigation. The login owns the return points.
history.scrollRestoration = 'manual'
// Reserve the decoded dimensions on subsequent renders, even when the
// browser defers loading the images above a deep return point.
if (!video) root.addEventListener('load', ({ target }) => {
  if (!(target instanceof HTMLImageElement) || !target.naturalWidth) return
  if (target.closest('.picture')) {
    local.sizes.set(target.getAttribute('src'), [target.naturalWidth, target.naturalHeight])
  }
}, true)
let entry = 0
root.addEventListener('click', e => {
  const link = e.target.closest('a[href^="#"]')
  if (!link || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  if (link.matches('nav a, .brand') && link.hash === '#' + route()) {
    e.preventDefault()
    window.scrollTo(0, 0)
    root.querySelector('#content')?.focus({ preventScroll: true })
    return
  }
  const container = link.closest('main, .queue, .right, .nav')
  if (!container || !link.matches('a[href^="#post/"], a[href^="#channel/"]')) return
  const area = container.matches('main') ? 'main' : '.' + container.classList[0]
  const links = [...container.querySelectorAll('a')].filter(a => a.hash === link.hash)
  const strip = link.closest('.profiles, .tags')
  const point = { area, hash: link.hash, index: links.indexOf(link), y: scrollY,
    inner: container.scrollTop, left: strip?.scrollLeft }
  if (local.returns.size >= 64) local.returns.delete(local.returns.keys().next().value)
  local.returns.set(++entry, point)
  history.replaceState({ ...history.state, entry }, '')
})
function restoreList() {
  const point = local.returns.get(history.state?.entry)
  if (!point) return false
  local.returns.delete(history.state.entry)
  const container = root.querySelector(point.area)
  const link = container && [...container.querySelectorAll('a')].filter(a => a.hash === point.hash)[point.index]
  if (!link?.getClientRects().length) return false
  window.scrollTo(0, point.y)
  container.scrollTop = point.inner
  const strip = link.closest('.profiles, .tags')
  if (strip) strip.scrollLeft = point.left
  link.focus({ preventScroll: true })
  // Leave the original position untouched for a partially visible card.
  // Only move it when a layout or catalog change put it fully out of view.
  const box = link.getBoundingClientRect()
  const top = root.querySelector('.top')?.getBoundingClientRect().bottom ?? 0
  const bottom = root.querySelector('.bottom')?.getBoundingClientRect().top || innerHeight
  if (box.top >= bottom || box.bottom <= top) link.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  return true
}
window.addEventListener('hashchange', () => {
  if (toast.dataset.route !== route()) toast.classList.remove('show')
  if (history.state === null) history.replaceState({ inSiteBack: true }, '')
  render()
  if (restoreList()) return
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
