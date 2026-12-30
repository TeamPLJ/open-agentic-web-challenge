import { compatible } from './write-version.mjs'
import { protection } from './protection.mjs'
import { prepareReference } from './reference-context.mjs'
import { checkView, demoAccounts } from './view.mjs'
import { localPath, watchDesk } from './session.mjs'
import { deskOrigin } from './desk-origin.mjs'

// Only the opener at the configured origin may request a single logical preview.
// The local session label is not a cookie. It changes with the login or role.
export function watchDrafts(read, stream, onChange) {
  const site = document.body.dataset.site
  const connection = watchDesk(deskOrigin, site, read, stream, demoAccounts, onChange)
  const current = () => connection.allowed() ? read() : undefined
  const pending = new Map()
  const seen = new Set()
  const valid = (state, entry) => state?.role === 'VIEWER' && state.epoch === entry.epoch &&
    state.alias === entry.alias && state.posts.some(p => p.service === entry.service &&
      p.postId === entry.postId && p.version === entry.version && p.previewRef === entry.previewRef)
  function invalidate(state) {
    connection.update(state)
    for (const [id, item] of pending) {
      if (valid(state, item)) continue
      item.port.postMessage({ type: 'expired', id })
      item.port.close()
      pending.delete(id)
    }
  }
  window.addEventListener('pagehide', () => invalidate())
  window.addEventListener('message', async event => {
    const x = compatible(event.data, deskOrigin.startsWith('https://'))
    if (!x || !connection.allowed()) return
    if (x?.type === 'protection' && deskOrigin && window.opener && event.source === window.opener &&
        event.origin === deskOrigin && event.ports.length === 1 && x.site === site &&
        typeof x.id === 'string' && /^[a-f0-9-]{36}$/.test(x.id) && Object.keys(x).length === 6 &&
        !seen.has(x.id) && seen.size < 1024) {
      seen.add(x.id)
      return protection(x, event.ports[0], current)
    }
    if (x?.type === 'reference-context' && deskOrigin && window.opener && event.source === window.opener &&
        event.origin === deskOrigin && event.ports.length === 1 && x.site === site &&
        (x.purpose === 'PROTECT' || (site === 'SOCIAL' && x.purpose === 'HASH')) &&
        typeof x.id === 'string' && /^[a-f0-9-]{36}$/.test(x.id) && Object.keys(x).length === 6 &&
        !seen.has(x.id) && seen.size < 1024) {
      seen.add(x.id)
      return prepareReference(x, event.ports[0], current)
    }
    if (x?.type === 'report-status' && deskOrigin && window.opener && event.source === window.opener &&
        event.origin === deskOrigin && event.ports.length === 1 && x.site === site && typeof x.restored === 'boolean' &&
        typeof x.id === 'string' && /^[a-f0-9-]{36}$/.test(x.id) && Object.keys(x).length === 6 &&
        !seen.has(x.id) && seen.size < 1024) {
      seen.add(x.id)
      return checkReport(x, event.ports[0], current)
    }
    if (!deskOrigin || !window.opener || event.source !== window.opener || event.origin !== deskOrigin ||
        event.ports.length !== 1 || !x || !['report-preview', 'report-number'].includes(x.type) || x.site !== site ||
        Object.keys(x).length !== (x.type === 'report-number' ? 8 : 6) || typeof x.id !== 'string' || !/^[a-f0-9-]{36}$/.test(x.id) ||
        seen.has(x.id) || seen.size >= 1024 || !Number.isSafeInteger(x.version) || x.version < 1 ||
        typeof x.postId !== 'string' || !/^(0|[1-9]\d{0,17})$/.test(x.postId) ||
        (site === 'SOCIAL' ? !['PHOTO', 'PROFILE'].includes(x.service) : x.service !== 'VIDEO')) return
    const { id, service, postId, version } = x
    const port = event.ports[0]
    seen.add(id)
    if (x.type === 'report-number') return prepareReport(x, port, current)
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
      const space = Number(response.headers.get('X-Local-Space'))
      const session = response.headers.get('X-Local-Session')
      const account = response.headers.get('X-Local-Account')
      const previewRef = '/preview/' + service + '/' + postId + '/' + version
      const item = { port, service, postId, version, previewRef, epoch, alias }
      if (!Number.isSafeInteger(space) || space < 1 || !session || !account || !valid(view, item) || !valid(data, item) || !valid(current(), item) ||
          controller.signal.aborted) throw Error()
      pending.set(id, item)
      port.postMessage({ id, type: 'preview', site, service, postId, version, previewRef, account, session, space })
    } catch {
      port.postMessage({ type: 'expired', id })
      port.close()
    }
  })
  return { invalidate, allowed: connection.allowed, returnToDesk: connection.returnToDesk,
    keepOpen: connection.keepOpen, returnFailure: connection.returnFailure }
}

