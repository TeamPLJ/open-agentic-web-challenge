import assert from 'node:assert/strict'
import test from 'node:test'
import { guarded, plan, safer, widen, views } from './guard.mjs'
import { screen } from './rescue.mjs'
import { firstPass } from './selective.mjs'
const band = { low: 0.12, high: 0.36 }
const row = (s, c = 0.9, w = 40) => [s, s, s, s, 1, 1, 1, 40, 40, c, 0, w, 0.95]
function photo(i, role, angle, pass = 0) {
  const vector = Array(512).fill(0)
  vector[0] = Math.cos(angle)
  vector[1] = Math.sin(angle)
  return {
    id: 'test' + i,
    digest: String(i).repeat(64),
    role,
    view: pass ? views.second : views.first,
    vector,
    detail: [40, 40, 0.9, 0],
    count: 1,
    reason: null,
  }
}
const refs = [photo(1, 'front', 0), photo(2, 'left', 0.2), photo(3, 'right', -0.3)]
const after = [
  photo(1, 'front', 0.01, 1),
  photo(2, 'left', 0.22, 1),
  photo(3, 'right', -0.31, 1),
  photo(4, 'candidate', 1.28, 1),
]
const q = photo(4, 'candidate', 1.29)
const extra = (p) => after.find((v) => v.id === p.id)
const low = photo(5, 'candidate', 1.9),
  high = photo(6, 'candidate', 0.23)
function normal() {
  assert.equal(views.first === views.second, false)
  const a = firstPass(refs, q, band).x
  assert.ok(a[1] !== a[2] && a[2] !== a[3] && a[1] !== a[3])
  const swapped = [refs[0], refs[2], refs[1]]
  const r = firstPass(swapped, q, band).x
  assert.equal(a[1], r[1])
  assert.equal(a[2], r[3])
  assert.equal(a[3], r[2])
  assert.equal(guarded(swapped, q, band, extra).status, 'keep')
  assert.deepEqual(guarded(refs, q, band, extra), guarded(swapped, q, band, extra))
  let calls = 0
  const fn = (p) => {
    calls++
    return extra(p)
  }
  for (const p of [low, high]) assert.equal(guarded(refs, p, band, fn).second, false)
  assert.equal(calls, 0)
  assert.equal(guarded(refs, q, band, fn).second, true)
  assert.equal(calls, 4)
  assert.deepEqual(plan([refs], [high, low, q], band), new Set([...refs, q].map((t) => t.id)))
  assert.equal(guarded(refs, low, band, extra).status, 'out')
  assert.equal(guarded(refs, high, band, extra).status, 'keep')
  assert.equal(safer(row(0.3), band, () => row(0.29)).status, 'keep')
}
function failure() {
  const hold = { status: 'hold', second: true }
  const x = row(0.19, 0.8, 320),
    y = row(0.191, 0.8, 320)
  assert.equal(screen(x, band, () => y).status, 'keep')
  assert.deepEqual(
    safer(x, band, () => y),
    hold,
  )
  assert.deepEqual(
    safer(row(0.245), { low: 0.08, high: 0.24 }, () => row(0.246)),
    { status: 'out', second: true },
  )
  const strong = [0.4 / Math.sqrt(5.4), 0.28, 0.32, -0.2, 0.5, 0.5, 0.2, 40, 40, 0.9, 0, 40, 0.95]
  const other = strong.slice()
  other[1] += 0.01
  other[2] -= 0.01
  assert.equal(screen(strong, { low: 0.18, high: 0.54 }, () => other).status, 'out')
  assert.deepEqual(
    safer(strong, { low: 0.18, high: 0.54 }, () => other),
    { status: 'keep', second: true },
  )
  assert.equal(widen({ low: 0.2, high: 0.1 }), null)
  assert.deepEqual(guarded(refs, q, band, undefined), { status: 'hold', second: false })
  for (const f of [
    (p) => p,
    (p) => ({ ...p, view: views.second }),
    () => null,
    () => {
      throw Error('unavailable')
    },
    (p) => ({ ...extra(p), view: views.first }),
    (p) => ({ ...extra(p), role: 'wrong' }),
    (p) => ({ ...extra(p), digest: 'a'.repeat(64) }),
    (p) => ({ ...extra(p), id: 'wrong' }),
  ])
    assert.deepEqual(guarded(refs, q, band, f), hold)
  for (const set of [
    [],
    null,
    refs.slice(1),
    [refs[1], refs[0], refs[2]],
    [refs[0], refs[1], refs[1]],
  ])
    assert.equal(guarded(set, q, band, extra).status, 'hold')
  assert.deepEqual(guarded(refs, { ...q, view: 'bad' }, band, extra), {
    status: 'hold',
    second: false,
  })
  assert.deepEqual(
    safer(row(0.31), band, () => row(0.31)),
    hold,
  )
}
function e2e() {
  const input = [low, q, high]
  const queue = plan([refs], input, band)
  const next = new Map(
    [...refs, ...input].filter((v) => queue.has(v.id)).map((v) => [v.id, extra(v)]),
  )
  assert.equal(next.size, 4)
  const calc = (p) => guarded(refs, p, band, (r) => next.get(r.id)).status
  assert.deepEqual(input.map(calc), ['out', 'keep', 'keep'])
  next.delete(q.id)
  assert.deepEqual(input.map(calc), ['out', 'hold', 'keep'])
}
test('세 방향 비교와 선택적 재검사', normal)
test('입력 이상이나 재검사 실패는 보류', failure)
test('재검사 큐부터 최종 분류까지', e2e)

import { similarity } from './features.mjs'
test('기준 한 장과 두 장은 방향 평균으로 검색하고 중복과 검출 실패는 보류', () => {
  assert.ok(Math.abs(similarity(refs.slice(0, 1), q) - Math.cos(1.29)) < 1e-8)
  assert.ok(Math.abs(similarity(refs.slice(0, 2), q) - Math.cos(1.19)) < 1e-8)
  assert.equal(similarity([refs[0]], refs[0]), null)
  assert.equal(similarity([refs[0]], { ...q, reason: 'none' }), null)
  assert.equal(similarity(refs, q), null)
})
