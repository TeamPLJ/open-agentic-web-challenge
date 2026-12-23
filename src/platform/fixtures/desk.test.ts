import test from 'node:test'
import assert from 'node:assert/strict'
import { validId, validAlias } from '../common.ts'
import { confirmAccount } from '../../desk/capture/confirm-account.ts'
import { checkAddress } from '../../desk/address/check-address.ts'

test('D03 confirmed aliases and D04 literal paths, independent of local URLs', () => {
  for (const n of [30, 31, 40, 41]) {
    const edited = 'a'.repeat(n)
    assert.equal(validAlias(edited), n === 30)
    assert.equal(confirmAccount({ ocr: '@demo', edited, confirmed: true }).released, n === 30)
  }
  for (const id of ['0', '12', '9'.repeat(18), '00', '01', '-1', ' 1', '９', '9'.repeat(19)]) {
    assert.equal(validId(id), 'clue' in checkAddress('https://social.example/PHOTO/' + id))
  }
  for (const url of ['http://127.0.0.1:4311/PROFILE/17', 'https://video.example/PHOTO/17'])
    assert.deepEqual(checkAddress(url), { state: 'INVALID' })
})
