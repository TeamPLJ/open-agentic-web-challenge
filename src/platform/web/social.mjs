import { localPath } from './session.mjs'
import { icon, avatar, esc, postTime, postComment } from './icons.mjs'
export function socialPage({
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
}) {
  const labels = {
    home: 'Home',
    discover: 'Explore',
    following: 'Following',
    saved: 'Saved',
    liked: 'Likes',
    channel: 'Profile',
    post: 'Post',
    search: 'Search results',
  }
  const nav = [
    ['home', 'home'],
    ['discover', 'compass'],
    ['following', 'people'],
    ['liked', 'heart'],
    ['saved', 'bookmark'],
  ]
  const navLink = ([path, name]) =>
    '<a href="#' +
    path +
    '" aria-label="' +
    labels[path] +
    '" ' +
    (page === path ? 'aria-current="page"' : '') +
    '>' +
    icon(name, 23) +
    '<span>' +
    labels[path] +
    '</span></a>'
  const recent = state.posts.slice().sort((a, b) => Number(b.age === 'Just now') - Number(a.age === 'Just now'))
  const people = [...new Map(recent.map(p => [p.alias, p])).values()]
  const identity =
    '<button class="me" ' + accountAttrs() + '>' +
    avatar(state.alias, 34) +
    '<span class="identity-name"><b>@' +
    esc(state.alias) +
    '</b> <small>' +
    roles[state.role] +
    '</small></span>' +
    icon('down', 15) +
    '</button>'
  const side =
    '<aside class="nav"><div>' +
    brand() +
    '<nav>' +
    nav.map(navLink).join('') +
    '</nav>' +
    composeButton() +
    '</div><div class="foot">' +
    '<p>Demo with fictional accounts</p></div></aside>'
  const mobile = '<div class="mobile">' + brand() + badge() + identity + '</div>'
  const head =
    '<div class="top">' +
    mobile +
    '<div class="bar">' +
    badge() +
    search('Search') +
    identity +
    '</div></div>'
  const bottom =
    '<nav class="bottom">' +
    nav.slice(0, 2).map(navLink).join('') +
    composeButton() +
    nav.slice(3).map(navLink).join('') +
    '</nav>'
  function image(p) {
    if (!p.previewRef) return '<span class="removed">' + icon('hidden') + 'Preview unavailable</span>'
    const src = localPath(p.previewRef)
    const size = local.sizes.get(src)
    const dimensions = size ? `width="${size[0]}" height="${size[1]}"` : ''
    return `<img loading="lazy" decoding="async" alt="${esc(p.tag)} · ${esc(p.caption)}" src="${src}" ${dimensions}>`
  }
  const where = (p) => '<span class="meta">' + key(p) + ' <span>· v' + p.version + '</span></span>'
  const follow = (p) =>
    '<button class="follow" aria-pressed="' +
    local.following.has(p.alias) +
    '" data-act="following" data-id="' +
    p.alias +
    '">' +
    (local.following.has(p.alias) ? 'Following' : 'Follow') +
    '</button>'
  function by(p, wide = false) {
    return (
      '<a class="by" href="#channel/' +
      p.alias +
      '">' +
      avatar(p.alias, wide ? 52 : 40, p.displayName) +
      '<span><b>' +
      esc(p.displayName) +
      '</b><small>@' +
      p.alias +
      (wide ? '' : ' · ' + postTime(p)) +
      '</small></span></a>'
    )
  }
  function picture(p) {
    const k = key(p)
    if (page !== 'post') return `<a class="picture" href="#post/${k}"
      aria-label="${k} · Open post · ${p.previewRef ? esc(p.caption) : 'Preview unavailable'}">${image(p)}</a>`
    if (!p.previewRef) return `<div class="picture picture-full">${image(p)}</div>`
    return `<button class="picture picture-full" data-act="expand" data-id="${k}"
      aria-label="Enlarge ${k}" aria-haspopup="dialog">${image(p)}
      <span class="zoom" aria-hidden="true">${icon('search', 16)}Enlarge</span></button>`
  }
  function article(p) {
    const k = key(p),
      liked = local.liked.has(k)
    return (
      '<article data-post="' +
      k +
      '"><div class="byline">' +
      by(p) +
      where(p) +
      '</div>' +
      picture(p) +
      '<div class="actions"><button data-act="liked" data-id="' +
      k +
      '" aria-pressed="' +
      liked +
      '">' +
      icon('heart', 23) +
      '<span class="sr">Likes</span><span class="like-count">' +
      (p.metric + Number(liked)).toLocaleString('en-US') +
      '</span></button><button data-act="share" data-id="' +
      k +
      '" aria-label="Share post" aria-haspopup="dialog">' +
      icon('send', 22) +
      '</button>' +
      postOptions(p) +
      '<button data-act="saved" data-id="' +
      k +
      '" aria-label="Saved" aria-pressed="' +
      local.saved.has(k) +
      '">' +
      icon('bookmark', 22) +
      '</button></div><div class="caption"><a href="#channel/' +
      p.alias +
      '">' +
      esc(p.displayName) +
      '</a> ' +
      esc(p.caption) +
      '</div><p class="place">' +
      icon('pin', 15) +
      esc(p.tag) +
      '</p>' +
      postComment(p) +
      operator(p) +
      '</article>'
    )
  }
  const featured = people.find((a) => a.alias === 'demo') ?? people[0]
  const related = recent.filter(p => p.alias === featured?.alias).slice(0, 3)
  const box = featured && (
    '<section class="featured"><div class="section-label">Featured creator</div><div class="byline">' +
    by(featured, true) +
    follow(featured) +
    '</div><p>' +
    esc(featured.bio) +
    '</p><div class="recent-title">Recent posts</div><div class="recent">' +
    related
      .map(
        (p) =>
          '<a href="#post/' +
          key(p) +
          '"><span>' +
          image(p) +
          '</span><div><b>' +
          esc(p.tag) +
          '</b><small> @' +
          esc(p.alias) +
          '</small>' +
          where(p) +
          '</div>' +
          icon('right', 16) +
          '</a>',
      )
      .join('') +
    '</div></section>'
  )
  const sidebar = !featured ? '' :
    '<aside class="right">' +
    box +
    '<div class="section-label">Discover more</div>' +
    people
      .filter((a) => a.alias !== featured?.alias)
      .map((p) => '<div class="byline">' + by(p) + follow(p) + '</div>')
      .join('') +
    '</aside>'
  const profiles =
    '<div class="profiles">' +
    people
      .map(
        (p) =>
          '<a href="#channel/' + p.alias + '"><span>' + avatar(p.alias, 53, p.displayName) + '</span>@' + p.alias + '</a>',
      )
      .join('') +
    '</div>'
  const empty =
    '<div class="empty">' +
    icon(page === 'saved' ? 'bookmark' : 'search', 30) +
    '<b>' +
    ({
      saved: 'No saved posts yet',
      following: 'You’re not following anyone yet',
      liked: 'No liked posts yet',
      channel: 'No public posts',
      post: 'Post not found',
    }[page] ?? 'No results found') +
    '</b><a href="#home">Back to home</a></div>'
  const h1 =
    '<div class="title">' +
    (!['home', 'following'].includes(page)
      ? '<button data-act="back" aria-label="Back">' + icon('back') + '</button>'
      : '') +
    '<h1>' +
    esc(labels[page] ?? 'Home') +
    '</h1>' +
    (page === 'home' ? '<a class="sub" href="#following">Following</a>' : '') +
    (page === 'search' ? '<small>' + esc(query()) + '</small>' : '') +
    '</div>'
  let feed
  if (page === 'discover')
    feed =
      '<div class="gallery">' +
      posts.map((p) => '<a href="#post/' + key(p) + '">' + image(p) + where(p) + '</a>').join('') +
      '</div>'
  else if (page === 'post') feed = post ? article(post) : empty
  else {
    const owner = people.find((a) => a.alias === id)
    const profile =
      page === 'channel' && owner
        ? '<section class="profile"><div class="byline">' +
          by(owner, true) +
          follow(owner) +
          '</div><p>' +
          esc(owner.bio) +
          '</p><small>' +
          posts.length +
          (posts.length === 1 ? ' post' : ' posts') +
          '</small></section>'
        : ''
    feed =
      profile +
      (page === 'home' || page === 'following' ? profiles : '') +
      (posts.length ? posts.map(article).join('') : empty)
  }
  return (
    '<div class="shell">' +
    side +
    '<div class="stage">' +
    head +
    '<div class="spread"><main>' +
    h1 +
    feed +
    '</main>' +
    sidebar +
    '</div></div>' +
    bottom +
    '</div>'
  )
}
