import { checkView } from './view.mjs'
import { localPath } from './session.mjs'
import { deskOrigin } from './desk-origin.mjs'

// Only the opener at the configured origin may request a single logical preview.
// The local session label is not a cookie. It changes with the login or role.
export function watchDrafts(current) {
  const site = document.body.dataset.site
  const pending = new Map()
  const seen = new Set()
  const valid = (state, entry) => state?.role === 'VIEWER' && state.epoch === entry.epoch &&
    state.alias === entry.alias && state.posts.some(p => p.service === entry.service &&
      p.postId === entry.postId && p.version === entry.version && p.previewRef === entry.previewRef)
  function invalidate(state) {
    for (const [id, item] of pending) {
      if (valid(state, item)) continue
      item.port.postMessage({ type: 'expired', id })
      item.port.close()
      pending.delete(id)
    }
  }
  window.addEventListener('pagehide', () => invalidate())
  window.addEventListener('message', async event => {
    const x = event.data
    if (!deskOrigin || !window.opener || event.source !== window.opener || event.origin !== deskOrigin ||
        event.ports.length !== 1 || !x || x.type !== 'report-preview' || x.site !== site ||
        Object.keys(x).length !== 6 || typeof x.id !== 'string' || !/^[a-f0-9-]{36}$/.test(x.id) ||
        seen.has(x.id) || seen.size >= 1024 || !Number.isSafeInteger(x.version) || x.version < 1 ||
        typeof x.postId !== 'string' || !/^(0|[1-9]\d{0,17})$/.test(x.postId) ||
        (site === 'SOCIAL' ? !['PHOTO', 'PROFILE'].includes(x.service) : x.service !== 'VIDEO')) return
    const { id, service, postId, version } = x
    const port = event.ports[0]
    seen.add(id)
    const controller = new AbortController()
    port.onmessage = () => {
      controller.abort()
      pending.delete(id)
      port.close()
    }
    try {
      const view = current()
      if (!view || view.role !== 'VIEWER') throw Error()
      const response = await fetch(localPath('/work/context'), { cache: 'no-store', redirect: 'error',
        credentials: 'same-origin', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]) })
      if (!response.ok || !response.headers.get('ETag')) throw Error()
      const data = checkView(await response.json(), site, false)
      const { epoch, alias } = data
      const session = response.headers.get('X-Local-Session')
      const account = response.headers.get('X-Local-Account')
      const previewRef = '/preview/' + service + '/' + postId + '/' + version
      const item = { port, service, postId, version, previewRef, epoch, alias }
      if (!session || !account || !valid(view, item) || !valid(data, item) || !valid(current(), item) ||
          controller.signal.aborted) throw Error()
      pending.set(id, item)
      port.postMessage({ id, type: 'preview', site, service, postId, version, previewRef, account, session, space: 1 })
    } catch {
      port.postMessage({ type: 'expired', id })
      port.close()
    }
  })
  return invalidate
}
