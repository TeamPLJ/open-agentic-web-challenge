// Run after npm run build. Set LAYOUT_SHOTS to keep screenshots.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { launch } from './p01.ts'
import { settings } from './sites.ts'

const viewports = [
  [320, 568], [360, 640], [390, 844], [568, 320], [740, 600],
  [741, 600], [768, 1024], [844, 390], [1024, 768], [1440, 900],
]
const save = process.env.LAYOUT_SHOTS
if (save) mkdirSync(save, { recursive: true })
const desk = settings('standalone').DESK.origin
const { apps: [weave, frame], stop } = await launch(4831)
const connected = settings('local').DESK.origin
const origins = { desk, connected, weave: weave.ctx.origin, frame: frame.ctx.origin }
const errors = []
let checked = 0

// Evaluate in the page, excluding closed disclosures and intentionally scrollable strips.
function inspect() {
  const scope = document.querySelector('dialog[open]') || document.body
  const failures = []
  if (document.documentElement.scrollWidth > innerWidth) failures.push('page overflow')
  if (scope.scrollWidth > scope.clientWidth) failures.push('content overflow')
  for (const el of scope.querySelectorAll('input, textarea, select, button, a, summary')) {
    if (!el.getClientRects().length || el.classList.contains('skip')) continue
    if (!el.matches('summary') && el.closest('details:not([open])')) continue
    const box = el.getBoundingClientRect()
    const id = el.id || el.dataset.act || el.name || el.className || el.tagName
    if (!el.textContent.trim() && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')
        && !el.labels?.length && !el.title && !el.querySelector('img[alt]')) failures.push('missing label ' + id)
    if ((box.left < -1 || box.right > innerWidth + 1) && !el.closest('.profiles, .tags')) failures.push('outside ' + id)
    // Local target size for the two standalone controls. Inline text links are separate.
    if (el.matches('[data-act=back], details.help > summary') && Math.min(box.height, box.width) < 36) {
      failures.push('small target ' + id + ' ' + box.width + '×' + box.height)
    }
  }
  const error = document.querySelector('#seek-error:not(:empty)')
  const input = document.querySelector('#seek-form input')
  if (error && input) {
    const msg = error.getBoundingClientRect()
    const field = input.getBoundingClientRect()
    if (msg.top < field.bottom && msg.bottom > field.top && msg.left < field.right && msg.right > field.left) {
      failures.push('time error covers input')
    }
  }
  return failures
}

async function check(page, area, name) {
  const { width, height } = page.viewportSize()
  const failures = await page.evaluate(inspect)
  if (failures.length) errors.push({ area, name, width, height, failures })
  if (save && [320, 390, 768, 1440].includes(width)) {
    await page.screenshot({ path: resolve(save, [area, name, width].join('-') + '.png'), animations: 'disabled' })
  }
  checked++
}

async function checkEntrySizes(page) {
  const original = page.viewportSize()
  let previous
  for (const width of [320, 375, 390, 430, 500, 568, 600, 608, 609, 640, 660, 681, 697, 740, 760, 761, 768, 820, 960, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 568 })
    const result = await page.evaluate(async () => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect()
      await document.querySelector('.welcome-art').decode()
      const art = rect('.welcome-art')
      const body = rect('#welcome p')
      // The artwork fades at the left edge on desktop and the bottom on mobile.
      const start=rect('#start-intake')
      return {
        centerVisible: document.elementFromPoint(start.x+start.width/2, start.y+start.height/2)?.id === 'start-intake',
        width: art.width, fraction: art.width / rect('#welcome').width,
        clear: art.top + art.height * .8 <= body.top || art.left + art.width * .35 >= body.right,
        header: rect('header').height, start: rect('#start-intake').bottom,
        overflow: document.documentElement.scrollWidth > innerWidth,
      }
    })
    const note = width + 'px ' + JSON.stringify(result)
    assert.ok(result.fraction > .33 && result.fraction < .55, note)
    assert.ok(result.clear && !result.overflow, note)
    assert.ok(result.header < 150 && result.start < 568 && result.centerVisible, note)
    if (width === 609) assert.ok(Math.abs(result.width - previous.width) < 4, note)
    previous = result
  }
  await page.setViewportSize(original)
}

const active = el => document.activeElement === el

