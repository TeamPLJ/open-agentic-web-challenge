import assert from 'node:assert/strict'
import { test } from 'node:test'
import { envelope, compatible } from './web/write-version.mjs'

test('old, new and mismatched write contracts require reconnection. STATUS stays readable', () => {
  for (const message of [{type:'report-number'}, {type:'reference-context'},
    {type:'protection', action:{kind:'reserve'}}]) {
    const sent = envelope(message,true)
    assert.deepEqual(compatible(sent,true),message)
    assert.equal(compatible(message,true),undefined)
    assert.equal(compatible({...sent,writeVersion:2},true),undefined)
    assert.equal(Object.keys(sent).length,Object.keys(message).length + 1)
    assert.equal(envelope(message,false),message)
  }
  for (const message of [{type:'report-status'}, {type:'protection', action:{kind:'status'}}]) {
    assert.equal(envelope(message,true),message)
    assert.equal(compatible(message,true),message)
  }
})
