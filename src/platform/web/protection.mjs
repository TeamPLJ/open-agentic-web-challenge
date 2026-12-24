import { demoAccounts } from './view.mjs'
import { localPath } from './session.mjs'

// The list never crosses the origin boundary. A choice contains identifiers only.
function choose(view, account, select, stop) {
  const modal = document.querySelector('#modal')
  if (modal.open) throw Error()
  const make = (name, text) => {
    const node = document.createElement(name)
    node.textContent = text
    return node
  }
  const title = make('h2', 'My demo registrations')
  title.id = 'dialog-title'
  const box = make('div', '')
  box.className = 'report-status'
  modal.replaceChildren(title, box)
  box.append(make('p', account + ' · ' + (view.rows.length ? 'Choose one registration to share with the desk.' : 'No registrations found.')))
  for (const row of view.rows) {
    const { registration, requestId, receiptId, cancelRequestId, reason, enabled, pending } = row
    const rowView = make('details', '')
    rowView.append(make('summary', registration + ' · ' + (pending ? 'Checking cancellation' : enabled ? 'Active' : 'Ended')))
    const choice = { registration, requestId, receiptId, ...(cancelRequestId && { cancelRequestId }),
      ...(enabled && reason && { reason }) }
    const share = make('button', 'Share this registration')
    share.className = 'primary'
    share.onclick = () => { if (modal.open && share.isConnected) select(choice) }
    rowView.append(make('p', 'Send only these details. No permission or approval is granted.'),
      make('p', 'Registration ' + registration + ' · Request ' + requestId + ' · Receipt ' + receiptId +
        (cancelRequestId ? ' · Cancellation ' + cancelRequestId : '') + (choice.reason ? ' · ' + choice.reason : '')), share)
    box.append(rowView)
  }
  const back = make('button', 'Back without sharing')
  back.onclick = stop
  box.append(back)
  modal.addEventListener('close', stop, {once: true})
  modal.showModal()
  return () => {
    modal.removeEventListener('close', stop)
    if (box.isConnected) {
      modal.close()
      modal.replaceChildren()
    }
  }
}

const number = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(x) && !x.startsWith('RQ_')
const registration = x => typeof x === 'string' && /^Z[A-Z0-9]{1,32}$/.test(x)
const keys = (x, names) => x && Object.keys(x).length === names.length && names.every(k => Object.hasOwn(x, k))

// One private conversation per selection, status read or reservation. After reservation
// the same port accepts either one matching write or an explicit pre-send release.
export async function protection({ id, site, account, session, action }, port, current) {
  const first = current()
  const control = new AbortController()
  const options = { credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: control.signal }
  const timer = setTimeout(close, action?.kind === 'choose' ? 120000 : 15000)
  let dismiss
  function close() {
    if (control.signal.aborted) return
    clearTimeout(timer)
    window.removeEventListener('pagehide', close)
    control.abort()
    dismiss?.()
    port.close()
  }
  function valid() {
    const state = current()
    return !control.signal.aborted && first?.role === 'VIEWER' && state?.role === 'VIEWER' &&
      state.epoch === first.epoch && state.alias === first.alias &&
      demoAccounts.some(a => a.role === 'VIEWER' && a.alias === state.alias && a.account === account)
  }
  function finish(value) {
    if (!control.signal.aborted) port.postMessage({ id, type: 'result', value: valid() ? value : undefined })
    close()
  }
  const fail = () => finish(undefined)
  window.addEventListener('pagehide', close, { once: true })
  port.onmessage = close
  port.onmessageerror = close
  async function request(path, body, tag) {
    if (!valid()) throw Error()
    const response = await fetch(localPath('/work/' + path), { ...options, ...(body && {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'If-Match': tag }, body: JSON.stringify(body)
    }) })
    const value = response.status === 204 ? undefined : await response.json()
    if (!valid() || !response.ok) throw Error()
    return { value, tag: response.headers.get('ETag'), headers: response.headers }
  }
  try {
    const auth = await request('status-context')
    if (!account || !session || !session.endsWith('.' + first.epoch) || !auth.tag || auth.value.site !== site ||
        auth.headers.get('X-Local-Session') !== session || auth.headers.get('X-Local-Account') !== account) throw Error()
    if (action.kind === 'choose' && keys(action, ['kind'])) {
      const list = await request('my-registrations')
      if (list.value.site !== site || list.value.account !== account ||
          list.headers.get('X-Local-Session') !== session || list.headers.get('X-Local-Account') !== account) throw Error()
      dismiss = choose(list.value, account, row => finish({ site, ...row }), fail)
      return
    }
    const { requestId, ref, tag } = action
    if (registration(ref)) {
      if (action.kind === 'withdraw' && keys(action, ['kind', 'ref']))
        return finish((await request('notice-withdraw', { ref }, auth.tag)).value)
      if (typeof tag === 'string' && tag) {
        if (action.kind === 'claim' && keys(action, ['kind', 'ref', 'tag']))
          return finish((await request('notice-claim', { ref }, tag)).value)
        if ((action.kind === 'show' || action.kind === 'ack') && keys(action, ['kind', 'ref', 'tag', 'id', 'token']) &&
            number(action.id) && number(action.token))
          return finish((await request('notice-' + action.kind, { ref, id: action.id, token: action.token }, tag)).value)
      }
    }
    if (!number(requestId)) throw Error()
    if (action.kind === 'status' && keys(action, ['kind', 'requestId'])) {
      const result = await request('status', { requestId }, auth.tag)
      return finish({ reply: result.value })
    }
    if (action.kind === 'context' && keys(action, ['kind', 'requestId'])) {
      const view = await request('cancel-context', { requestId }, auth.tag)
      if (!view.tag || view.value.receipt?.requestId !== requestId ||
          view.headers.get('X-Local-Session') !== session || view.headers.get('X-Local-Account') !== account) throw Error()
      return finish({ reply: view.value, tag: view.tag, version: Number(view.headers.get('X-Registration-Version')) })
    }
    if (action.kind !== 'reserve' || !keys(action, ['kind', 'ref', 'requestId', 'tag']) ||
        !registration(ref) || typeof tag !== 'string' || !tag) throw Error()
    const hold = await request('cancel-reservation', { ref, requestId }, tag)
    if (!hold.tag || hold.value.requestId !== requestId || hold.value.registration !== ref) throw Error()
    port.onmessage = async ({ data }) => {
      port.onmessage = close
      try {
        if (data?.id !== id || !valid()) throw Error()
        if (keys(data, ['id', 'release']) && data.release === true) {
          await request('cancel-release', { ref, requestId }, hold.tag)
          return finish(true)
        }
        const body = data.body
        if (!keys(data, ['id', 'body']) || !keys(body, ['kind', 'ref', 'requestId']) ||
            body.kind !== 'CANCEL' || body.ref !== ref || body.requestId !== requestId) throw Error()
        const result = await request('cancel', { kind: 'CANCEL', ref, requestId }, hold.tag)
        finish(result.value)
      } catch { fail() }
    }
    port.postMessage({ id, type: 'reserved', value: hold.value })
  } catch { fail() }
}
