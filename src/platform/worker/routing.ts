import { Buffer } from 'node:buffer'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Env } from './transport.ts'

const spaceCookie = '__Secure-plj-space='
const loginCookie = '__Secure-plj='
const attributes = '; Path=/private/; HttpOnly; Secure; SameSite=Strict'
export const createHeader = 'X-PLJ-Create'
export const defaultEnd = '2027-01-19T01:00:00Z'

export function endAt(env: Env) {
  const value = env.DEMO_END_AT ?? defaultEnd
  const end = Date.parse(value)
  if (!value.endsWith('Z') || !Number.isSafeInteger(end)) throw Error('Invalid DEMO_END_AT')
  return end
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

// Keep the existing 32-byte scope. The 96-bit address alone grants nothing.
// The DO additionally checks issuance, consent and login epoch in memory.
export function issueScope(env: Env, id: string, expires: number) {
  const payload = randomBytes(20)
  Buffer.from(id, 'base64url').copy(payload)
  payload.writeUIntBE(expires, 12, 6)
  const tag = mac(env, 'compare', payload.toString('base64url')).subarray(0, 12)
  return 'cmp_' + Buffer.concat([payload, tag]).toString('base64url')
}

export type Access = { id: string; create?: boolean; login?: string; compareUntil?: number }
export function address(request: Request, env: Env, path: string): Access | number {
  if (Date.now() >= endAt(env)) return 410
  const headers = request.headers
  if (path.startsWith('/compare/')) {
    const raw = headers.get('x-compare-scope')!.slice(4)
    const value = Buffer.from(raw, 'base64url')
    if (value.length !== 32 || value.toString('base64url') !== raw) return 403
    const tag = mac(env, 'compare', value.subarray(0, 20).toString('base64url')).subarray(0, 12)
    const compareUntil = value.readUIntBE(12, 6)
    if (!timingSafeEqual(tag, value.subarray(20)) || compareUntil <= Date.now()) return 403
    return { id: value.subarray(0, 12).toString('base64url'), compareUntil }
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
