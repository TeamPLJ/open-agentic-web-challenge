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
  if (result.site !== site || result.requestId !== requestId || !Object.hasOwn(states, code) ||
      !Number.isSafeInteger(revision) || revision < 1 || typeof receiptId !== 'string' || !receiptId) throw Error()
  let detail = ''
  if (code === 'NEED_INFO') {
    if (!(site === 'VIDEO' ? service === 'VIDEO' : ['PROFILE', 'PHOTO'].includes(service)) ||
        !/^[0-9]+$/.test(postId) || !Array.isArray(missing) || !missing.length ||
        !missing.every(k => Object.hasOwn(labels, k))) throw Error()
    detail = '<p>' + esc(service) + ' · ' + esc(postId) + ' — Requested: ' +
      missing.map(k => esc(labels[k])).join(', ') + '</p>'
  }
  return '<strong>' + esc(states[code]) + '</strong> · revision ' + revision + detail +
    '<small>Receipt ' + esc(receiptId) + '</small>' +
    (code === 'RESOLVED' ? '<p>Check the post separately to confirm removal.</p>' : '')
}

export function openStatus(root, { site, alias, epoch }) {
  const dialog = root.closest('dialog')
  const active = () => root.isConnected && dialog.open
  root.innerHTML = `<form autocomplete="off">
    <p>Demo · @${esc(alias)} · ${site === 'VIDEO' ? 'Frame' : 'Weave'}</p>
    <label for="request-id">Original request ID</label>
    <input id="request-id" name="requestId" placeholder="e.g. QV1" required maxlength="100"
      spellcheck="false" autocapitalize="off" pattern="[A-Za-z0-9][A-Za-z0-9_\\-]{0,99}">
    <p>Use your request ID, not the receipt number. This only checks the current status.</p>
    <button class="primary" type="submit">Check status</button>
    <div role="status"></div>
  </form>`
  const form = root.querySelector('form')
  const input = form.elements.requestId
  const output = form.querySelector('[role=status]')
  const button = form.querySelector('button')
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
      const tag = view.headers.get('etag')
      if (!view.ok || !tag) throw Error()
      const current = await view.json()
      if (!active()) return
      if (current.site !== site || current.role !== 'VIEWER' || current.epoch !== epoch || current.alias !== alias)
        throw Error()
      const response = await fetch(localPath('/work/status'), {
        ...options, method: 'POST', headers: { 'Content-Type': 'application/json', 'If-Match': tag },
        body: JSON.stringify({ requestId }),
      })
      if (response.status === 412) {
        if (active()) output.textContent = 'Session changed. Reopen this window to check again.'
        return
      }
      if (!response.ok) throw Error()
      const html = summary(await response.json(), site, requestId)
      if (active()) output.innerHTML = html
    } catch {
      if (active()) output.textContent = 'Status unavailable. Try again later.'
    } finally {
      input.readOnly = button.disabled = false
      if (active()) output.scrollIntoView({ block: 'nearest' })
    }
  }
}
