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
  return { group, websocket: response.headers.get("X-Demo-Events") === "websocket" }
}

// Only a dedicated, opener-bound page can exchange one viewer confirmation.
// A new document, role, window or request always needs a new desk click.
export function watchDesk(deskOrigin, site, current, stream, accounts, onChange = () => {}) {
  const opener = window.opener
  const dedicated = location.hash === '#connect'
  let nonce, epoch, alias, port, timer, expires, connected = false
  const control = new AbortController()
  const here = () => dedicated && location.hash === '#connect' && location.pathname === '/' &&
    !location.search && !!opener && !opener.closed && opener === window.opener && !control.signal.aborted
  const matches = state => here() && state?.role === 'VIEWER' && state.site === site &&
    state.epoch === epoch && state.alias === alias
  // The old standalone HTTP harness has no connection flow. A linked
  // HTTPS desk must complete this handshake, even after popup navigation.
  const allowed = () => (!dedicated && !deskOrigin.startsWith('https://')) || (connected && Date.now() < expires && matches(current()))
  function end() {
    clearTimeout(timer)
    control.abort()
    port?.postMessage({ type: 'demo-ended' })
    port?.close()
    port = undefined
    connected = false
    onChange()
  }
  function update(state) {
    if (!dedicated || !deskOrigin) return
    if (nonce) {
      if (!matches(state)) end()
      return
    }
    if (!here() || state?.site !== site || state.role !== 'VIEWER') return
    nonce = crypto.randomUUID()
    epoch = state.epoch
    alias = state.alias
    timer = setTimeout(end, 60000)
    opener.postMessage({ type: 'demo-ready', site, nonce, epoch }, deskOrigin)
  }
  async function connect(event) {
    const x = event.data
    if (!here() || !deskOrigin || !nonce || port || event.source !== opener || event.origin !== deskOrigin ||
        event.ports.length !== 1 || x?.type !== 'demo-connect' || x.nonce !== nonce || x.epoch !== epoch ||
        x.site !== site || Object.keys(x).length !== 7 || typeof x.id !== 'string' || !/^[a-f0-9-]{36}$/.test(x.id) ||
        typeof x.photo !== 'boolean' || (x.purpose !== 'lookup' && (x.purpose !== 'login' || x.photo))) return
    port = event.ports[0]
    port.onmessage = port.onmessageerror = end
    port.addEventListener('close', end)
    const account = accounts.find(a => a.alias === alias && a.role === 'VIEWER')?.account
    const group = stream()
    const session = group + '.' + epoch
    let space
    const valid = () => matches(current()) && account && group && group === stream()
    async function read(path) {
      if (!valid()) throw Error()
      const response = await fetch(localPath(path), {
        cache: 'no-store', credentials: 'same-origin', redirect: 'error',
        signal: AbortSignal.any([control.signal, AbortSignal.timeout(5000)]),
        ...(path !== '/work/status-context' && { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ epoch, consented: true }) }),
      })
      const value = await response.json()
      const label = response.headers.get('X-Local-Space')
      if (!valid() || response.status !== 200 || response.redirected ||
          response.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
          !/^[1-9]\d*$/.test(label) || !Number.isSafeInteger(Number(label)) || (space && Number(label) !== space) ||
          response.headers.get('X-Local-Account') !== account || response.headers.get('X-Local-Session') !== session)
        throw Error()
      space = Number(label)
      return value
    }
    const token = (value, pattern, field) => Object.keys(value).length === 2 &&
      typeof value[field] === 'string' && pattern.test(value[field]) &&
      Number.isSafeInteger(value.expiresAt) && value.expiresAt > Date.now()
    try {
      let view = null, photo = null
      if (x.purpose === 'lookup') {
        view = await read('/demo-view')
        if (!token(view, /^view_[A-Za-z0-9_-]{43}$/, 'view')) throw Error()
        if (x.photo) {
          // Reserve the separate comparison request only after a valid public grant.
          await new Promise((resolve, reject) => {
            control.signal.addEventListener('abort', () => reject(Error()), { once: true })
            port.onmessage = ({data, ports}) => {
              port.onmessage = end
              if (ports.length || data?.type !== 'demo-photo' || data.id !== x.id || Object.keys(data).length !== 2)
                return end()
              resolve()
            }
            port.postMessage({ type: 'demo-photo-ready', id: x.id })
          })
          if (view.expiresAt <= Date.now()) throw Error()
          photo = await read('/compare-scope')
          if (!token(photo, /^cmp_[A-Za-z0-9_-]{43}$/, 'scope')) throw Error()
        }
      } else {
        const info = await read('/work/status-context')
        if (Object.keys(info).length !== 4 || info.role !== 'VIEWER' || info.epoch !== epoch ||
            info.alias !== alias || info.site !== site) throw Error()
      }
      expires = view?.expiresAt ?? Date.now() + 300000
      if (!valid() || expires <= Date.now()) throw Error()
      clearTimeout(timer)
      timer = setTimeout(end, Math.min(2147483647, expires - Date.now()))
      connected = true
      port.postMessage({ type: 'demo-connected', id: x.id, site, nonce, epoch, purpose: x.purpose,
        account, session, space, view, photo })
      onChange()
    } catch { end() }
  }
  if (dedicated) {
    window.addEventListener('message', connect, { signal: control.signal })
    window.addEventListener('hashchange', end, { signal: control.signal })
    window.addEventListener('pagehide', end, { signal: control.signal })
  }
  function returnToDesk() {
    if (!dedicated || !connected || !allowed()) return false
    try { opener.focus(); return true } catch { return false }
  }
  return { update, allowed, returnToDesk }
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
    const opened = await (navigator.locks?.request
      ? navigator.locks.request('local-session', openSession)
      : openSession())
    if (closed) return
    if (!opened) {
      channel.dispatchEvent(new Event(opened === null ? 'login' : 'ended'))
      return
    }
    const { group, websocket } = opened
    channel.group = group
    // The session cookie may have been cleared while other tabs stayed open.
    // Retire their controls instead of attaching to a worker from the previous login.
    if (globalThis.BroadcastChannel) {
      changes = new BroadcastChannel('local-login-change')
      changes.onmessage = ({ data }) => {
        if (data !== group) lost()
      }
      changes.postMessage(group)
    }
    if (websocket) {
      if (location.protocol !== 'https:') return lost()
      channel.websocket = true
      source = new WebSocket('wss://' + location.host + localPath('/events'))
      source.onmessage = ({ data }) => {
        try {
          const frame = JSON.parse(data)
          if (frame?.type === 'registrations-changed' && Object.keys(frame).length === 1)
            dispatch('registrations-changed')
          else dispatch('message', data)
        } catch { lost() }
      }
      source.onerror = lost
      source.onclose = ({ code }) => {
        if (closed) return
        if (code !== 4001) return lost()
        // Same login, different role. Re-open and wait for a fresh version
        // before displaying any actions. A reset or logout never retries.
        channel.close()
        channel.dispatchEvent(new Event('role-change'))
      }
      return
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
