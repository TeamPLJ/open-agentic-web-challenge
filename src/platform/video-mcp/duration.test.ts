import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Library } from '../fixtures/catalog.ts'

// These local MP4 fixtures use regular 32-bit boxes. Read the movie header, not a track duration.
function box(data: Buffer, name: string) {
  for (let offset = 0; offset + 8 <= data.length;) {
    const size = data.readUInt32BE(offset)
    assert.ok(size >= 8 && offset + size <= data.length, 'Invalid fixture box size')
    if (data.toString('ascii', offset + 4, offset + 8) === name)
      return data.subarray(offset + 8, offset + size)
    offset += size
  }
  assert.fail('Missing ' + name)
}

test('catalog seconds match the MP4 movie duration for existing and publishable videos', () => {
  const db = new Library('VIDEO')
  for (const identity of ['AUTHOR', 'STUDIO'] as const) {
    const session = { identity, epoch: 1 }
    for (const choice of db.options(session)) assert.ok(db.publish(session, choice))
  }
  for (const row of db.rows()) {
    const file = new URL('../media/' + row.fixture + '.mp4', import.meta.url)
    const header = box(box(readFileSync(file), 'moov'), 'mvhd')
    assert.ok(header[0] === 0 || header[0] === 1)
    const scale = header.readUInt32BE(header[0] === 0 ? 12 : 20)
    const ticks = header[0] === 0 ? header.readUInt32BE(16) : Number(header.readBigUInt64BE(24))
    assert.equal(row.duration, ticks / scale, 'VIDEO/' + row.postId)
  }
})
