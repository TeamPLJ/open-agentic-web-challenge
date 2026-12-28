import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { Registry } from '../registry/store.ts'
import { openStatus } from '../web/status.mjs'

// Use the real status form handler and registry. Only the DOM and transport are stand-ins.
function viewer(t: TestContext) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', { value: { protocol: 'https:' }, configurable: true })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'location', previous)
    else Reflect.deleteProperty(globalThis, 'location')
  })
  const context = { site: 'SOCIAL', role: 'VIEWER', alias: 'visitor', epoch: 1 }
  let reply: unknown
  t.mock.method(globalThis, 'fetch', async (url: string) => url.endsWith('/status-context')
    ? Response.json(context, { headers: { ETag: 'login' } })
    : Response.json(reply))
  return async (requestId: string, result: unknown) => {
    reply = result
    const output = { textContent: '', innerHTML: '', scrollIntoView() {} }
    const form = {
      elements: { requestId: { value: requestId, focus() {} } },
      querySelector: (selector: string) => selector === 'button' ? {} : output,
      onsubmit: async (_event: { preventDefault(): void }) => { throw Error('Unbound form') },
    }
    openStatus({ isConnected: true, closest: () => ({ open: true }), querySelector: () => form }, context)
    await form.onsubmit({ preventDefault() {} })
    return output.innerHTML || output.textContent
  }
}

test('an original protection number shows live coverage even after cancellation, never removal advice', async t => {
  const check = viewer(t)
  const registry = new Registry('SOCIAL')
  registry.submit('U1', { kind: 'PROTECT', ref: 'T1', requestId: 'QP1' })
  const first = registry.status('U1', 'QP1')
  assert.ok('registration' in first && first.code === 'RESOLVED' && first.enabled)
  const active = await check('QP1', first)
  assert.match(active, /Protection active/)
  assert.ok(active.includes(first.registration) && active.includes(first.receiptId))
  assert.doesNotMatch(active, /removal|Resolved/)
  registry.submit('U1', { kind: 'CANCEL', ref: first.registration, requestId: 'QC1' })
  for (const id of ['QP1', 'QC1']) {
    const inactive = await check(id, registry.status('U1', id))
    assert.match(inactive, /Protection inactive/)
    assert.doesNotMatch(inactive, /removal|Resolved/)
  }
})

test('a partial or mismatched protection response cannot fall through to a resolved report', async t => {
  const check = viewer(t)
  const receipt = { site: 'SOCIAL', requestId: 'QP1', receiptId: 'R1', revision: 1, code: 'RESOLVED' }
  for (const change of [
    { enabled: true }, { registration: 'Z1' }, { registration: 'Z1', enabled: 'false' },
    { registration: '<b>', enabled: true }, { registration: 'Z1', enabled: false, code: 'PENDING' },
    { registration: 'Z1', enabled: true, postId: '12' },
  ]) assert.match(await check('QP1', { ...receipt, ...change }), /same request ID/)
  assert.match(await check('RQ_1', { ...receipt, requestId: 'RQ_1', registration: 'Z1', enabled: true }), /same request ID/)
})

test('a hash receipt differs from a resolved report, and receiving is not a receipt', async t => {
  const check = viewer(t)
  const registry = new Registry('SOCIAL')
  registry.submit('U1', { kind: 'HASH', ref: 'H1', requestId: 'QH1' })
  const hash = await check('QH1', registry.status('U1', 'QH1'))
  assert.match(hash, /Receipt/)
  assert.doesNotMatch(hash, /Check the post|Protection/)
  const pair = { site: 'SOCIAL', requestId: 'RQ_1' }
  const progress = await check(pair.requestId, { ...pair, code: 'RECEIVING' })
  assert.match(progress, /Processing is not complete/)
  assert.doesNotMatch(progress, /Receipt|Resolved/)
  const resolved = await check(pair.requestId, { ...pair, code: 'RESOLVED', revision: 2, receiptId: 'R2' })
  assert.match(resolved, /Check the post separately to confirm removal/)
})
