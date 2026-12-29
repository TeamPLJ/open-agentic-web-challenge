import { localPath } from './session.mjs'
import { icon, avatar, esc, postTime, postComment } from './icons.mjs'
const stamp = (seconds) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
const viewCount = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const count = (v) => (v === 0 ? 'No views' : viewCount.format(v) + (v === 1 ? ' view' : ' views'))
export function videoPage({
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
}) {
  const members = Array.from(new Map(state.posts.map((p) => [p.alias, p])).values())
  const nav = [
    ['home', 'home', 'Home'],
    ['following', 'people', 'Subscriptions'],
    ['history', 'history', 'History'],
    ['saved', 'bookmark', 'Watch later'],
  ]
  const link = ([path, ico, label]) =>
    '<a href="#' +
    path +
    '" ' +
    (page === path ? 'aria-current="page"' : '') +
    '>' +
    icon(ico, 21) +
    '<span>' +
    label +
    '</span></a>'
  const head =
    '<header class="top">' +
    brand() +
    badge() +
    '<div class="search-row">' +
    (page === 'post' || page === 'channel' ? '<button type="button" data-act="back" aria-label="Back">' + icon('back', 22) + '</button>' : '') +
    search('Search') +
    '</div><div class="top-act">' +
    composeButton() +
    '<button class="me" ' + accountAttrs() + '>' +
    avatar(state.alias, 34) +
    '</button></div></header>'
  const side =
    '<aside class="nav"><nav>' +
    nav.map(link).join('') +
    '</nav><h2>Featured channels</h2>' +
    members
      .map(
        (p) =>
          '<a href="#channel/' +
          p.alias +
          '" ' +
          (page === 'channel' && id === p.alias ? 'aria-current="page"' : '') +
          '>' +
          avatar(p.alias, 26, p.displayName) +
          '<span>' +
          esc(p.displayName) +
          '</span></a>',
      )
      .join('') +
    '<p>Demo with fictional accounts and videos</p></aside>'
  const bottom =
    '<nav class="bottom">' +
    nav.map(link).join('') +
    '<button ' + accountAttrs() + '>' +
    icon('person', 21) +
    '<span>Account</span></button></nav>'
  const cats = [
    ['home', 'All'],
    ...(state.posts.some(p => p.vertical) ? [['tag/vertical', 'Vertical']] : []),
    ['tag/scenery', 'Nature'],
    ['tag/city', 'City'],
    ['tag/travel', 'Travel'],
    ['channel/demo', '@demo'],
  ]
  const tags =
    '<div class="tags">' +
    cats
      .map(
        ([p, label]) =>
          '<a href="#' +
          p +
          '" ' +
          (p === page || p === page + '/' + id ? 'aria-current="page"' : '') +
          '>' +
          label +
          '</a>',
      )
      .join('') +
    '</div>'
  const follow = (p) =>
    '<button class="follow" data-act="following" data-id="' +
    p.alias +
    '" aria-pressed="' +
    local.following.has(p.alias) +
    '">' +
    (local.following.has(p.alias) ? 'Subscribed' : 'Subscribe') +
    '</button>'
  function info(p) {
    return '<span class="meta" data-ref="' + key(p) + '">' + key(p) + ' · v' + p.version + '</span>'
  }
  function card(p) {
    return (
      '<article data-post="' +
      key(p) +
      '"><a class="thumb' + (p.vertical ? ' vertical' : '') + '" aria-label="' +
      key(p) +
      ' ' +
      (p.previewRef ? 'Play · ' + stamp(p.duration) : 'Unavailable') +
      ' · ' + esc(p.caption) + '" href="#post/' +
      key(p) +
      '">' +
      (p.previewRef
        ? '<img loading="lazy" decoding="async" alt="' +
          esc(p.caption) +
          '" src="' +
          localPath(p.previewRef) +
          '"><span class="length">' +
          stamp(p.duration) +
          '</span><span class="play">' +
          icon('play', 18, true) +
          '</span>'
        : '<span class="removed">' + icon('hidden') + 'Unavailable</span>') +
      '</a><div class="desc"><a href="#channel/' +
      p.alias +
      '" aria-label="@' +
      p.alias +
      '">' +
      avatar(p.alias, 36, p.displayName) +
      '</a><div><a class="card-title" href="#post/' +
      key(p) +
      '">' +
      esc(p.caption) +
      '</a><a class="channel" href="#channel/' +
      p.alias +
      '">' +
      esc(p.displayName) +
      ' <span>@' +
      p.alias +
      '</span></a><p>' +
      count(p.metric) +
      ' · ' +
      postTime(p) +
      '</p><div class="card-options">' +
      info(p) +
      postOptions(p) +
      '</div></div></div>' +
      operator(p) +
      '</article>'
    )
  }
  // Keep search, watch history and newly published items in their original order.
  // Adjacent videos with the same shape can share a grid without cropping posters.
  function gallery() {
    if (!posts.length) return empty
    const groups = []
    for (const p of posts) {
      if (!groups.length || groups.at(-1)[0].vertical !== p.vertical) groups.push([])
      groups.at(-1).push(p)
    }
    return groups.map(group =>
      `<div class="grid${group[0].vertical ? ' portrait' : ''}">${group.map(card).join('')}</div>`
    ).join('')
  }

  function owner(p, large = false) {
    return (
      '<div class="owner"><a href="#channel/' +
      p.alias +
      '">' +
      avatar(p.alias, large ? 70 : 44, p.displayName) +
      '<div><b>' +
      esc(p.displayName) +
      '</b><small>@' +
      p.alias +
      '</small></div></a>' +
      follow(p) +
      '</div>'
    )
  }
  function watch(p) {
    const k = key(p)
    const player = p.previewRef
      ? '<video controls tabindex="0" playsinline preload="metadata" poster="' +
        localPath(p.previewRef) +
        '" src="' +
        localPath(p.previewRef.replace('/preview/', '/play/')) +
        '" aria-label="' +
        esc(p.caption) +
        '"></video>'
      : '<span class="removed">' + icon('hidden') + 'Playback unavailable</span>'
    const saved =
      '<span class="viewer-actions"><button class="share" data-act="share" data-id="' +
      k +
      '" aria-label="Share post" aria-haspopup="dialog">' +
      icon('send', 18) +
      '</button><button class="save" data-act="saved" data-id="' +
      k +
      '" aria-pressed="' +
      local.saved.has(k) +
      '">' +
      icon('bookmark', 18) +
      'Save</button>' +
      postOptions(p) +
      '</span>'
    const jump = p.previewRef
      ? `<form id="seek-form">
          <label>${icon('clock', 18)}Jump to
            <input name="time" aria-label="Jump to time" aria-describedby="seek-format seek-error" placeholder="00:12" maxlength="7">
          </label>
          <button type="submit">Go</button>
          <small id="seek-format">MM:SS</small>
          <small class="clock"><span id="elapsed" aria-live="off">00:00</span> / <span id="duration">${stamp(p.duration).padStart(5, '0')}</span></small>
          <span id="seek-error" role="alert"></span>
        </form>`
      : ''
    return (
      '<div class="watch"><main data-post="' +
      k +
      '"><div class="player' + (p.vertical ? ' vertical' : '') + '">' +
      player +
      '</div>' +
      jump +
      '<h1>' +
      esc(p.caption) +
      '</h1><div class="view-meta"><span>' +
      count(p.metric) +
      ' · ' +
      postTime(p) +
      '</span>' +
      info(p) +
      saved +
      '</div>' +
      operator(p) +
      owner(p) +
      '<p class="bio">' +
      esc(p.bio) +
      '</p>' + postComment(p) + '</main><aside class="queue"><h2>Up next</h2>' +
      state.posts
        .filter((o) => key(o) !== k)
        .map(card)
        .join('') +
      '</aside></div>'
    )
  }
  const empty =
    '<div class="empty">' +
    icon('video', 36) +
    '<b>' +
    ({
      channel: 'No public videos',
      saved: 'No saved videos yet',
      following: 'No subscriptions yet',
      history: 'No watch history yet',
      post: 'Video not found',
    }[page] ?? 'No results found') +
    '</b><a href="#home">Back to home</a></div>'
  if (page === 'post') return head + (post ? watch(post) : empty) + bottom
  const member = members.find((m) => m.alias === id)
  const headline = page === 'channel' ? 'Channel' : nav.find((n) => n[0] === page)?.[2]
  const intro =
    page === 'channel' && member
      ? '<section class="channel-page">' +
        owner(member, true) +
        '<p>' +
        esc(member.bio) +
        '</p><h1>Videos <span>' +
        posts.length +
        '</span></h1></section>'
      : page === 'home' || page === 'tag'
        ? tags
        : '<h1>' + esc(headline || 'Results for “' + query() + '”') + '</h1>'
  return (
    head +
    '<div class="layout">' +
    side +
    '<main>' +
    intro +
    gallery() +
    '</main></div>' +
    bottom
  )
}
