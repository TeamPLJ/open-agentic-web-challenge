import { localPath } from './session.mjs'
import { esc } from './icons.mjs'

export const states = {
  PENDING: 'In review', NEED_INFO: 'Waiting for details', RESOLVED: 'Resolved',
  DECLINED: 'Declined', NO_ACTION: 'No action',
}
export const labels = {
  capacity: 'Reporting role', kind: 'Report type', consent: 'Sharing permission',
  ageAtCreation: 'Age at creation', displayName: 'Display name', profile: 'Profile ID',
  userName: 'Username', subject: 'Person shown', relationship: 'Relationship',
  position: 'Location', description: 'Description', medium: 'Media type',
  timeRange: 'Scene time', change: 'What changed',
}

function summary(result, site, requestId) {
  if (result.code === 'NOT_FOUND') return 'No report found. Check the site, account and original request ID.'
  const { code, revision, receiptId, service, postId, missing } = result
  const registration = typeof result.registration === 'string' && /^Z[A-Z0-9]{1,32}$/.test(result.registration)
  if (code === 'CANCEL_NOT_PROCESSED_FINAL') {
    if (result.site !== site || result.requestId !== requestId || requestId.startsWith('RQ_') ||
        !registration || Object.keys(result).length !== 4) throw Error()
    return 'Cancellation was not processed. Check the current protection before requesting again.'
  }
  if (['AWAITING_CLOSE', 'RECEIVING', 'NOT_ACCEPTED_FINAL'].includes(code)) {
    if (result.site !== site || result.requestId !== requestId || receiptId !== undefined || revision !== undefined ||
        Object.keys(result).length !== (code === 'AWAITING_CLOSE' ? 4 : 3)) throw Error()
    if (code === 'RECEIVING') return 'Received by the demo site. Processing is not complete.'
    if (code === 'NOT_ACCEPTED_FINAL') return 'Not accepted. This request number is closed.'
    if (!Number.isSafeInteger(result.expiresAt) || result.expiresAt <= 0) throw Error()
    return Date.now() < result.expiresAt ? 'Waiting for delivery. Do not resend.' : 'Checking closure. Do not resend.'
  }
  if (result.site !== site || result.requestId !== requestId || !Object.hasOwn(states, code) ||
      !Number.isSafeInteger(revision) || revision < 1 || typeof receiptId !== 'string' || !receiptId) throw Error()
  if ('registration' in result || 'enabled' in result) {
    if (code !== 'RESOLVED' || requestId.startsWith('RQ_') || !registration || typeof result.enabled !== 'boolean' ||
        Object.keys(result).length !== 7) throw Error()
    return '<strong>Protection ' + (result.enabled ? 'active' : 'inactive') + '</strong>' +
      '<p>Registration ' + esc(result.registration) + '</p><small>Receipt ' + esc(receiptId) + '</small>'
  }
  let detail = ''
  if (code === 'NEED_INFO') {
    if (!(site === 'VIDEO' ? service === 'VIDEO' : ['PROFILE', 'PHOTO'].includes(service)) ||
        !/^[0-9]+$/.test(postId) || !Array.isArray(missing) || !missing.length ||
        !missing.every(k => Object.hasOwn(labels, k))) throw Error()
    detail = '<p>' + esc(service) + ' · ' + esc(postId) + ' — Requested: ' +
      missing.map(k => esc(labels[k])).join(', ') + '</p>'
  }
  // Hash receipts are resolved at issue. Reports must first pass through PENDING (revision 1).
  return '<strong>' + esc(states[code]) + '</strong> · revision ' + revision + detail +
    '<small>Receipt ' + esc(receiptId) + '</small>' +
    (code === 'RESOLVED' && revision > 1 ? '<p>Check the post separately to confirm removal.</p>' : '')
}

export function openStatus(root, { site, alias, epoch }) {
  const dialog = root.closest('dialog')
  const active = () => root.isConnected && dialog.open
  root.innerHTML = `<form autocomplete="off">
    <p>Demo · @${esc(alias)} · ${site === 'VIDEO' ? 'Frame' : 'Weave'}</p>
    <label for="request-id">Original request ID</label>
    <input id="request-id" name="requestId" placeholder="e.g. QV1" required maxlength="100"
      spellcheck="false" autocapitalize="off" pattern="[A-Za-z0-9][A-Za-z0-9_\\-]{0,99}">
    <p>Enter the original request ID for a report, hash submission or protection request.</p>
    <button class="primary" type="submit">Check status</button>
    <div role="status"></div>
  </form>`
  const form = root.querySelector('form')
  const input = form.elements.requestId
  const output = form.querySelector('[role=status]')
  const button = form.querySelector('button')
  const changed = 'Your session changed. Reopen report status and try again.'
  const denied = 'We couldn’t verify access. Check your account and reopen report status.'
  function showMessage(text) {
    if (active()) output.textContent = text
  }
  input.focus()
  input.oninput = () => { output.textContent = '' }
  form.onsubmit = async event => {
    event.preventDefault()
    if (button.disabled || !active()) return
    const requestId = input.value
    input.readOnly = button.disabled = true
    output.textContent = 'Checking…'
    try {
      const options = { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(6000) }
      const view = await fetch(localPath('/work/status-context'), options)
      if (view.status === 403) return showMessage(denied)
      const tag = view.headers.get('etag')
      if (!view.ok || !tag) throw Error()
      const current = await view.json()
      if (!active()) return
      if (current.site !== site || !Number.isSafeInteger(current.epoch) ||
          typeof current.alias !== 'string' || !current.alias || !current.role) throw Error()
      if (current.role !== 'VIEWER') return showMessage(denied)
      if (current.epoch !== epoch || current.alias !== alias) return showMessage(changed)
      const response = await fetch(localPath('/work/status'), {
        ...options, method: 'POST', headers: { 'Content-Type': 'application/json', 'If-Match': tag },
        body: JSON.stringify({ requestId }),
      })
      if (response.status === 403) return showMessage(denied)
      if (response.status === 412) return showMessage(changed)
      if (!response.ok) throw Error()
      const html = summary(await response.json(), site, requestId)
      if (active()) output.innerHTML = html
    } catch {
      showMessage('We couldn’t check this request. Try again later with the same request ID.')
    } finally {
      input.readOnly = button.disabled = false
      if (active()) output.scrollIntoView({ block: 'nearest' })
    }
  }
}
