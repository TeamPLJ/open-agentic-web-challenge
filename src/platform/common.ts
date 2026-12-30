export type Site = 'SOCIAL' | 'VIDEO'
export type Service = 'PROFILE' | 'PHOTO' | 'VIDEO'
export type Position = { service: Service; postId: string }
export type Versioned = Position & { version: number }
export type PublicPost = Versioned & { alias?: string; displayName?: string; bio?: string; duration?: number; caption?: string; tag?: string }
export type Row = PublicPost & { author?: string; fixture?: string }
export type Obj = Record<string, unknown>
export function record(x: unknown): x is Obj {
  return !!x && typeof x === 'object' && !Array.isArray(x)
}
export function exact(x: unknown, keys: readonly string[]): x is Obj {
  return record(x) && Object.keys(x).length === keys.length && keys.every((k) => Object.hasOwn(x, k))
}
export function text(x: unknown, max = 160): x is string {
  return typeof x === 'string' && x.trim().length > 0 && x.length <= max
}
export function positive(x: unknown): x is number {
  return Number.isSafeInteger(x) && Number(x) > 0
}
export function validSite(x: unknown): x is Site {
  return x === 'SOCIAL' || x === 'VIDEO'
}
export function validRegistration(value: unknown): value is string {
  return typeof value === 'string' && /^Z[A-Z0-9]{1,32}$/.test(value)
}
export function serviceAt(site: unknown, service: unknown): service is Service {
  return site === 'SOCIAL'
    ? service === 'PROFILE' || service === 'PHOTO'
    : site === 'VIDEO' && service === 'VIDEO'
}
export function validId(id: unknown): id is string {
  return typeof id === 'string' && /^(?:0|[1-9][0-9]{0,17})$/.test(id)
}
export function validAlias(s: unknown): s is string {
  return typeof s === 'string' && /^[a-zA-Z0-9_.]{1,30}$/.test(s)
}
export function versioned(r: unknown, site?: Site): r is Versioned {
  return (
    record(r) &&
    serviceAt(site ?? (r.service === 'VIDEO' ? 'VIDEO' : 'SOCIAL'), r.service) &&
    validId(r.postId) &&
    positive(r.version)
  )
}
export function same(a: Position, b: Position) {
  return a.service === b.service && a.postId === b.postId
}
export function key(p: Position) {
  return p.service + '/' + p.postId
}
export function publicPost(row: Row): PublicPost {
  const { service, postId, version, alias, bio, displayName, duration } = row
  const out: PublicPost = { service, postId, version }
  if (service !== 'PROFILE' && text(row.caption, 300) && text(row.tag, 50)) {
    out.caption = row.caption
    out.tag = row.tag
  }
  if (validAlias(alias)) out.alias = alias
  if (text(displayName, 64)) out.displayName = displayName
  if (text(bio, 300)) out.bio = bio
  if (service === 'VIDEO' && positive(duration)) out.duration = duration
  return out
}
