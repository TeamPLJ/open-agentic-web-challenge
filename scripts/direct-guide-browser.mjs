import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { launch } from './p01.ts'

const { apps, stop } = await launch(4551)
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  for (const { ctx: { site, origin, db } } of apps) {
    const frame = site === 'VIDEO'
    const name = frame ? 'Frame' : 'Weave'
    const id = frame ? 'VIDEO/51' : 'PROFILE/17'
    const other = frame ? 'VIDEO/52' : 'PHOTO/17'
    const [service, postId] = id.split('/')
    const versionOf = target => db.rows().find(row => row.service + '/' + row.postId === target).version
    const initial = versionOf(id)
    const base = origin + '/local/' + new URL(origin).port

    // Both actions must use the same visitor space. A second visitor is isolated.
    // Switch roles through the private API after exercising the viewer menus.
    const mod = await browser.newContext()
    const write = async (path, data) => {
      const response = await mod.request.post(base + path, { headers: { Origin: origin }, data })
      assert.ok(response.ok(), path + ' ' + response.status())
    }
    await write('/session')
    const queue = async () => (await (await mod.request.get(base + '/work/queue')).json()).queue
    const page = await mod.newPage()
    await page.setViewportSize({width:frame ? 1180 : 360, height:800})
    page.setDefaultTimeout(5000)
    const unexpected = []
    const media = []
    page.on('pageerror', error => unexpected.push(error.message))
    page.on('request', request => {
      const url = new URL(request.url())
      if (/\/(preview|play)\//.test(url.pathname)) media.push(url.pathname)
      if (request.url() === base + '/session' && request.method() === 'POST' && !request.postData()) return
      if (url.origin !== origin || url.search || request.method() !== 'GET' || url.pathname.includes('/work/'))
        unexpected.push(request.method() + ' ' + request.url())
    })
    const dialog = page.getByRole('dialog')
    const change = hash => page.evaluate(next => new Promise(resolve => {
      window.addEventListener('hashchange', () => resolve(), { once: true })
      location.hash = next
    }), hash)
    async function guide(key, version = versionOf(key)) {
      await dialog.getByText('How to report on ' + name, { exact: true }).waitFor()
      await dialog.getByText(key + ' · v' + version + ' · @').waitFor()
      assert.equal(await dialog.locator('li').count(), 3)
      assert.equal(await dialog.locator('form, input, textarea, a, img, video').count(), 0)
      assert.equal(await dialog.getByRole('button').count(), 1)
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
      const notice = await dialog.locator('footer').innerText()
      assert.match(notice, /Demo only/)
      assert.match(notice, /fictional service for a competition demo/)
      assert.match(notice, /No real report is filed and no information is sent to any outside organization/)
      return dialog.innerText()
    }
    async function unavailable() {
      await dialog.getByText('Report guide unavailable').waitFor()
      assert.equal(await dialog.locator('ol, strong, form').count(), 0)
      assert.doesNotMatch(await dialog.innerText(), /PROFILE\/|PHOTO\/|VIDEO\/|@|untrusted/)
    }
    await page.goto(origin + '/#report/' + id + '/' + initial)
    const expected = await guide(id).catch(async error => {
      console.error(await page.locator('body').innerText(), unexpected)
      throw error
    })
    await change('report/' + other + '/' + versionOf(other))
    await guide(other)
    for (const bad of [id + '/' + (initial + 1), id + '/01', id + '/1/untrusted', frame ? 'PROFILE/17/1' : 'VIDEO/51/1']) {
      await change('report/' + bad)
      await unavailable()
    }
    assert.deepEqual(media, [])
    await page.keyboard.press('Escape')
    await page.waitForURL('**/#home')
    async function menu() {
      await page.getByRole('button', { name: 'More options for ' + id, exact: true }).click()
      await dialog.getByRole('button', { name: 'Report', exact: true }).click()
      assert.equal(await guide(id), expected)
    }
    await menu()
    await dialog.getByRole('button', { name: 'Close' }).click()
    await change('post/' + id)
    await menu()
    await change('report/' + id + '/' + initial)
    await write('/role', { identity: 'OPERATOR', epoch: 1 })
    await page.locator('#root[data-role="OPERATOR"]').waitFor({state:'attached'})
    await guide(id)
    assert.deepEqual(await queue(), [])
    await write('/moderate', { service, postId, operation: 'REVISE', version: initial, epoch: 2 })
    await unavailable()
    await change('report/' + id + '/' + (initial + 1))
    await guide(id, initial + 1)
    await write('/moderate', { service, postId, operation: 'PRIVATE', version: initial + 1, epoch: 2 })
    await unavailable()
    await page.reload()
    await unavailable()
    assert.deepEqual(unexpected, [])
    assert.deepEqual(await queue(), [])
    console.log(name, 'direct links, menus, stale and hidden posts, no submissions OK')
    await page.close()
    await mod.close()
  }
} finally {
  await browser?.close()
  await stop()
}
