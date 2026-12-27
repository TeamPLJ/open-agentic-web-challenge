// Each local server mounts all signed-in paths below a port-specific cookie path.
// The public manifest, network definitions and MCP never use this helper.
export const localPath = (path) => (location.protocol === 'https:' ? '/private' : '/local/' + (location.port || '80')) + path

export async function continueSession() {
  const response = await fetch(localPath('/continue'), {
    method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
  })
  if (response.status !== 204) throw Error('Login unavailable')
}

async function openSession() {
  const response = await fetch(localPath('/session'), {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
  })
  if (response.status === 401) return null
  if (response.status === 410) return false
  const end = Number(response.headers.get('X-Demo-End'))
  if (end) document.body.dataset.demoEnd = String(end)
  const group = response.headers.get('X-Local-Stream')
  if (response.status !== 204 || !group) throw Error('No local session')
  return group
}

// The browser uses an origin-wide worker to share a single invalidation stream.
// No identity, permission, application data or mutable server action is sent via the worker.
export function watchSession() {
  let closed = false,
    source,
    changes,
    worker
  const channel = new EventTarget()
  channel.close = () => {
    if (closed) return
    closed = true
    changes?.close()
    source?.close()
    if (worker) {
      worker.port.postMessage('leave')
      worker.port.close()
      worker = null
    }
  }
  const lost = () => {
    if (closed) return
    channel.close()
    channel.onerror?.()
  }
  function dispatch(type, data) {
    if (closed) return
    if (type === 'message') channel.onmessage?.(new MessageEvent('message', { data }))
    else if (type === 'registrations-changed') channel.dispatchEvent(new Event('registrations-changed'))
    else lost()
  }
  function direct() {
    if (closed || source) return
    source = new EventSource(localPath('/events'))
    source.onmessage = (e) => dispatch('message', e.data)
    source.addEventListener('registrations-changed', () => dispatch('registrations-changed'))
    source.onerror = lost
  }
  async function start() {
    // Two first visits must not create competing sessions before the first response arrives.
    const group = await (navigator.locks?.request
      ? navigator.locks.request('local-session', openSession)
      : openSession())
    if (closed) return
    if (!group) {
      channel.dispatchEvent(new Event(group === null ? 'login' : 'ended'))
      return
    }
    // The session cookie may have been cleared while other tabs stayed open.
    // Retire their controls instead of attaching to a worker from the previous login.
    if (globalThis.BroadcastChannel) {
      changes = new BroadcastChannel('local-login-change')
      changes.onmessage = ({ data }) => {
        if (data !== group) lost()
      }
      changes.postMessage(group)
    }
    if (!globalThis.SharedWorker) return direct()
    try {
      worker = new SharedWorker('/watch.mjs', 'local-change-stream-' + group)
    } catch {
      return direct()
    }
    let live = false
    worker.onerror = (event) => {
      event.preventDefault()
      if (live) return lost()
      worker?.port.close()
      worker = null
      direct()
    }
    worker.port.onmessageerror = lost
    worker.port.onmessage = ({ data }) => {
      live = true
      dispatch(data.type, data.data)
    }
  }
  start().catch(lost)
  return channel
}
