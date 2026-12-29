const data = {
  home: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  compass: 'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0ZM16.5 7.5l-3 6-6 3 3-6Z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
  plus: 'M5 12h14M12 5v14',
  create: 'M4 8V5a1 1 0 0 1 1-1h9M20 11v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7m5 8 1-4 8-8 3 3-8 8Z',
  bookmark: 'M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-4-7 4Z',
  heart: 'M12 21 3.5 12C-2 4.5 7 0 12 6.8 17 0 26 4.5 20.5 12Z',
  close: 'M5 5l14 14M19 5 5 19',
  send: 'M21 3 3 10l7 4 4 7ZM10 14 21 3',
  image:
    'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 16l5-5 6 6 3-3 4 4M17 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0Z',
  person: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0Z',
  people: 'M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8m2 3q4 1 4 6',
  grid: 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  back: 'M20 12H4m6-6-6 6 6 6',
  right: 'M9 5l7 7-7 7',
  down: 'M5 9l7 7 7-7',
  check: 'M4 13l5 5L21 6',
  upload: 'M12 16V3m-6 6 6-6 6 6M3 15v5a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-5',
  play: 'M6 4v16l14-8Z',
  video: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm6 5v6l5-3Z',
  history: 'M3 12a9 9 0 1 1 3 6M3 6v6h6m3-5v5l3 2',
  clock: 'M12 3a9 9 0 1 0 .1 0M12 7v5l4 2',
  eye: 'M2 12Q12-4 22 12 12 28 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  hidden: 'M2 3l20 18M3 9l-1 3q6 8 13 7m6-4 1-3Q15 2 8 5',
  shield: 'M12 2l9 4v6c0 5-5 8-9 10-4-2-9-5-9-10V6ZM8 12l3 3 5-6',
  pin: 'M12 22s8-8 8-13a8 8 0 1 0-16 0c0 5 8 13 8 13ZM15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  copy: 'M9 8h12v13H9ZM15 5V3H3v13h3',
  menu: 'M3 5h18M3 12h18M3 19h18',
  refresh: 'M4 9a8.5 8.5 0 0 1 14-3l2 3M20 4v5h-5M20 15a8.5 8.5 0 0 1-14 3l-2-3m0 5v-5h5',
}
export function icon(name, size = 20, fill = false) {
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="' +
    (fill ? 'currentColor' : 'none') +
    '" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    data[name] +
    '"/></svg>'
  )
}
export function logo(video) {
  return video
    ? '<svg aria-hidden="true" width="36" height="32" viewBox="0 0 36 32"><path d="M1 7Q1 1 7 1H30L25 8H9V24H15L10 31H7Q1 31 1 25Z" fill="currentColor"/><path d="M15 12L33 19L15 30Z" fill="currentColor"/></svg>Frame'
    : '<svg aria-hidden="true" width="37" height="36" viewBox="0 0 38 36"><rect x="1" width="36" height="36" rx="12" fill="currentColor"/><g fill="none" stroke="white" stroke-width="3" stroke-linecap="round"><path d="M8 11l5 13q1.2 3.2 2.7 0l6.6-13q1.5-3.2 2.7 0"/><path d="M13 11q1.2-3.2 2.7 0l6.6 13q1.5 3.2 2.7 0l5-13"/></g></svg>Weave'
}
export const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[k],
  )
const designs = {
  guest: ['#38b9aa', '#136562', '◇'],
  demo: ['#ffbd62', '#ed6860', '✳'],
  orbit: ['#9598ff', '#48368b', '◎'],
  noon: ['#ffc77d', '#e05f46', '✿'],
  halflight: ['#8b92c9', '#2b3666', '☾'],
  tide: ['#54c3bd', '#116172', '≈'],
  mod: ['#8694ad', '#465975', '✓'],
  visitor: ['#67c4ed', '#5055a1', '✦'],
}
const colors = [
  ['#a6523e','#6b2736'], ['#2d8b86','#124557'], ['#7564b1','#4b347c'], ['#63824c','#284c3e'],
  ['#387cba','#223a79'], ['#a8568a','#70284a'], ['#ab6d22','#754021'], ['#536277','#283441'],
]
export function avatar(alias, size = 38, displayName = '') {
  const custom = Object.hasOwn(designs, alias)
  const index = [...alias].reduce((i,c) => (i * 31 + c.charCodeAt(0)) % colors.length, 0)
  const [a,b,symbol] = custom ? designs[alias] : colors[index]
  const letters = (displayName || alias).trim().split(/\s+/).slice(0,2).map(word => word[0]).join('').toUpperCase()
  return (
    '<span class="avatar' + (custom ? '' : ' initials') + '" aria-hidden="true" style="--s:' +
    size +
    'px;--a:' +
    a +
    ';--b:' +
    b +
    '">' +
    (symbol || esc(letters)) +
    '</span>'
  )
}

export function postTime(p, now = Date.now()) {
  if (!p.postedAt) return esc(p.age)
  const minutes = Math.floor((now - Date.parse(p.postedAt)) / 60000)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)
  const label = minutes < 1 ? 'Just now' : minutes < 60 ? minutes + (minutes === 1 ? ' minute ago' : ' minutes ago') :
    hours < 24 ? hours + (hours === 1 ? ' hour ago' : ' hours ago') : days === 1 ? 'Yesterday' :
      days < 7 ? days + ' days ago' : new Date(p.postedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return '<time title="' + esc(new Date(p.postedAt).toLocaleString('en-US')) + '" datetime="' + esc(p.postedAt) + '">' + esc(label) + '</time>'
}

export function postComment(p) {
  return p.comment
    ? `<p class="post-comment"><span class="sr">Comment by </span><b>@${esc(p.comment.by)}</b> ${esc(p.comment.text)}</p>`
    : ''
}