async function checkDesk(page) {
  const focused = selector => page.locator(selector + ':focus').waitFor()
  const enter = selector => page.locator(selector).press('Enter')
  const escape = () => page.keyboard.press('Escape')
  await enter('#show-guide')
  await focused('#guide-close')
  await check(page, 'desk', 'guide-home')
  await escape()
  await focused('#show-guide')
  await enter('#data-link')
  await focused('#return-data')
  await check(page, 'desk', 'retention')
  await enter('#return-data')
  await focused('#data-link')
  assert.ok(await page.isHidden('#retention'))

  await enter('#start-intake')
  assert.equal(await page.inputValue('#provider-choice'), '')
  assert.ok(await page.isVisible('#model-key'))
  assert.ok(await page.isHidden('[data-agent-check="key-save"]'))
  await page.selectOption('#provider-choice', 'custom')
  await page.locator('#setup[open] #model-name').waitFor()
  await enter('details.help > summary')
  await page.locator('details.help[open]').waitFor()
  await check(page, 'desk', 'model-help')
  await escape()
  await focused('details.help > summary')
  assert.equal(await page.locator('details.help[open]').count(), 0)
  await page.fill('#model-provider', 'https://model.example/v1')
  await page.fill('#model-name', 'fixture')
  await page.fill('#model-key', 'layout-fixture')
  await check(page, 'desk', 'setup')
  assert.ok(!await page.isChecked('#provider-consent'))
  await page.check('#provider-consent')
  await page.click('[data-agent-check="key-save"]')
  await focused('#chat-message')
  await enter('#show-guide')
  await page.locator('#demo-guide[open]').waitFor()
  await focused('#guide-close')
  await enter('#guide-resources summary')
  await page.locator('#guide-offline').waitFor()
  await check(page, 'desk', 'guide')
  await escape()
  await focused('#show-guide')
  await page.fill('#chat-message', 'Fictional private draft')
  await check(page, 'desk', 'compose')
  if (page.viewportSize().width === 390) {
    // close() restores focus immediately, but the close event runs later.
    // Move to Home in between, as a fast keyboard user can do.
    const target = await page.evaluate(() => new Promise(resolve => {
      const guide = document.querySelector('#demo-guide')
      document.querySelector('#show-guide').click()
      if (!guide.open) throw Error('Guide did not open')
      guide.addEventListener('close', () => resolve(document.activeElement.id), { once: true })
      document.querySelector('#guide-close').click()
      document.querySelector('#back-home').focus()
    }))
    assert.equal(target, 'back-home')
    await page.keyboard.press('Enter')
  } else await enter('#back-home')
  await page.locator('#home-dialog[open]').waitFor()
  await check(page, 'desk', 'keep-case')
  await enter('#park-case')
  await focused('#resume-case')
  assert.ok(await page.isHidden('#chat-message'))
  await check(page, 'desk', 'parked')
  await enter('#resume-case')
  assert.equal(await page.inputValue('#chat-message'), 'Fictional private draft')

  assert.equal(await page.locator('#private-entry').count(), 0)
  assert.ok(await page.isHidden('#intake'))
}

