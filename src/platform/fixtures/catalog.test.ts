import assert from 'node:assert/strict'
import test from 'node:test'
import { Library, type Session } from './catalog.ts'
const viewer: Session = { identity: 'VIEWER', epoch: 1 },
  author: Session = { identity: 'AUTHOR', epoch: 2 },
  operator: Session = { identity: 'OPERATOR', epoch: 3 }
const p = { service: 'VIDEO', postId: '53', version: 1 } as const
test('only the selected channel can publish its own allowed film once', () => {
  const db = new Library('VIDEO')
  for (const s of [viewer, operator, { identity: 'STUDIO' as const, epoch: 1 }]) {
    assert.equal(db.publish(s, p), false)
    assert.ok(!db.find(p))
  }
  assert.ok(db.publish(author, p))
  assert.equal(db.publish(author, p), false)
  const state = db.state(viewer)
  assert.deepEqual(
    state.posts.filter((r) => r.alias === 'demo').map((r) => r.postId),
    ['51', '52', '53'],
  )
  assert.doesNotMatch(JSON.stringify(state), /WRITER|fixture|polar|author|internalTest/)
  assert.equal(db.preview(p).previewRef, '/preview/VIDEO/53/1')
  assert.equal(db.moderate(author, p, 'PRIVATE'), false)
  const snapshot = db.find(p)!
  assert.ok(db.moderate(operator, p, 'REVISE'))
  assert.equal(snapshot.version, 1)
  assert.equal(db.find(p)?.version, 2)
  assert.equal(db.moderate(operator, snapshot, 'DELETE'), false)
  assert.equal(db.preview(p).previewRef, null)
  const latest = { ...p, version: 2 }
  assert.equal(db.moderate(operator, p, 'PRIVATE'), false)
  assert.ok(db.moderate(operator, latest, 'PRIVATE'))
  assert.equal(db.preview(latest).previewRef, null)
  assert.equal(db.preview({ ...p, version: 3 }).previewRef, null)
  assert.ok(db.moderate(operator, { ...p, version: 3 }, 'PUBLIC'))
  assert.equal(db.preview(latest).previewRef, null)
  assert.ok(db.preview({ ...p, version: 4 }).previewRef)
})
test('one social post can change without changing its same-number neighbour', () => {
  const db = new Library('SOCIAL')
  const profile = { service: 'PROFILE', postId: '17', version: 2 } as const
  const photo = { ...profile, service: 'PHOTO' } as const
  assert.equal(db.publish(author, p), false)
  assert.ok(db.moderate(operator, profile, 'PRIVATE'))
  assert.equal(db.preview(profile).previewRef, null)
  assert.ok(db.preview(photo).previewRef)
  for (const a of db.options(author)) assert.ok(db.publish(author, a))
  assert.deepEqual(db.options(author), [])
})

for (const service of ['PROFILE', 'PHOTO', 'VIDEO'] as const) {
  test(`revising ${service} edits its caption without borrowing another post's media`, () => {
    const db = new Library(service === 'VIDEO' ? 'VIDEO' : 'SOCIAL')
    if (service === 'VIDEO') assert.ok(db.publish(author, p))
    const id = service === 'VIDEO' ? p : { service, postId: '17', version: 2 }
    const before = db.rows()
    const posts = db.state(viewer).posts
    const index = posts.findIndex((r) => r.service === service && r.postId === id.postId)
    for (const step of [0, 1]) {
      const current = { ...id, version: id.version + step }
      const previous = db.state(viewer).posts[index]
      const preview = db.preview(current).rows[0]
      assert.ok(db.moderate(operator, current, 'REVISE'))
      const version = current.version + 1
      const next = db.state(viewer).posts[index]
      assert.notEqual(next.caption, previous.caption)
      assert.equal(preview.version, current.version)
      assert.equal(db.preview(current).previewRef, null)
      assert.ok(next.previewRef)
      assert.deepEqual(db.rows(), before.map((row, i) => i === index ? { ...row, version } : row))
      assert.deepEqual(db.state(viewer).posts, posts.map((post, i) => i === index
        ? { ...post, version, caption: next.caption, previewRef: next.previewRef }
        : post))
    }
  })
}