// One channel per target and ticket. Only the approved four fields go to P08.
function prepareReport(x, port, current) {
  const { id, site, service, postId, version, account, session } = x
  const controller = new AbortController()
  const { signal } = controller
  const close = () => {
    if (signal.aborted) return
    clearTimeout(timeout)
    controller.abort()
    window.removeEventListener('pagehide', close)
    port.close()
  }
  const timeout = setTimeout(close, 135000)
  window.addEventListener('pagehide', close, { once: true })
  port.onmessageerror = close
  const reply = (type, value) => port.postMessage({ id, type, value })
  const fail = () => { reply('expired', null); close() }
  const post = view => view?.posts.find(p => p.service === service && p.postId === postId && p.version === version)
  const matches = view => view?.role === 'VIEWER' && view.epoch === epoch && view.alias === alias && post(view)
  let tag, ticket, epoch, alias
  let stage = 'busy'
  async function fetchLocal(path, data) {
    const response = await fetch(localPath('/work/' + path), {
      credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      ...(data && { method: 'POST', headers: { 'Content-Type': 'application/json', 'If-Match': tag },
        body: JSON.stringify(data) })
    })
    if (response.status !== 200) throw Error()
    return response
  }
  async function check() {
    const response = await fetchLocal('context')
    const view = checkView(await response.json(), site, false)
    const owner = demoAccounts.find(a => a.role === 'VIEWER' && a.alias === view.alias)
    const latest = post(view)?.reportTag
    if (!response.headers.get("ETag") || signal.aborted || !owner || owner.account !== account || !latest || (tag && latest !== tag) ||
        response.headers.get('X-Local-Account') !== account || response.headers.get('X-Local-Session') !== session ||
        !matches(view) || !matches(current())) throw Error()
    tag = latest
  }
  port.onmessage = async ({ data }) => {
    if (data === 'close') return close()
    try {
      if (data?.id !== id) throw Error()
      if (stage === 'prepared' && data.type === 'issue' && matches(current())) {
        stage = 'busy'
        ticket = await (await fetchLocal('report-number', {})).json()
        if (!matches(current()) || signal.aborted) throw Error()
        stage = 'issued'
        return reply('number', ticket)
      }
      if (!ticket || Date.now() >= ticket.expiresAt) throw Error()
      // A neighbouring post can briefly suspend the viewer while /state reloads.
      // P08 still verifies this post's own tag after reading the complete body.
      if (!current()) {
        const until = performance.now() + 1500
        while (!current() && !signal.aborted && performance.now() < until)
          await new Promise(resolve => setTimeout(resolve, 25))
      }
      if (signal.aborted || !matches(current()) || Date.now() >= ticket.expiresAt) throw Error()
      if (stage === 'issued' && data.requestId === ticket.requestId && Object.keys(data).length === 2) {
        stage = 'busy'
        await check()
        if (Date.now() >= ticket.expiresAt) throw Error()
        stage = 'ready'
        return reply('ready', true)
      }
      const b = data.body
      if (stage !== 'ready' || !b || b.requestId !== ticket.requestId || b.postId !== postId ||
          Object.keys(b).length !== 4 || typeof b.category !== 'string' || typeof b.formId !== 'string') throw Error()
      stage = 'sent'
      const response = await fetchLocal('report', b)
      reply('result', await response.json())
      close()
    } catch { fail() }
  }
  void (async () => {
    const view = current()
    epoch = view.epoch
    alias = view.alias
    await check()
    stage = 'prepared'
    reply('prepared', true)
  })().catch(fail)
}

// Read-only. A file can never select the general endpoint or turn this into a write.
async function checkReport({id, site, account, session, restored}, port, current) {
  const controller = new AbortController()
  const signal = controller.signal
  const timer = setTimeout(close, 12000)
  function close() {
    clearTimeout(timer)
    controller.abort()
    port.close()
    window.removeEventListener('pagehide', close)
  }
  const fail = () => { port.postMessage({id, type: 'expired'}); close() }
  const options = { cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal }
  window.addEventListener('pagehide', close, { once: true })
  port.onmessage = close
  port.onmessageerror = close
  try {
    const response = await fetch(localPath('/work/status-context'), options)
    const tag = response.headers.get('ETag')
    const info = await response.json()
    const owner = demoAccounts.find(a => a.alias === info.alias && a.role === 'VIEWER')
    const valid = () => !signal.aborted && current()?.role === 'VIEWER' &&
      current().epoch === info.epoch && current().alias === info.alias
    if (!response.ok || !tag || !valid() || info.site !== site || info.role !== 'VIEWER' ||
        !owner || owner.account !== account || response.headers.get('X-Local-Account') !== account ||
        response.headers.get('X-Local-Session') !== session) throw Error()
    port.onmessage = async ({data}) => {
      port.onmessage = close
      try {
        if (!valid() || data?.id !== id || Object.keys(data).length !== 2 ||
            typeof data.requestId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(data.requestId)) throw Error()
        const result = await fetch(localPath(restored ? '/work/restore-status' : '/work/status'), {
          ...options, method: 'POST', headers: { 'Content-Type': 'application/json', 'If-Match': tag },
          body: JSON.stringify({ requestId: data.requestId })
        })
        const value = await result.json()
        if (!result.ok || !valid()) throw Error()
        port.postMessage({ id, type: 'status', value })
        close()
      } catch { fail() }
    }
    port.postMessage({ id, type: 'ready' })
  } catch { fail() }
}
