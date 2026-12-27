import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { launch } from './p01.ts'

const { apps: [weave, frame], stop } = await launch(4521)
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 940 }, locale: 'en-US' })
  ctx.setDefaultTimeout(5000)
  const open = async (site, hash = '') => {
    const page = await ctx.newPage()
    await page.goto(site.ctx.origin + '/' + hash)
    await page.locator('#root[data-role]').waitFor()
    return page
  }
  const account = page => page.locator('[data-act=accounts]:visible')
  const active = (page, id) => page.locator(`#root[data-role="${id}"]`).waitFor()
  const choose = async (page, id) => {
    await account(page).click()
    await page.locator(`dialog [data-act=role][data-id="${id}"]`).click()
    await page.locator('dialog').waitFor({ state: 'hidden' })
  }
  for (const width of [320, 390, 768, 1440]) {
    for (const site of [weave, frame]) {
      const isolated = await browser.newContext({ viewport: { width, height: 844 } })
      const page = await isolated.newPage()
      page.setDefaultTimeout(4000)
      await page.goto(site.ctx.origin)
      const button = account(page)
      await button.waitFor()
      assert.equal(await button.count(), 1)
      assert.equal(await page.locator('.top [data-act=role]').count(), 0)
      const box = await button.boundingBox()
      assert.ok(box.x > width * .7)
      if (width <= 740 && site === frame) {
        assert.ok(box.y > 740)
        assert.equal(await button.innerText(), 'Account')
      } else assert.ok(box.y < 80)
      await page.locator('[data-act=guide]:visible').click()
      await page.locator('dialog').getByText(width <= 740 && site === frame ? /bottom right/ : /top right/).waitFor()
      await page.keyboard.press('Escape')
      await button.press('Enter')
      await page.locator('dialog[open]').waitFor()
      assert.equal(await page.locator('dialog [data-act=role]').count(), 5)
      await page.keyboard.press('Escape')
      await page.locator('dialog').waitFor({ state: 'hidden' })
      assert.ok(await button.evaluate(el => el === document.activeElement))
      for (const [id, alias] of Object.entries({
        GUEST: 'guest', STUDIO: 'orbit', AUTHOR: 'demo', OPERATOR: 'mod', VIEWER: 'visitor',
      })) {
        await choose(page, id)
        await page.locator(`#root[data-alias="${alias}"]`).waitFor()
        assert.equal(await page.locator('[data-op]').count() > 0, id === 'OPERATOR')
        assert.ok(await button.evaluate(el => el === document.activeElement))
      }
      await isolated.close()
    }
    console.log('Account menu, five logins, keyboard, both sites OK', width)
  }
  const a = await open(frame)
  const b = await open(frame)
  assert.equal((await ctx.request.post(frame.ctx.origin + '/local/4522/publish', {
    data: { service: 'VIDEO', postId: '53', epoch: 1 }, headers: { Origin: frame.ctx.origin },
  })).status(), 403)
  await choose(a, 'AUTHOR')
  await active(b, 'AUTHOR')
  await a.locator('[data-act=compose]:visible').first().click()
  let writes = 0
  const delayed = Promise.withResolvers()
  const release = Promise.withResolvers()
  await a.route('**/publish', async route => {
    writes++
    await route.fulfill({ status: 409, json: { error: 'CHANGED' } })
  })
  await a.route('**/state', async route => {
    const old = await route.fetch()
    delayed.resolve()
    await release.promise
    await route.fulfill({ response: old })
  }, { times: 1 })
  await a.locator('#publish button').click()
  await delayed.promise
  await choose(b, 'OPERATOR')
  await active(b, 'OPERATOR')
  // Let the shared worker deliver the account change before releasing the stale GET.
  await a.waitForTimeout(200)
  release.resolve()
  await a.locator('#root[data-role], .lost').waitFor()
  assert.equal(await a.locator('.lost').count(), 0, 'stale state is not a disconnect')
  await active(a, 'OPERATOR')
  assert.equal(await a.locator('#publish').count(), 0)
  assert.equal(writes, 1)
  await a.unroute('**/publish')
  console.log('Two tabs: stale recovery skipped, no duplicate write')
  frame.disconnect()
  await a.locator('.lost').waitFor()
  await a.locator('[data-act=reload]').click()
  await active(a, 'OPERATOR')
  console.log('Disconnect and reconnect OK')
  await choose(a, 'AUTHOR')
  await active(a, 'AUTHOR')
  await a.locator('[data-act=compose]:visible').first().click()
  await a.locator('#publish button').click()
  await a.waitForURL('**/#post/VIDEO/53')
  await a.waitForTimeout(300)
  const toast = await a.locator('#toast.show').count()
  await a.reload()
  await active(a, 'AUTHOR')
  assert.equal(await a.locator('#toast.show').count(), 0)
  const social = await open(weave, '#channel/demo')
  assert.ok((await social.locator('.featured .recent a').allTextContents()).every(t => t.includes('@demo')))
  const buttons = social.locator('[data-act=following][data-id=demo]')
  assert.equal(await buttons.count(), 2)
  const follow = []
  for (const container of ['.profile', 'aside.right']) {
    await social.locator(container + ' [data-act=following][data-id=demo]').click()
    follow.push(await buttons.evaluateAll(items => items.map(el => [el.textContent, el.ariaPressed])))
  }
  const direct = await open(weave, '#post/PHOTO/17')
  await direct.locator('a.brand:visible').first().click()
  await direct.waitForURL('**/#home')
  await direct.goBack()
  await direct.locator('[data-act=back]:visible').click()
  await direct.waitForTimeout(300)
  const back = direct.url().endsWith('/#home')
  console.log(JSON.stringify({toast, follow, back}))
  assert.equal(toast, 1)
  assert.deepEqual(follow, [
    [['Following', 'true'], ['Following', 'true']],
    [['Follow', 'false'], ['Follow', 'false']],
  ])
  assert.ok(back)
  await social.locator('main .picture').first().click()
  await social.locator('[data-act=back]:visible').click()
  await social.waitForURL('**/#channel/demo')
  console.log('Publish, follow/unfollow, direct and in-site back OK')
  await social.goto(weave.ctx.origin + '/#following')
  await social.locator('main .empty').waitFor()
  const tide = social.locator('aside.right [data-act=following][data-id=tide]')
  await tide.click()
  const following = await social.locator('main article[data-post="PHOTO/17"]').count()
  await tide.click()
  assert.equal(await social.locator('main article').count(), 0)
  // Real server responses, separate from the forced ordering of the 409 above.
  const base = frame.ctx.origin + '/local/4522'
  const read = async () => (await ctx.request.get(base + '/state')).json()
  const write = async (request, path, data, Origin = frame.ctx.origin) =>
    (await request.post(base + '/' + path, { data, headers: { Origin } })).status()
  const { epoch } = await read()
  const publish = { epoch, service: 'VIDEO', postId: '54' }
  assert.equal(await write(ctx.request, 'publish', { ...publish, epoch: epoch - 1 }), 409)
  assert.equal(await write(ctx.request, 'publish', publish, weave.ctx.origin), 403)
  assert.equal(await write(ctx.request, 'publish', publish), 403)
  assert.equal(await write(ctx.request, 'publish', { ...publish, postId: '53' }), 403)
  assert.equal((await read()).posts.filter(p => p.postId === '53').length, 1)
  const mod = await browser.newContext()
  const req = mod.request
  await req.post(base + '/session', { headers: { Origin: frame.ctx.origin } })
  assert.equal(await write(req, 'role', { epoch: 1, identity: 'OPERATOR' }), 200)
  // A separate profile is an independent demo, even when it selects Moderator.
  assert.equal((await req.head(base + '/play/VIDEO/53/1')).status(), 404)
  assert.equal(await write(req, 'moderate', { epoch: 2, service: 'VIDEO', postId: '51', operation: 'REVISE', version: 1 }), 200)
  assert.equal((await read()).posts.find(p => p.postId === '51').version, 1)
  assert.equal(await write(ctx.request, 'moderate', { epoch, service: 'VIDEO', postId: '51', operation: 'PRIVATE', version: 1 }), 403)
  await choose(a, 'OPERATOR')
  await active(a, 'OPERATOR')
  const moderatorEpoch = (await read()).epoch
  const moderate = (postId, operation, version = 1) =>
    write(ctx.request, 'moderate', { epoch: moderatorEpoch, service: 'VIDEO', postId, operation, version })
  const play = async () => (await ctx.request.head(base + '/play/VIDEO/53/1')).status()
  assert.equal(await play(), 200)
  await a.goto(frame.ctx.origin + '/#post/VIDEO/53')
  await a.locator('video').evaluate(v => { v.currentTime = 12 })
  await a.waitForFunction(() => document.querySelector('video')?.currentTime >= 11.9)
  const old = await a.locator('video').elementHandle()
  assert.equal(await moderate('51', 'REVISE'), 200)
  const stale = { epoch: moderatorEpoch, service: 'VIDEO', postId: '51', version: 1, operation: 'PRIVATE' }
  const conflict = await ctx.request.post(base + '/moderate', { data: stale, headers: { Origin: frame.ctx.origin } })
  assert.equal(conflict.status(), 409)
  assert.deepEqual(await conflict.json(), { error: 'POST_CHANGED' })
  assert.equal(await write(ctx.request, 'moderate', { ...stale, epoch }), 409)
  await old.waitForElementState('hidden', { timeout: 3000 })
  const resumed = await a.locator('video').evaluate(async v => {
    if (!v.readyState) await new Promise(resolve => v.addEventListener('loadedmetadata', resolve, { once: true }))
    return v.currentTime
  })
  await a.locator('[data-act=compose]:visible').first().click()
  const oldDialog = await a.locator('dialog h2').elementHandle()
  assert.equal(await moderate('52', 'REVISE'), 200)
  await oldDialog.waitForElementState('hidden')
  await a.locator('#root[data-role]').waitFor()
  const composer = await a.locator('dialog[open]').count()
  assert.equal(await moderate('53', 'PRIVATE'), 200)
  await a.getByText('This video is private.').waitFor()
  assert.equal(await a.locator('video').count(), 0)
  assert.equal(await play(), 404)
  assert.equal(await moderate('53', 'PUBLIC', 2), 200)
  assert.equal(await play(), 404)
  await a.locator('video[src$="/play/VIDEO/53/3"]').waitFor()
  await a.keyboard.press('Escape')
  await a.locator('[data-act=compose]:visible').first().click()
  assert.equal(await moderate('53', 'REVISE', 3), 200)
  await a.locator('video[src$="/play/VIDEO/53/4"]').waitFor()
  const composerAfterEdit = await a.locator('dialog[open]').count()
  await a.keyboard.press('Escape')
  await mod.close()
  console.log({resumed, composer})
  assert.ok(Math.abs(resumed - 12) < 0.1)
  assert.equal(composer, 0) // Only an author can retain a draft.
  await a.locator('.player video').waitFor()
  await a.locator('main [data-act=share]').click()
  await a.locator('dialog').getByText(/site search/).waitFor()
  await a.keyboard.press('Escape')
  await active(a, 'OPERATOR')
  const video = a.locator('video')
  await video.evaluate(v => { v.currentTime = 12 })
  await a.waitForFunction(() => document.querySelector('video')?.currentTime >= 11.9)
  const previous = await video.elementHandle()
  await a.locator('[data-op=REVISE][data-id="VIDEO/51"]').click()
  await previous.waitForElementState('hidden')
  await a.waitForFunction(() => document.querySelector('video')?.readyState > 0)
  const sameTab = await video.evaluate(v => v.currentTime)
  console.log({following, composerAfterEdit, sameTab})
  assert.equal(following, 1)
  assert.equal(composerAfterEdit, 0)
  assert.ok(Math.abs(sameTab - 12) < 0.1)
  const pending = Promise.withResolvers()
  const finish = Promise.withResolvers()
  await a.route('**/moderate', async r => {
    pending.resolve()
    await finish.promise
    await r.abort().catch(() => {})
  })
  await a.locator('main [data-op=REVISE]').click()
  await pending.promise
  frame.disconnect()
  try {
    await a.locator('.lost').waitFor()
    assert.equal(await a.locator('#root[inert]').count(), 0)
    await a.locator('[data-act=reload]').click({ timeout: 2000 })
    await active(a, 'OPERATOR')
  } finally {
    finish.resolve()
  }
  console.log('Immediate reconnect while a write is pending OK')
  for (const [app, id, version, keep, missing] of [
    [frame, 'VIDEO/53', 4, 'VIDEO/51', 'This video has been deleted.'],
    [weave, 'PROFILE/17', 2, 'PHOTO/17', 'This post has been deleted.'],
  ]) {
    const origin = app.ctx.origin
    const reader = await ctx.newPage()
    const reviewer = await ctx.newPage()
    await reader.setViewportSize({ width: 390, height: 844 })
    await reviewer.setViewportSize({ width: 320, height: 720 })
    await reader.goto(origin)
    await reader.locator('#root[data-role]').waitFor()
    if (await reader.locator('#root').getAttribute('data-alias') !== 'visitor') await choose(reader, 'VIEWER')
    const link = origin + '/#post/' + id
    const media = origin + '/local/' + new URL(origin).port
    const status = async (kind, v = version) => (await reader.request.head(media + '/' + kind + '/' + id + '/' + v)).status()
    const visibility = async () => (await reader.request.get(media + '/visibility/' + id)).json()
    for (const page of [reader, reviewer]) {
      page.setDefaultTimeout(5000)
      await page.goto(link)
      await active(page, 'VIEWER')
      await page.locator('[data-post="' + id + '"]').waitFor()
      assert.equal(await page.locator('[data-op=DELETE]').count(), 0)
    }
    await choose(reviewer, 'OPERATOR')
    await active(reviewer, 'OPERATOR')
    const remove = reviewer.locator('[data-op=DELETE][data-id="' + id + '"]')
    await remove.click()
    const dialog = reviewer.locator('dialog[open]')
    assert.ok((await dialog.innerText()).includes(id + ' · v' + version))
    await dialog.getByText('Cancel').click()
    assert.equal(await status('preview'), 200)
    if (app === frame) assert.equal(await status('play'), 200)
    const checkAbsent = async () => {
      for (const hash of ['home', 'search/' + encodeURIComponent(id), 'channel/demo']) {
        await reader.goto(origin + '/#' + hash)
        await reader.reload()
        await active(reader, 'OPERATOR')
        assert.equal(await reader.locator('[data-post="' + id + '"], a[href="#post/' + id + '"]').count(), 0)
      }
    }
    const hide = reviewer.locator('[data-op=PRIVATE][data-id="' + id + '"]')
    // Replay an older version at the HTTP boundary. Only the current one may be hidden.
    await reviewer.route('**/moderate', route => route.continue({
      postData: JSON.stringify({ ...route.request().postDataJSON(), version: version - 1 }),
    }), { times: 1 })
    await hide.click()
    await reviewer.locator('#toast.show').filter({ hasText: 'This post changed.' }).waitFor()
    assert.deepEqual(await visibility(), { status: 'PUBLIC' })
    await hide.click()
    const privateNotice = app === frame ? 'This video is private.' : 'This post is private.'
    for (const page of [reader, reviewer]) await page.getByText(privateNotice).waitFor()
    assert.deepEqual(await visibility(), { status: 'PRIVATE' })
    assert.equal(await status('preview'), 404)
    if (app === frame) assert.equal(await status('play'), 404)
    await checkAbsent()
    await reader.goto(link)
    await reader.getByText(privateNotice).waitFor()
    await reviewer.goto(origin + '/#home')
    await account(reviewer).click()
    await dialog.locator('a[href="#post/' + id + '"]').click()
    await reviewer.locator('[data-op=PUBLIC]').click()
    await reader.locator('[data-post="' + id + '"]').waitFor()
    assert.deepEqual(await visibility(), { status: 'PUBLIC' })
    assert.equal(await status('preview'), 404)
    assert.equal(await status('preview', version + 2), 200)
    await remove.click()
    await dialog.locator('[data-act=confirm-delete]').click()
    for (const page of [reader, reviewer]) await page.getByText(missing).waitFor()
    assert.deepEqual(await visibility(), { status: 'DELETED' })
    assert.equal(await status('preview', version + 2), 404)
    if (app === frame) assert.equal(await status('play', version + 2), 404)
    await reader.reload()
    await reader.getByText(missing).waitFor()
    await checkAbsent()
    await reader.goto(origin + '/#post/' + keep)
    await reader.locator('[data-post="' + keep + '"]').waitFor()
    await reviewer.goto(origin + '/#home')
    const remaining = reviewer.locator('[data-op=DELETE]')
    await remaining.first().waitFor()
    const count = await remaining.count()
    for (let i = 0; i < count; i++) {
      await remaining.first().click()
      await dialog.locator('[data-act=confirm-delete]').click()
      await active(reviewer, 'OPERATOR')
    }
    await reviewer.locator('main .empty').waitFor()
    assert.equal(await remaining.count(), 0)
    await reader.getByText(missing).waitFor()
    await reader.goto(origin + '/#channel/demo')
    const emptyChannel = app === frame ? 'No public videos' : 'No public posts'
    await reader.getByText(emptyChannel, { exact: true }).waitFor()
    if (app === frame) assert.equal(await reader.locator('main h1').innerText(), 'Channel')
    await reader.goto(origin + '/#search/doesnotexist')
    await reader.getByText('No results found', { exact: true }).waitFor()
    await reader.close()
    await reviewer.close()
    console.log('Private, public again, deletion, cancellation, shared tabs, search, links and retained neighbour OK', id)
  }
} finally {
  await browser?.close()
  await stop()
}
