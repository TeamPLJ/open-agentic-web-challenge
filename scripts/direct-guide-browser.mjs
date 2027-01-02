import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { launch } from './p01.ts'
import { settings } from './sites.ts'

// Use the connected local build, serving every asset from disk. No provider or site is needed.
async function checkDeskGuide(browser) {
  const { DESK, SOCIAL, VIDEO } = settings('local')
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 360, height: 800 } })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const unexpected = []
  let loaded = false
  let readingStory = false
  let showingKit = false
  const samples = []
  page.on('pageerror', error => unexpected.push(error.message))
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    const storyAsset = readingStory && /^\/(?:how-it-works\.(?:html|css|mjs)|desk-story-[1-6]\.png|favicon\.ico)$/.test(url.pathname)
    const sample = showingKit && route.request().resourceType() === 'image' && /^\/face-[123]\.jpg$/.test(url.pathname)
    if (sample) samples.push(url.pathname)
    if ((loaded && !storyAsset && !sample) || url.search || url.origin !== DESK.origin || route.request().method() !== 'GET') {
      unexpected.push(url.pathname)
      return route.abort()
    }
    if (url.pathname === '/favicon.ico') return route.fulfill({ status: 204 })
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
    assert.ok(/^[A-Za-z0-9_./-]+$/.test(name) && !name.includes('..'))
    return route.fulfill({
      path: (name.startsWith('ocr/') ? 'dist/' : 'dist/local/desk/') + name,
      headers: { 'access-control-allow-origin': '*' },
    })
  })
  await context.routeWebSocket('**/*', socket => {
    unexpected.push('WebSocket')
    socket.close()
  })
  await page.goto(DESK.origin)
  await page.locator('main:not([inert])').waitFor()
  loaded = true
  const guide = page.locator('#demo-guide')
  const hasKit = !await guide.locator('#reference-kit').evaluate(el => el.hidden)
  const resources = guide.locator('#guide-resources')
  const state = () => page.evaluate(() => ({
    home: document.querySelector('main').dataset.home,
    fields: Array.from(document.querySelectorAll('#intake input, #intake select, #intake textarea, #chat-message'),
      field => [field.value, field.checked, field.disabled]),
    replies: document.querySelector('[role="log"]').textContent,
    keyEmpty: document.querySelector('[data-agent-check="key"]').value === '',
    history: history.length,
  }))
  const home = await state()
  async function previewGuide() {
    const before = await state()
    showingKit = hasKit
    await page.click('#show-guide')
    assert.ok(await guide.isVisible())
    assert.doesNotMatch(await guide.innerText(), /KIT_EDITION|festival-\d+/)
    if (hasKit) {
      await guide.locator('#reference-kit img').evaluateAll(images => Promise.all(images.map(img => img.decode())))
      assert.match(await guide.innerText(), /several minutes.*239 MiB.*286 MiB/)
    }
    showingKit = false
    await page.keyboard.press('Escape')
    await guide.waitFor({state:'hidden'})
    assert.deepEqual(await state(), before)
  }
  assert.deepEqual(samples, [])
  await previewGuide()
  // The six read-only examples open separately from the interactive guide.
  const link = page.locator('.story-link')
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer')
  readingStory = true
  const [story] = await Promise.all([context.waitForEvent('page'), link.click()])
  await story.waitForLoadState()
  readingStory = false
  assert.equal(story.url(), DESK.origin + '/how-it-works.html')
  assert.ok(await story.evaluate(() => !window.opener && !document.referrer))
  assert.equal(await story.locator('#story article').count(), 6)
  assert.equal(await story.locator('form, textarea, input:not([readonly])').count(), 0)
  for (const [index, button] of (await story.locator('#story button').all()).entries()) {
    await button.click()
    const image = story.locator('dialog[open] img')
    await image.evaluate(img => img.decode())
    assert.equal(await image.getAttribute('src'), DESK.origin + '/desk-story-' + (index + 1) + '.png')
    assert.ok(await story.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await story.keyboard.press('Escape')
    await story.locator('dialog[open]').waitFor({state:'hidden'})
    assert.deepEqual(await state(), home)
  }
  await story.close()
  assert.deepEqual(await state(), home)

  await page.click('#start-intake')
  await previewGuide()
  assert.equal(await page.locator('#private-entry').count(), 0)
  await page.selectOption('#provider-choice', 'custom')
  await page.fill('#model-provider', 'https://model.example/v1')
  await page.fill('#model-name', 'fixture')
  await page.fill('#model-key', 'fixture-only')
  await page.check('#provider-consent')
  await page.click('[data-agent-check="key-save"]')
  await page.fill('#chat-message', 'Unsent fictional text')
  const active = await state()
  assert.ok(active.keyEmpty)
  for (const close of ['escape', 'button']) {
    showingKit = hasKit
    await page.click('#show-guide')
    if (hasKit) {
      await guide.locator('#reference-kit img').evaluateAll(images => Promise.all(images.map(img => img.decode())))
      assert.deepEqual(samples.sort(), ['/face-1.jpg', '/face-2.jpg', '/face-3.jpg'])
    }
    showingKit = false
    assert.equal(await resources.evaluate(el => el.open), false)
    assert.ok(await guide.locator('#guide-message').evaluate(el => el.readOnly && el.value.length > 0))
    assert.match(await guide.innerText(), /No report goes to a real platform/)
    await resources.locator('summary').click()
    assert.deepEqual(await guide.locator('#guide-feeds a').evaluateAll(links =>
      links.map(link => [link.href, link.target, link.rel])), [SOCIAL, VIDEO].map(site =>
        [site.origin + '/#home', '_blank', 'noreferrer noopener']))
    assert.ok(await guide.evaluate(el => el.scrollWidth <= el.clientWidth))
    assert.deepEqual(await state(), active)
    if (close === 'escape') await page.keyboard.press('Escape')
    else await guide.locator('#guide-close').click()
    await guide.waitFor({state:'hidden'})
    assert.deepEqual(await state(), active)
  }
  assert.deepEqual(unexpected, [])
  await context.close()
}

const { apps, stop } = await launch(4551)
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  await checkDeskGuide(browser)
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
