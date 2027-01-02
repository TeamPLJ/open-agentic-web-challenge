import test from 'node:test'
import assert from 'node:assert/strict'
import { denyGrant } from './http.ts'

test('112 local refusal is readable only by the credential-free Desk caller', () => {
  const origin = 'https://desk.example'
  for (const url of ['/mcp', '/compare/fetch', '/compare/ticket', '/compare/image', '/private/session']) {
    for (const headers of [{ origin }, { origin: 'https://other.example' }, { origin, cookie: 'present' },
      { origin, authorization: 'present' }]) {
      const response = new Headers()
      let body = ''
      denyGrant({ url, headers, method: 'POST' }, {
        setHeader(name, value) { response.set(name, String(value)) },
        getHeader(name) { return response.get(name) },
        writeHead(status) { assert.equal(status, 403); return this },
        end(data) { body = data ?? '' },
      }, origin)
      const visible = headers.origin === origin && Object.keys(headers).length === 1 && url !== '/private/session'
      assert.equal(response.get('Access-Control-Allow-Origin'), visible ? origin : null)
      assert.deepEqual(JSON.parse(body), { error: 'DENIED' })
    }
  }
})
