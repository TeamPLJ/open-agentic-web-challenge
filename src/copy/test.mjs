import test from 'node:test'
import assert from 'node:assert/strict'
import { compare, difference, standard } from './compare.ts'
import { similar } from './directions.ts'

const zero = '0'.repeat(64)
const original = { digest: 'a'.repeat(64), mark: { key: zero, quality: 50 } }
const other = { digest: 'b'.repeat(64), mark: { key: 'f'.repeat(64), quality: 90 } }
test('파일이 같으면 동일, 지문만 가까우면 사본 후보', () => {
  assert.equal(compare(original, original).kind, 'identical')
  assert.equal(compare(original, { ...other, mark: original.mark }).kind, 'possible')
  assert.equal(difference(zero, other.mark.key), 256)
  assert.equal(standard(new Uint8Array(32)), zero)
  assert.throws(() => difference('a', 'b'))
})
test('PDQ 거리 31과 32의 경계, 저품질과 오류', () => {
  const check = (prefix, quality = 50) =>
    compare(original, { ...other, mark: { key: prefix.padEnd(64, '0'), quality } }).kind
  assert.equal(check('fffffff7'), 'possible')
  assert.equal(check('ffffffff'), 'apart')
  assert.equal(check('0', 49), 'uncertain')
  assert.equal(compare(original, { ...other, reason: 'pdq' }).kind, 'error')
})
test('회전 일치와 부분 검증 실패를 분리', () => {
  const turn = similar([{ direction: 'right', mark: other.mark }], other.mark)
  assert.deepEqual(compare(original, { ...other, turn }), { kind: 'possible', bits: 0 })
  assert.equal(compare(original, { ...other, part: 'failed' }).kind, 'incomplete')
  assert.equal(compare(original, { ...other, part: { bits: 4 } }).kind, 'partial')
})
