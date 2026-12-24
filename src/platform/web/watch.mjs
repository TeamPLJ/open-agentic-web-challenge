// A single read-only stream for this origin. It never receives session IDs or work records.
const clients = new Set()
let source, current
function stop() {
  source?.close()
  source = null
  current = null
}
function broadcast(data) {
  for (const port of clients) port.postMessage(data)
}
function begin() {
  const active = new EventSource(location.protocol === 'https:' ? '/private/events' : '/local/' + (location.port || '80') + '/events')
  source = active
  active.onmessage = ({ data }) => {
    if (active !== source) return
    current = { type: 'message', data }
    broadcast(current)
  }
  active.addEventListener('registrations-changed', () => {
    if (active === source) broadcast({ type: 'registrations-changed' })
  })
  active.onerror = () => {
    if (source !== active) return
    stop()
    broadcast({ type: 'error' })
    for (const port of clients) port.close()
    clients.clear()
  }
}
self.onconnect = ({ ports }) => {
  const port = ports[0]
  clients.add(port)
  function leave() {
    clients.delete(port)
    port.close()
    if (!clients.size) stop()
  }
  port.onmessage = ({ data }) => {
    if (data === 'leave') leave()
  }
  port.addEventListener('close', leave, { once: true })
  if (!source) begin()
  else if (current) port.postMessage(current)
}