async function checkCase(page) {
  const focused = selector => page.locator(selector + ':focus').waitFor()
  const enter = selector => page.locator(selector).press('Enter')
  const step = async (value, target) => {
    await page.waitForFunction(name => document.querySelector('#case-jump').value === name, value)
    await focused(target)
    const selected = page.locator('#case-jump option:checked')
    assert.equal(await selected.getAttribute('aria-current'), 'step')
    assert.match(await selected.innerText(), / · (Visited|Done)$/)
  }
  const jump = async value => {
    if (!await page.isVisible('#case-jump')) await enter('#steps-menu summary')
    await page.selectOption('#case-jump', value)
  }
  await page.click('#start-intake')
  await page.selectOption('#provider-choice', 'custom')
  await page.fill('#model-provider', 'https://model.example/v1')
  await page.fill('#model-name', 'fixture')
  await page.fill('#model-key', 'layout-fixture')
  await page.check('#provider-consent')
  await page.click('[data-agent-check="key-save"]')
  await page.fill('#chat-message', 'Check a private photo on Weave.')
  await enter('#chat-message')
  await page.locator('#local-choices button').first().waitFor()
  await page.fill('#chat-message', 'Fictional private draft')
  await jump('eligibility')
  await step('eligibility', '#device-field')
  assert.equal(await page.inputValue('#device-field'), 'subject')
  assert.ok(await page.isHidden('[name=subject]'))
  await check(page, 'connected', 'intake')
  await enter('#apply-device')
  await focused('#apply-device')
  assert.match(await page.innerText('#device-effect'), /Choose an answer/)
  assert.equal(await page.inputValue('[name=subject]'), '')
  await check(page, 'connected', 'invalid')
  await enter('#step-forward')
  await step('region', '#device-field')
  assert.equal(await page.inputValue('#device-field'), 'region')
  await enter('#step-back')
  await step('eligibility', '#device-field')
  await page.goBack()
  await step('region', '#device-field')
  await page.goForward()
  await step('eligibility', '#device-field')
  await page.selectOption('#device-value', 'SELF_ADULT')
  await enter('#apply-device')
  assert.equal(await page.inputValue('[name=subject]'), 'SELF_ADULT')
  await jump('region')
  await page.selectOption('#device-value', 'US')
  await enter('#apply-device')
  assert.equal(await page.inputValue('[name=region]'), 'US')
  await jump('setup')
  await step('setup', '#setup > summary')
  assert.equal(await page.inputValue('#model-name'), 'fixture')
  assert.equal(await page.locator('#model-key').count(), 1)
  assert.ok(await page.locator('#step-forward').evaluate(button => {
    const box = button.getBoundingClientRect()
    return box.top >= 0 && box.bottom <= innerHeight
  }))
  await check(page, 'connected', 'saved-setup')
  await enter('#step-forward')
  await step('compose', '#chat-message')
  assert.equal(await page.inputValue('#chat-message'), 'Fictional private draft')
  await jump('harm')
  await step('harm', '#device-field')
  assert.equal(await page.inputValue('#device-field'), 'reason')
  const issue = page.locator('#device-control [value=NCII]')
  await issue.focus()
  const checked = await issue.isChecked()
  await page.keyboard.press('Space')
  assert.equal(await issue.isChecked(), !checked)
  if (checked) await page.keyboard.press('Space')
  await enter('#apply-device')
  await jump('privacy')
  await page.selectOption('#device-value', 'yes')
  await enter('#apply-device')
  await jump('permission')
  await step('permission', '#lookup-options [name=SOCIAL]')
  await page.check('#lookup-options [name=SOCIAL]')
  await check(page, 'connected', 'visited-step')
  await enter('#return-chat')
  await page.locator('#local-choices').getByRole('button', { name: 'Review investigation' }).click()
  await page.locator('#local-choices').getByRole('button', {name:'Connect Weave', exact:true}).waitFor()
  await jump('permission')
  await enter('#return-board')
  await page.locator('#case-board [data-site="SOCIAL"]').getByText('No active search permission').waitFor()
  await focused('#case-board')
  await check(page, 'connected', 'permissions')
  await enter('#edit-intake')
  await page.waitForFunction(() => !document.querySelector('#intake').hidden)
  assert.equal(await page.inputValue('[name=subject]'), 'SELF_ADULT')
  assert.equal(await page.inputValue('[name=region]'), 'US')
  assert.ok(await page.isChecked('[value=NCII]'))
  assert.equal(await page.locator('#site-access button').count(), 0)
  assert.ok(await page.isHidden('#case-board'))
}

