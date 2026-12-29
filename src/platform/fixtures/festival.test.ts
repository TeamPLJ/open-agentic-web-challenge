import assert from 'node:assert/strict'
import test from 'node:test'
import { key } from '../common.ts'
import { Library, type Session } from './catalog.ts'
import { festival, scheduled } from './festival.ts'

const viewer: Session = { identity: 'VIEWER', epoch: 1 }
const creator: Session = { identity: 'AUTHOR', epoch: 2 }
const studio: Session = { identity: 'STUDIO', epoch: 3 }
const operator: Session = { identity: 'OPERATOR', epoch: 4 }
const all = [...festival, ...scheduled]

test('the fictional release has distinct posts, named authors and replies, with six later publications', () => {
  const authors = new Set(all.map(e => e.alias))
  assert.ok(authors.size >= 20 && authors.size <= 30)
  assert.equal(new Set(all.map(key)).size, 130)
  assert.equal(new Set(all.map(e => e.media)).size, 130)
  assert.equal(new Set(all.map(e => e.caption.trim())).size, 130)
  for (const item of all) {
    assert.match(item.media, /^m[a-f0-9]{12}$/)
    assert.ok(item.comment?.text.trim() && authors.has(item.comment.by) && item.comment.by !== item.alias)
    if (item.service === 'VIDEO') assert.ok(item.vertical && item.duration && item.duration >= 15 && item.duration <= 30)
    else assert.equal(item.service, 'PHOTO')
    if (scheduled.includes(item)) assert.equal(item.postedAt, undefined)
    else assert.ok(item.postedAt && new Date(item.postedAt).toISOString() === item.postedAt)
  }
})

for (const site of ['SOCIAL','VIDEO'] as const) {
  test(site + ' keeps moderation and publication history through upgrade, rollback and two restarts', () => {
    const video = site === 'VIDEO'
    const here = (item: (typeof all)[number]) => (item.service === 'VIDEO') === video
    const added = festival.filter(here), later = scheduled.filter(here)
    assert.equal(added.length, video ? 28 : 96)
    assert.equal(later.length, video ? 2 : 4)
    const events: string[] = []
    function open(expanded: boolean, before?: Library) {
      const db = new Library(site, expanded)
      db.onExample((_, position) => events.push(key(position)))
      if (before) db.restore(structuredClone(before.snapshot()))
      return db
    }
    const old = open(false)
    const baseline = old.rows()
    const expanded = open(true, old)
    assert.deepEqual(expanded.rows().slice(added.length), baseline)
    const other = open(true)
    for (const item of later) {
      const [owner, wrong] = item.alias === 'demo' ? [creator, studio] : [studio, creator]
      assert.equal(expanded.find(item), undefined)
      assert.equal(expanded.publish(wrong, item), false)
      assert.equal(expanded.publish(owner, item), true)
      assert.equal(expanded.publish(owner, item), false)
      assert.equal(other.find(item), undefined)
    }
    assert.deepEqual(events, later.map(key))
    const originals = expanded.rows()
    assert.equal(originals.length, baseline.length + added.length + later.length)
    const operations = ['PRIVATE', 'REVISE', 'DELETE'] as const
    for (const [index, post] of originals.entries()) {
      assert.ok(expanded.moderate(operator, post, operations[index % operations.length]))
      assert.equal(expanded.preview(post).previewRef, null)
    }
    const expected = expanded.state(operator)
    const next = open(true, expanded)
    assert.deepEqual(next.state(operator), expected)
    const fallback = open(false, next)
    for (const item of [...added, ...later]) {
      assert.equal(fallback.find(item), undefined)
      assert.equal(fallback.preview(item).previewRef, null)
      assert.equal(fallback.publish(creator, item), false)
      assert.equal(fallback.publish(studio, item), false)
    }
    const back = open(true, open(false, fallback))
    const final = open(true, back)
    assert.deepEqual(final.state(operator), { ...expected, revision: expected.revision + 2 })
    for (const post of originals) {
      assert.deepEqual(final.status(post), expanded.status(post))
      assert.equal(final.preview(post).previewRef, null)
    }
    for (const item of later) {
      assert.equal(final.publish(creator, item), false)
      assert.equal(final.publish(studio, item), false)
    }
    assert.deepEqual(events, later.map(key))
    assert.equal(other.rows().length, added.length + baseline.length)
    assert.deepEqual(old.rows(), baseline)
    assert.deepEqual(final.state(viewer).posts, expected.posts)
  })

  test(site + ' rejects partial catalogs and unknown editions without changing live state', () => {
    const db = new Library(site, true)
    const before = db.snapshot() as { edition: string; rows: unknown[] }
    const damaged = [
      { ...before, edition: 'unrecognized' },
      { ...before, rows: before.rows.slice(1) },
      { ...before, rows: [...before.rows, before.rows[0]] },
      { ...before, edition: 1 },
    ]
    for (const snapshot of damaged) {
      assert.throws(() => db.restore(snapshot), /Invalid catalog snapshot/)
      assert.deepEqual(db.snapshot(), before)
    }
  })
}

test('six portrait clips last 15 seconds, the 24 untouched backgrounds last 16', () => {
  const portraits = ['2002','2005','2027','2028','2029','2030']
  assert.deepEqual(all.filter(p => p.service === 'VIDEO' && p.duration === 15).map(p => p.postId).sort(), portraits)
  const backgrounds = all.filter(p => p.service === 'VIDEO' && !portraits.includes(p.postId))
  assert.equal(backgrounds.length,24)
  for (const p of backgrounds) assert.equal(p.duration,16)
  assert.deepEqual(scheduled.filter(p => p.service === 'VIDEO').map(p => p.postId).sort(), ['2005','2030'])
  assert.equal(scheduled.find(p => p.postId === '1089')?.alias, 'orbit')
})