test('removal retires one position, its previews and its upload slot until restart', () => {
  const db = new Library('VIDEO')
  assert.ok(db.publish(author, p))
  for (const session of [viewer, author]) assert.equal(db.moderate(session, p, 'DELETE'), false)
  assert.equal(db.moderate(operator, { ...p, version: 2 }, 'DELETE'), false)
  const revision = db.revision
  assert.ok(db.moderate(operator, p, 'DELETE'))
  assert.equal(db.revision, revision + 1)
  assert.equal(db.find(p), undefined)
  assert.equal(db.preview(p).previewRef, null)
  assert.deepEqual(db.rows().filter(r => r.alias === 'demo').map(r => r.postId), ['51', '52'])
  for (const session of [viewer, author, operator]) {
    const state = db.state(session)
    assert.ok(!state.posts.some(r => r.postId === '53'))
    assert.ok(!state.choices.some(r => r.postId === '53'))
  }
  assert.equal(db.publish(author, p), false)
  for (const action of ['DELETE', 'PUBLIC', 'REVISE']) assert.equal(db.moderate(operator, p, action), false)
  assert.equal(db.revision, revision + 1)
  assert.ok(new Library('VIDEO').publish(author, p))
})

test('deleting a private profile does not affect a photo with the same number', () => {
  const db = new Library('SOCIAL')
  const profile = { service: 'PROFILE', postId: '17', version: 2 } as const
  const photo = { ...profile, service: 'PHOTO' } as const
  assert.ok(db.moderate(operator, profile, 'PRIVATE'))
  assert.equal(db.find(profile), undefined)
  assert.equal(db.moderate(operator, profile, 'DELETE'), false)
  assert.ok(db.moderate(operator, { ...profile, version: 3 }, 'DELETE'))
  assert.equal(db.find(profile), undefined)
  assert.equal(db.find(photo)?.alias, 'tide')
  assert.equal(db.preview(photo).previewRef, '/preview/PHOTO/17/2')
})

for (const service of ['PROFILE', 'PHOTO', 'VIDEO'] as const) {
  test(`only public ${service} posts are discoverable, deletion retains just the final status`, () => {
    const db = new Library(service === 'VIDEO' ? 'VIDEO' : 'SOCIAL')
    const item = service === 'VIDEO' ? p : { service, postId: '20', version: 1 }
    assert.equal(db.status(item), null)
    assert.ok(db.publish(author, item))
    assert.deepEqual(db.status(item), { status: 'PUBLIC', version: 1 })
    for (const op of ['PUBLIC', 'HIDE', 'SHOW', 'REMOVE']) assert.equal(db.moderate(operator, item, op), false)
    assert.ok(db.moderate(operator, item, 'PRIVATE'))
    const privateItem = { ...item, version: 2 }
    assert.deepEqual(db.status(item), { status: 'PRIVATE', version: 2 })
    assert.equal(db.find(item), undefined)
    assert.ok(!db.rows().some(r => r.service === service && r.postId === item.postId))
    for (const viewerSession of [viewer, author]) {
      const state = db.state(viewerSession)
      assert.ok(!state.posts.some(r => r.service === service && r.postId === item.postId))
      assert.ok(!('privatePosts' in state))
      for (const op of ['PUBLIC', 'DELETE']) assert.equal(db.moderate(viewerSession, privateItem, op), false)
    }
    assert.deepEqual(db.state(operator).privatePosts, [privateItem])
    assert.equal(db.publish(author, item), false)
    for (const op of ['PRIVATE', 'REVISE']) assert.equal(db.moderate(operator, privateItem, op), false)
    assert.equal(db.moderate(operator, item, 'PUBLIC'), false)
    assert.ok(db.moderate(operator, privateItem, 'PUBLIC'))
    assert.deepEqual(db.status(item), { status: 'PUBLIC', version: 3 })
    assert.equal(db.preview(item).previewRef, null)
    assert.equal(db.preview(privateItem).previewRef, null)
    const restored = { ...item, version: 3 }
    assert.ok(db.preview(restored).previewRef)
    assert.ok(db.moderate(operator, restored, 'DELETE'))
    assert.deepEqual(db.status(item), { status: 'DELETED', version: 4 })
    assert.deepEqual(db.state(operator).privatePosts, [])
    assert.equal(db.preview(restored).previewRef, null)
    assert.equal(db.moderate(operator, { ...item, version: 4 }, 'PUBLIC'), false)
    assert.equal(db.publish(author, item), false)
  })
}