async function checkSite(page, area) {
  await page.locator('[data-act=guide]:visible').first().click({timeout:5000})
  await page.locator('dialog[open] .dialog-body.guide').waitFor()
  await check(page, area, 'guide')
  await page.keyboard.press('Escape')
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  const account = page.locator('[data-act=accounts]:visible')
  await account.press('Enter')
  await page.locator('dialog[open]').waitFor()
  await check(page, area, 'account')
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  assert.ok(await account.evaluate(el => document.activeElement === el))
  const fromFeed = page.locator(area === 'weave' ? 'main a.picture' : 'main a.thumb').last()
  const postHash = await fromFeed.getAttribute('href')
  await fromFeed.press('Enter')
  await page.locator('#root[data-page=post]').waitFor()
  await page.locator('[data-act=back]:visible').first().click()
  await page.locator('#root[data-page=home]').waitFor()
  await page.waitForFunction(hash => document.activeElement.getAttribute('href') === hash, postHash)
  const id = area === 'weave' ? 'PHOTO/17' : 'VIDEO/51'
  await page.goto(origins[area] + '/#post/' + id)
  await page.locator('#root[data-page=post] [data-act=more][data-id="' + id + '"]:visible').first().waitFor()
  await check(page, area, 'post')
  if (area === 'weave') {
    await page.locator('button.picture-full').press('Enter')
    await page.locator('dialog[open] img.full-preview').evaluate(el => el.decode())
    assert.equal(await page.locator('dialog .full-preview').evaluate(el => getComputedStyle(el).objectFit), 'contain')
    assert.ok(await page.locator('dialog[open] [data-act=close]').evaluate(active))
    await check(page, area, 'enlarged')
    await page.keyboard.press('Escape')
    assert.ok(await page.locator('button.picture-full').evaluate(el => document.activeElement === el))
  }
  if (area === 'frame') {
    await page.fill('#seek-form [name=time]', '99:99')
    await page.locator('#seek-form input').press('Enter')
    await page.locator('#seek-error').filter({ hasText: 'MM:SS' }).waitFor()
    assert.equal(await page.getAttribute('#seek-form input', 'aria-invalid'), 'true')
    assert.ok(await page.locator('#seek-form input').evaluate(active))
    await check(page, area, 'time-error')
    await page.waitForFunction(() => Number.isFinite(document.querySelector('video')?.duration))
    await page.fill('#seek-form [name=time]', '00:12')
    await page.locator('#seek-form input').press('Enter')
    await page.waitForFunction(() => document.querySelector('video')?.currentTime >= 11.9)
    assert.equal(await page.getAttribute('#seek-form input', 'aria-invalid'), null)
    assert.ok(await page.locator('video').evaluate(active))
  }
  await page.goto(origins[area] + '/#report/' + id + '/999999')
  await page.getByText('Report guide unavailable', { exact: true }).waitFor()
  assert.ok(await page.locator('dialog[open] [data-act=close]').evaluate(el => document.activeElement === el))
  await check(page, area, 'missing')
  await page.keyboard.press('Escape')
}

let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const context = await browser.newContext({ locale: 'en-US', reducedMotion: 'reduce', serviceWorkers: 'block' })
  context.setDefaultTimeout(10000)
  // The desk verifies its configured HTTPS origin. Serve its built files locally.
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === origins.weave || url.origin === origins.frame) return route.continue()
    if (url.origin !== desk && url.origin !== connected) {
      errors.push('unexpected network')
      return route.abort()
    }
    if (url.pathname === '/favicon.ico') return route.fulfill({ status: 204 })
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
    assert.ok(/^[A-Za-z0-9_./-]+$/.test(name) && !name.includes('..'))
    return route.fulfill({
      path: resolve(name.startsWith('ocr/') ? 'dist' : url.origin === connected ? 'dist/local/desk' : 'dist/desk', name),
      headers: { 'access-control-allow-origin': '*' },
    })
  })
  for (const [area, origin] of Object.entries(origins)) {
    const page = await context.newPage()
    page.on('pageerror', e => errors.push(e.message))
    if (area === 'connected') await page.route('https://model.example/v1/chat/completions', route => {
      const headers = { 'access-control-allow-origin': connected, 'access-control-allow-headers': 'authorization,content-type' }
      if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers})
      const { messages } = route.request().postDataJSON()
      const system = messages[0].content
      assert.ok(!JSON.stringify(messages).includes('Fictional private draft'))
      let answer
      if (system.includes('You are Intake.')) answer = {delegate:'Planner',intent:'investigate'}
      else if (system.includes('You are Planner.')) answer = {reply:'Let’s check.',suggestions:['INTIMATE'],questions:['subject','region','intimate'],
        search:'scope:Weave:face',prompt:{question:'subject',reply:'An adult acting for yourself?',actions:['Yes','No']}}
      else {
        const data = JSON.parse(messages.at(-1).content)
        answer = {question:data.step, actions:data.choices, reply:'Please review this step.'}
      }
      return route.fulfill({headers, json: {choices:[{message:{content:JSON.stringify(answer)}}]}})
    })
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height })
      await page.goto(origin)
      await page.locator(area === 'desk' || area === 'connected' ? 'main:not([inert])' : '#root[data-role]').waitFor()
      await page.locator('main img').first().evaluate(e => e.decode())
      if (area === 'desk' && width === 320) await checkEntrySizes(page)
      await check(page, area, 'home')
      if (area === 'desk') await checkDesk(page)
      else if (area === 'connected') await checkCase(page)
      else await checkSite(page, area)
      console.log('checked', area, width, height)
    }
    await page.close()
  }
  console.log(JSON.stringify({ checked, errors }))
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await stop()
}
