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
    await page.locator('.roles').waitFor()
    return page
  }
  const role = (page, id) => page.locator(`.roles [data-id="${id}"]`)
  const active = (page, id) => page.locator(`.roles [data-id="${id}"][aria-pressed=true]`).waitFor()
  const a = await open(frame)
  const b = await open(frame)
  await role(a, 'AUTHOR').click()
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
  await role(b, 'OPERATOR').click()
  await active(b, 'OPERATOR')
  // Let the shared worker deliver the account change before releasing the stale GET.
  await a.waitForTimeout(200)
  release.resolve()
  await a.locator('.roles, .lost').waitFor()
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
  await role(a, 'AUTHOR').click()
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
} finally {
  await browser?.close()
  await stop()
}
