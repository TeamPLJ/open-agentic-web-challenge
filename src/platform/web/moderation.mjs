import { localPath } from './session.mjs'
import { esc } from './icons.mjs'

const states = {
  PENDING: 'In review', NEED_INFO: 'Waiting for details', RESOLVED: 'Resolved',
  DECLINED: 'Declined', NO_ACTION: 'No action',
}
const reasons = { NCII: 'Shared without consent', IMPERSONATION: 'Impersonation', SYNTHETIC: 'Altered media' }
const labels = {
  capacity: 'Reporting role', kind: 'Report type', consent: 'Sharing permission',
  ageAtCreation: 'Age at creation', displayName: 'Display name', profile: 'Profile ID',
  userName: 'Username', subject: 'Person shown', relationship: 'Relationship',
  position: 'Location', description: 'Description', medium: 'Media type',
  timeRange: 'Scene time', change: 'What changed',
}

function actions(row) {
  if (row.code === 'NEED_INFO') return `
    <p>Requested: ${row.missing.map(k => esc(labels[k])).join(', ')}</p>
    <button type="submit" value="PENDING">Simulate receipt of details</button>`
  if (row.code !== 'PENDING') return ''
  return `
    <details><summary>Request details</summary>
      <fieldset><legend>Choose one or more fields</legend>
        ${row.fields.map(k => `<label><input type="checkbox" name="missing" value="${esc(k)}"> ${esc(labels[k])}</label>`).join('')}
      </fieldset>
      <button type="submit" value="NEED_INFO" disabled>Request selected fields</button>
    </details>
    <div class="decisions">
      <button type="submit" value="RESOLVED">Resolve</button>
      <button type="submit" value="DECLINED">Decline</button>
      <button type="submit" value="NO_ACTION">No action</button>
    </div>`
}

// Each dialog owns its own request state. Never populate a closed or replaced dialog.
export function openQueue(root) {
  const dialog = root.closest('dialog')
  const active = () => root.isConnected && dialog.open
  const options = () => ({ cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(6000) })
  let rows = [], tag, busy = false
  async function load(message = '') {
    busy = true
    root.textContent = 'Loading reports…'
    try {
      const response = await fetch(localPath('/work/queue'), options())
      tag = response.headers.get('etag')
      if (!response.ok || !tag) throw Error()
      rows = (await response.json()).queue
      if (!active()) return
      root.innerHTML = `<div class="queue-head"><strong>${rows.length} report${rows.length === 1 ? '' : 's'}</strong>
        <button type="button" data-refresh>Refresh</button></div>
        <p>Demo only. Status changes do not remove posts. Responses stay private.</p>
        <div role="status">${esc(message)}</div>` +
        rows.map((row, i) => `<form data-index="${i}">
          <div class="queue-head"><strong>${esc(row.service)} · ${esc(row.postId)}</strong>
            <span>${esc(states[row.code])}</span></div>
          <p>${esc(reasons[row.category])} · ${esc(row.formId)} · revision ${esc(row.revision)}</p>
          <small>Receipt ${esc(row.receiptId)}</small>${actions(row)}
          <div class="report-warning" role="status"></div>
        </form>`).join('')
    } catch {
      if (active()) root.textContent = 'Reports unavailable. Check your account and reopen reports.'
    } finally {
      busy = false
    }
  }
  root.onclick = event => {
    if (!busy && event.target.closest('[data-refresh]')) load()
  }
  root.onchange = event => {
    const form = event.target.form
    form.querySelector('.report-warning').textContent = ''
    form.querySelector('[value=NEED_INFO]').disabled = !form.querySelector(':checked')
  }
  root.onsubmit = async event => {
    event.preventDefault()
    if (busy || !active() || !event.submitter) return
    const row = rows[event.target.dataset.index]
    const { receiptId, revision } = row
    const transition = event.submitter.value
    const missing = new FormData(event.target).getAll('missing')
    if (transition !== 'NEED_INFO' && missing.length) {
      const warning = event.target.querySelector('.report-warning')
      warning.textContent = 'Clear selected fields before closing this report.'
      warning.scrollIntoView({ block: 'nearest' })
      return
    }
    busy = true
    root.textContent = 'Updating report…'
    try {
      const response = await fetch(localPath('/work/transition'), {
        ...options(), method: 'POST', headers: { 'Content-Type': 'application/json', 'If-Match': tag },
        body: JSON.stringify({ receiptId, revision, transition, missing }),
      })
      if (response.status === 403 || response.status === 412) {
        if (active()) root.textContent = 'Not applied. Check your account and reopen reports.'
        return
      }
      if (!response.ok) throw Error()
      const result = await response.json()
      if (active()) await load(result.code === 'INVALID' ? 'Not applied. Check the latest revision.' : 'Report updated.')
    } catch {
      if (active()) root.textContent = 'Update unconfirmed. Reopen reports to check the latest status.'
    }
  }
  return load()
}
