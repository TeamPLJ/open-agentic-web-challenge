import { Buffer } from 'node:buffer'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { digest } from '../compare/manifest.ts'
import type { Env } from './transport.ts'

const spaceCookie = '__Secure-plj-space='
const loginCookie = '__Secure-plj='
const attributes = '; Path=/private/; HttpOnly; Secure; SameSite=Strict'
export const createHeader = 'X-PLJ-Create'
export const defaultEnd = '2027-01-19T01:00:00Z'

export function parseEnd(value: string) {
  const end = Date.parse(value)
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value) ||
      !Number.isSafeInteger(end) || new Date(end).toISOString() !== value.replace(/(\d\d:\d\d:\d\d)Z$/, '$1.000Z'))
    throw Error('INVALID_DEMO_END_AT')
  return end
}

export function endAt(env: Env) {
  return parseEnd(env.DEMO_END_AT ?? defaultEnd)
}

// One random address per lifetime. Reset never assigns a second generation
// to an old address. Even a correctly signed lookup cannot create a space.
function mac(env: Env, purpose: string, data: string) {
  const key = env.SPACE_SECRET
  if (!key || Buffer.byteLength(key) < 32) throw Error('Missing SPACE_SECRET')
  return createHmac('sha256', key).update(JSON.stringify([env.SITE, env.SITE_ORIGIN, purpose, data])).digest()
}

function signed(env: Env, purpose: string, payload: string) {
  return payload + '.' + mac(env, purpose, payload).toString('base64url')
}
function verified(env: Env, purpose: string, raw: string) {
  const payload = raw.slice(0, -44)
  return timingSafeEqual(Buffer.from(raw), Buffer.from(signed(env, purpose, payload)))
}

export function setSpace(headers: Headers, env: Env, id: string) {
  headers.append('Set-Cookie', spaceCookie + signed(env, 'space', id) + attributes +
    '; Expires=' + new Date(endAt(env)).toUTCString())
}
export function setLogin(headers: Headers, env: Env, id: string, expires: number) {
  const login = signed(env, 'login/' + id, expires + '.' + randomBytes(24).toString('base64url'))
  headers.append('Set-Cookie', loginCookie + login + attributes)
  return login
}
export function clearCookies(headers: Headers, both: boolean) {
  for (const name of both ? [spaceCookie, loginCookie] : [loginCookie])
    headers.append('Set-Cookie', name + attributes + '; Max-Age=0')
}

// Compact routing proof. The address alone grants nothing. The DO also
// checks the digest against grants of the current login and role epoch.
export type Purpose = 'compare' | 'view' | 'report' | 'renew'
const prefix = { compare: 'cmp_', view: 'view_', report: 'case_', renew: 'renew_' }
export const reportPath = /^\/case-report\/(preview|number|ready|send|status|close)$/
export type Grant = { purpose: Purpose; hash: string; expires: number }
export function issueScope(env: Env, id: string, expires: number, purpose: Purpose) {
  // 12-byte address, 4-byte UTC deadline in seconds, 4 random bytes,
  // then a 12-byte MAC. Several tabs may share the same login deadline.
  const payload = randomBytes(20)
  Buffer.from(id, 'base64url').copy(payload)
  payload.writeUInt32BE(expires / 1000, 12)
  const tag = mac(env, purpose, payload.toString('base64url')).subarray(0, 12)
  return prefix[purpose] + Buffer.concat([payload, tag]).toString('base64url')
}

export type Access = { id: string; create?: boolean; login?: string; grant?: Grant }
export function address(request: Request, env: Env, path: string): Access | number {
  if (Date.now() >= endAt(env)) return 410
  const headers = request.headers
  if (path === '/mcp' || path.startsWith('/compare/') || reportPath.test(path)) {
    const purpose = path === '/compare/renew' ? 'renew' : path === '/mcp' ? 'view' : reportPath.test(path) ? 'report' : 'compare'
    const fields = { renew: 'x-photo-renewal', view: 'x-demo-view', report: 'x-case-link', compare: 'x-compare-scope' }
    const token = headers.get(fields[purpose]) ?? ''
    if (request.method !== 'POST' || headers.get('origin') !== env.DESK_ORIGIN ||
        headers.has('cookie') || headers.has('authorization') ||
        Object.values(fields).some(k => k !== fields[purpose] && headers.has(k)) ||
        !token.startsWith(prefix[purpose])) return 403
    const raw = token.slice(prefix[purpose].length)
    if (!/^[\w-]{43}$/.test(raw)) return 403
    const value = Buffer.from(raw, 'base64url')
    if (value.length !== 32 || value.toString('base64url') !== raw) return 403
    const tag = mac(env, purpose, value.subarray(0, 20).toString('base64url')).subarray(0, 12)
    const expires = value.readUInt32BE(12) * 1000
    if (!timingSafeEqual(tag, value.subarray(20)) || expires <= Date.now()) return 403
    return { id: value.subarray(0, 12).toString('base64url'), grant: { purpose, expires, hash: digest(token) } }
  }

  const pairs = headers.get('cookie')?.split(/;\s*/) ?? []
  const spaces = pairs.filter(v => v.startsWith(spaceCookie))
  const logins = pairs.filter(v => v.startsWith(loginCookie))
  if (spaces.length > 1 || logins.length > 1) return 403
  const open = request.method === 'POST' && path === '/private/session'
  const resume = request.method === 'POST' && path === '/private/continue'
  if (!spaces.length) {
    if (!open || logins.length) return 403
    if (!env.SPACE_SECRET || Buffer.byteLength(env.SPACE_SECRET) < 32) return 503
    return { id: randomBytes(12).toString('base64url'), create: true }
  }
  const space = spaces[0].slice(spaceCookie.length)
  if (!/^[\w-]{16}\.[\w-]{43}$/.test(space) || !verified(env, 'space', space)) return 403
  const id = space.slice(0, 16)
  const login = logins[0]?.slice(loginCookie.length)
  if (login !== undefined) {
    if (!/^\d{13}\.[\w-]{32}\.[\w-]{43}$/.test(login) || !verified(env, 'login/' + id, login)) return 401
    if (Number(login.slice(0, 13)) > Date.now()) return { id, login }
  }
  return resume ? { id } : 401
}
