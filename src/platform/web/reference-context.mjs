import { demoAccounts } from './view.mjs'
import { localPath } from './session.mjs'

// One authenticated opener, one purpose and at most one write for this snapshot.
export async function prepareReference({ id, site, purpose, account, session }, port, current) {
  const first = current()
  const path = purpose === 'HASH' ? '/work/hash' : '/work/protect'
  const control = new AbortController()
  const options = { credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: control.signal }
  const timer = setTimeout(close, 14000)
  function close() {
    clearTimeout(timer)
    window.removeEventListener('pagehide', close)
    control.abort()
    port.close()
  }
  function fail() {
    port.postMessage({ id, type: 'expired' })
    close()
  }
  function valid() {
    const view = current()
    return !control.signal.aborted && first?.role === 'VIEWER' && view?.role === 'VIEWER' &&
      view.epoch === first.epoch && view.alias === first.alias &&
      demoAccounts.some(a => a.role === 'VIEWER' && a.alias === view.alias && a.account === account)
  }
  window.addEventListener('pagehide', close, { once: true })
  port.onmessageerror = close
  port.onmessage = close
  try {
    if (!valid()) throw Error()
    const response = await fetch(localPath(path + '-context'), options)
    const tag = response.headers.get('ETag')
    const context = await response.json()
    if (!valid() || response.status !== 200 || !tag || !session || !account ||
        response.headers.get('X-Local-Session') !== session || response.headers.get('X-Local-Account') !== account ||
        context.site !== site || context.purpose !== purpose || context.account !== account ||
        !Array.isArray(context.rows)) throw Error()
    port.onmessage = async ({ data }) => {
      port.onmessage = close
      if (data === 'close') return close()
      try {
        const body = data?.body
        if (!valid() || data?.id !== id || Object.keys(data).length !== 2 || !body ||
            Object.keys(body).length !== 3 || body.kind !== purpose || typeof body.requestId !== 'string' ||
            !/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(body.requestId) || body.requestId.startsWith('RQ_') ||
            !context.rows.some(r => r.ref === body.ref && Date.now() < Date.parse(r.expiresAt))) throw Error()
        const result = await fetch(localPath(path), { ...options, method: 'POST',
          headers: { 'Content-Type': 'application/json', 'If-Match': tag }, body: JSON.stringify(body) })
        const value = await result.json()
        if (!valid() || result.status !== 200) throw Error()
        port.postMessage({ id, type: 'result', value })
        close()
      } catch { fail() }
    }
    port.postMessage({ id, type: 'context', value: { ...context, tag, session } })
  } catch { fail() }
}
