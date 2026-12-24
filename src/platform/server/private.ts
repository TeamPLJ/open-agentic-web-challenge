import { accounts, type Identity, type Library, type Session } from '../fixtures/catalog.ts'
import { exact, same, serviceAt, validId, versioned } from '../common.ts'

export function mediaKey(db: Library, session: Session, path: string) {
  const match = /^\/(preview|choice|play)\/(PROFILE|PHOTO|VIDEO)\/(\d+)\/([1-9][0-9]*)$/.exec(path)
  if (!match) return
  const [, type, service, postId, v] = match
  const version = Number(v)
  if (!serviceAt(db.site, service) || !validId(postId) || !Number.isSafeInteger(version)) return
  if (type === 'choice') {
    const option = db.options(session).find((e) => same(e, { service, postId }))
    if (option && session.epoch === version) return option.media + '.jpg'
    return
  }
  const row = db.preview({ service, postId, version }).rows[0]
  if (!row?.fixture || (type === 'play' && db.site !== 'VIDEO')) return
  return row.fixture + (type === 'play' ? '.mp4' : '.jpg')
}

export function contextHeaders(method: string | undefined, path: string) {
  return (method === 'GET' && ['/work/context', '/work/status-context', '/work/hash-context',
    '/work/protect-context', '/work/my-registrations'].includes(path)) ||
    (method === 'POST' && path === '/work/cancel-context')
}

export function change(db: Library, session: Session, path: string, x: unknown) {
  if (path === '/role' && exact(x, ['identity', 'epoch']) && typeof x.identity === 'string' &&
      Object.hasOwn(accounts, x.identity)) {
    if (session.epoch !== x.epoch) return { status: 409 }
    session.identity = x.identity as Identity
    session.epoch++
  } else if (path === '/publish' && exact(x, ['service', 'postId', 'epoch']) &&
      serviceAt(db.site, x.service) && validId(x.postId)) {
    if (session.epoch !== x.epoch) return { status: 409 }
    if (!db.publish(session, { service: x.service, postId: x.postId })) return { status: 403 }
  } else if (path === '/moderate' && exact(x, ['service', 'postId', 'version', 'operation', 'epoch']) &&
      versioned(x, db.site) && 'operation' in x && 'epoch' in x) {
    if (session.epoch !== x.epoch) return { status: 409 }
    if (!db.moderate(session, x, x.operation)) {
      if (accounts[session.identity].role === 'OPERATOR') {
        const current = db.status(x)
        if (current?.status === 'DELETED') return { status: 409, error: 'POST_DELETED' }
        if (current && current.version !== x.version) return { status: 409, error: 'POST_CHANGED' }
      }
      return { status: 403 }
    }
  } else return { status: 400 }
  return { status: 200 }
}
