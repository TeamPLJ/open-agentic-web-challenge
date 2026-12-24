// STATUS is a read of an existing request number. Only a new write channel
// needs a matching contract. Older sites reject the extra envelope field.
const version = 1
function write(message) {
  return message?.type === 'report-number' || message?.type === 'reference-context' ||
    (message?.type === 'protection' && message.action?.kind !== 'status')
}
export function envelope(message, secure) {
  return secure && write(message) ? { ...message, writeVersion: version } : message
}
export function compatible(message, secure) {
  if (!secure || !write(message)) return message
  if (message.writeVersion !== version) return
  const { writeVersion, ...payload } = message
  return payload
}
