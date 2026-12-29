import type { Site, Service, Row, Versioned, Position, PublicPost } from '../common.ts'
import { exact, key, positive, publicPost, same, validAlias } from '../common.ts'
import { solve } from './index.ts'

export const accounts = {
  VIEWER: { account: 'U1', alias: 'visitor', role: 'VIEWER' },
  GUEST: { account: 'U2', alias: 'guest', role: 'VIEWER' },
  AUTHOR: { account: 'WRITER', alias: 'demo', role: 'AUTHOR' },
  STUDIO: { account: 'WRITER2', alias: 'orbit', role: 'AUTHOR' },
  OPERATOR: { account: 'MOD', alias: 'mod', role: 'OPERATOR' },
} as const
export type Identity = keyof typeof accounts
export type Actor = (typeof accounts)[Identity]
export type Session = { identity: Identity; epoch: number }
export type LocalFeed = { edition: string; posts: Entry[]; scheduled: Entry[] }
export type Entry = {
  comment?: { by: string; text: string }
  postedAt?: string
  vertical?: true
  alias: string
  name: string
  bio: string
  service: Service
  postId: string
  version: number
  media: string
  caption: string
  tag: string
  age: string
  duration?: number
  metric: number
}
function profile(alias: string, name: string, bio: string) {
  return { alias, name, bio }
}
const demo = profile('demo', 'Gaon Workshop', 'Official account of Gaon Workshop.')
const shore = profile('tide', 'Brooke', 'Little notes from the coast.')
const orbit = profile('orbit', 'Orbit', 'Finding color in quiet city streets.')
const sun = profile('noon', 'High Noon', 'Places I’d walk a thousand times.')
const night = profile('halflight', 'Night Stop', 'Scenes from dusk to midnight.')
const clip = (
  author: ReturnType<typeof profile>,
  postId: string,
  media: string,
  duration: number,
  caption: string,
  tag: string,
  age: string,
  metric: number,
): Entry => ({ ...author, service: 'VIDEO', version: 1, postId, media, duration, caption, tag, age, metric })
const photo = (
  author: ReturnType<typeof profile>,
  postId: string,
  media: string,
  caption: string,
  tag: string,
  age: string,
  metric: number,
  service: Service = 'PHOTO',
): Entry => ({ ...author, service, version: 2, postId, media, caption, tag, age, metric })
const videoDemo = profile(
  'demo',
  'Gaon Studio',
  'Short animations from my travels, drawn one frame at a time.',
)
const initial: Record<Site, Entry[]> = {
  SOCIAL: [
    photo(
      shore,
      '17',
      'isle',
      'The air by the lighthouse smelled like sea salt and fresh grass.',
      'Green Island Light',
      '13 minutes ago',
      284,
    ),
    photo(
      demo,
      '17',
      'drift',
      'I’m turning my afternoon walks into a picture book. Here’s the first page.',
      'Sunset Hill',
      '1 hour ago',
      152,
      'PROFILE',
    ),
    photo(
      orbit,
      '18',
      'rail',
      'On hot days I sit by the window and listen to the trains go by.',
      'Summer Station',
      '2 hours ago',
      87,
    ),
    photo(
      shore,
      '19',
      'forest',
      'The lake was so still this morning I could see a second forest.',
      'Moss Lake',
      '3 hours ago',
      204,
    ),
    photo(night, '21', 'lasttrain', 'Took the long way home today.', 'West End Station', 'Yesterday', 329),
    photo(
      demo,
      '14',
      'polar',
      'First snow of the season. Still waiting for the sky to turn green.',
      'North Shore',
      '2 days ago',
      318,
    ),
    photo(
      sun,
      '16',
      'harbour',
      'Stayed until the last bit of sunlight slipped away.',
      'Sunset Harbor',
      '3 days ago',
      527,
      'PROFILE',
    ),
  ],
  VIDEO: [
    clip(videoDemo, '51', 'harbour', 60, 'One Minute by the Sea at Sunset', 'Nature', '3 hours ago', 12800),
    clip(videoDemo, '52', 'rail', 48, 'A Summer Train Ride Under Blue Skies', 'City', 'Yesterday', 8440),
    clip(sun, '32', 'drift', 24, 'Rose Valley at Dawn by Hot Air Balloon', 'Travel', '2 days ago', 21000),
    clip(night, '40', 'lasttrain', 40, 'Waiting for the Last Train', 'City', '4 days ago', 7300),
    clip(shore, '24', 'forest', 28, 'A Quiet Walk Around Green Lake', 'Nature', '5 days ago', 5290),
    clip(orbit, '49', 'isle', 30, 'One Last Afternoon on Green Island', 'Travel', '6 days ago', 33000),
  ],
}
const choices: Record<Site, Entry[]> = {
  VIDEO: [
    clip(videoDemo, '53', 'polar', 36, 'Northern Lights on the First Snowy Night', 'Nature', 'Just now', 0),
    clip(orbit, '54', 'forest', 28, 'A Little Boat in the Shade', 'Travel', 'Just now', 0),
  ],
  SOCIAL: [
    photo(demo, '20', 'harbour', 'The last light of the day on the water.', 'Harbor Walk', 'Just now', 0),
    photo(
      demo,
      '20',
      'lasttrain',
      'One drawing a day. Tonight it’s the last train home.',
      'Sunset Station',
      'Just now',
      0,
      'PROFILE',
    ),
    photo(demo, '23', 'forest', 'A quiet trail by the lake.', 'Morning walk', 'Just now', 0),
    photo(orbit, '22', 'drift', 'Finally got to take that sunrise flight.', 'Windy Hill', 'Just now', 0),
  ],
}
function display(e: Entry) {
  return { caption: e.caption, tag: e.tag, age: e.age, metric: e.metric }
}
function row(e: Entry): Row {
  const { service, postId, alias, version, duration } = e
  return {
    service,
    postId,
    alias,
    version,
    displayName: e.name,
    bio: e.bio,
    author: alias === 'demo' ? 'WRITER' : alias === 'orbit' ? 'WRITER2' : 'author-' + alias,
    fixture: e.media,
    ...(duration ? { duration } : {}),
  }
}
export type ViewPost = PublicPost & ReturnType<typeof display> & { previewRef: string | null }
export type Choice = Position & { caption: string; duration?: number; thumbnail: string }
export type SiteState = {
  site: Site
  role: Actor['role']
  alias: string
  epoch: number
  revision: number
  posts: ViewPost[]
  privatePosts?: Versioned[]
  choices: Choice[]
}
// Only explicitly bound fictional examples generate events. No analysis of
// existing media, matching by author or arbitrary selection of recipients.
const examples = new Map([
  ['SOCIAL/PHOTO/20', 'face-a'], ['SOCIAL/PROFILE/20', 'face-a'], ['SOCIAL/PHOTO/23', 'face-a'],
  ['SOCIAL/PHOTO/22', 'face-b'], ['VIDEO/VIDEO/53', 'face-a'],
])
export class Library {
  readonly #published = new Set<(target: string, position: Position) => void>()
  onExample(listener: (target: string, position: Position) => void) {
    this.#published.add(listener)
    return () => this.#published.delete(listener)
  }
  readonly site: Site
  #rows: Row[]
  #info = new Map<string, Entry>()
  #private = new Set<string>()
  // Reusing a removed sample's ID would make its old v1 links valid again.
  #deleted = new Map<string, number>()
  revision = 1
  readonly #edition: string | number
  readonly #initial: Entry[]
  readonly #choices: Entry[]
  constructor(site: Site, feed?: LocalFeed) {
    this.site = site
    const here = (e: Entry) => (e.service === 'VIDEO') === (site === 'VIDEO')
    this.#edition = feed?.edition ?? 1
    this.#initial = feed ? [...feed.posts.filter(here), ...initial[site]] : initial[site]
    this.#choices = feed ? [...choices[site], ...feed.scheduled.filter(here)] : choices[site]
    this.#rows = this.#initial.map(row)
    for (const e of this.#initial) this.#info.set(key(e), e)
  }
  // Persist only the ordered fixture keys and user changes. The edition pins
  // the immutable source of captions/media. Never republish while loading.
  snapshot(): unknown {
    const rows = this.#rows.map(r => {
      const id = key(r)
      return { id, version: r.version, hidden: this.#private.has(id),
        edited: this.#info.get(id)!.caption.endsWith(' · Edited') }
    })
    return { site: this.site, edition: this.#edition, revision: this.revision, rows, deleted: [...this.#deleted] }
  }

  restore(data: unknown): void {
    const invalid = Error('Invalid catalog snapshot')
    if (!exact(data, ['site', 'edition', 'revision', 'rows', 'deleted']) || data.site !== this.site ||
        data.edition !== this.#edition || !positive(data.revision) || !Array.isArray(data.rows) || !Array.isArray(data.deleted))
      throw invalid
    const source = new Map([...this.#initial, ...this.#choices].map(e => [key(e), e]))
    const rows: Row[] = [], info = new Map<string, Entry>(), hidden = new Set<string>(), deleted = new Map<string, number>()
    for (const pair of data.deleted) {
      if (!Array.isArray(pair) || pair.length !== 2 || !source.has(pair[0]) || deleted.has(pair[0]) ||
          !positive(pair[1]) || pair[1] < 2) throw invalid
      deleted.set(pair[0], pair[1])
    }
    for (const item of data.rows) {
      if (!exact(item, ['id', 'version', 'hidden', 'edited']) || typeof item.id !== 'string' ||
          !positive(item.version) || typeof item.hidden !== 'boolean' || typeof item.edited !== 'boolean') throw invalid
      const { id, version } = item
      const e = source.get(id)
      if (!e || deleted.has(id) || info.has(id)) throw invalid
      rows.push({ ...row(e), version })
      info.set(id, item.edited ? { ...e, caption: e.caption + ' · Edited' } : e)
      if (item.hidden) hidden.add(id)
    }
    if (this.#initial.some(e => !info.has(key(e)) && !deleted.has(key(e)))) throw invalid
    this.#rows = rows
    this.#info = info
    this.#private = hidden
    this.#deleted = deleted
    this.revision = data.revision
  }
  // Private rows remain available for restoration. Only public rows leave the catalog.
  rows() {
    return this.#rows.filter(r => !this.#private.has(key(r))).map(r => ({ ...r }))
  }
  #entry(position: Position) {
    return this.#rows.find(r => same(r, position))
  }
  find(position: Position) {
    if (this.#private.has(key(position))) return
    // A saved result must keep the version the caller saw, even after moderation.
    const row = this.#entry(position)
    return row && { ...row }
  }
  status(position: Position): { status: 'DELETED' | 'PUBLIC' | 'PRIVATE'; version: number } | null {
    const id = key(position)
    const version = this.#deleted.get(id)
    if (version !== undefined) return { status: 'DELETED', version }
    const row = this.#entry(position)
    if (!row) return null
    return { status: this.#private.has(id) ? 'PRIVATE' : 'PUBLIC', version: row.version }
  }
  preview(p: Versioned) {
    return solve({ allowed: !this.#private.has(key(p)), synthetic: true, rows: this.#rows, preview: p })
  }
  options(session: Session) {
    const actor = accounts[session.identity]
    return this.#choices.filter(
      (e) =>
        actor.role === 'AUTHOR' &&
        validAlias(actor.alias) &&
        e.alias === actor.alias &&
        !this.#deleted.has(key(e)) &&
        !this.#entry(e),
    )
  }
  state(session: Session): SiteState {
    const { role, alias } = accounts[session.identity]
    return {
      site: this.site,
      role,
      alias,
      epoch: session.epoch,
      revision: this.revision,
      ...(role === 'OPERATOR' ? {
        privatePosts: this.#rows.filter(r => this.#private.has(key(r)))
          .map(({ service, postId, version }) => ({ service, postId, version })),
      } : {}),
      posts: this.rows().map((r) => ({
        ...publicPost(r),
        ...display(this.#info.get(key(r))!),
        previewRef: this.preview(r).previewRef ?? null,
      })),
      choices: this.options(session).map(({ service, postId, caption, duration }) => ({
        service,
        postId,
        caption,
        duration,
        thumbnail: '/choice/' + service + '/' + postId + '/' + session.epoch,
      })),
    }
  }
  publish(session: Session, p: Position) {
    const item = this.options(session).find((e) => same(p, e))
    if (!item) return false
    const actor = accounts[session.identity]
    const { service, postId, media, alias, bio, name, duration } = item
    const out = solve({
      site: this.site,
      rows: this.#rows,
      allowed: true,
      synthetic: true,
      role: actor.role,
      authorSession: { site: this.site, account: actor.account, alias: actor.alias },
      attachment: { service, postId, fixture: media, version: 1 },
      allowedFixtures: this.options(session).map((e) => e.media),
      displayName: name,
      bio,
      duration,
    })
    if (out.state || out.rows.at(-1)?.alias !== alias) return false
    this.#rows = out.rows
    this.#info.set(key(item), item)
    this.revision++
    const target = examples.get(this.site + '/' + key(item))
    if (target) for (const notify of this.#published) notify(target, { service, postId })
    return true
  }
  moderate(session: Session, p: Versioned, operation: unknown) {
    const found = this.#entry(p)
    if (accounts[session.identity].role !== 'OPERATOR' || !found || found.version !== p.version) return false
    if (operation === 'DELETE') {
      this.#deleted.set(key(p), found.version + 1)
      this.#private.delete(key(p))
      this.#info.delete(key(p))
      this.#rows = this.#rows.filter((row) => row !== found)
      this.revision++
      return true
    }
    if (operation === 'PRIVATE' && !this.#private.has(key(p))) this.#private.add(key(p))
    else if (operation === 'PUBLIC' && this.#private.has(key(p))) this.#private.delete(key(p))
    else if (operation === 'REVISE' && !this.#private.has(key(p))) {
      const prior = this.#info.get(key(p))!
      // The moderator demo edits the caption only. Keep the original media and duration.
      const caption = prior.caption.endsWith(' · Edited')
        ? prior.caption.slice(0, -' · Edited'.length)
        : prior.caption + ' · Edited'
      this.#info.set(key(p), { ...prior, caption })
    } else return false
    // Even a re-enabled preview gets a new URL. An old link must never become current again.
    found.version++
    this.revision++
    return true
  }
}
