import assert from 'node:assert/strict'
import { createLinks, openSite } from './local-flow.mjs'

const widths = [320, 390, 768, 1440]
async function fit(page, controls) {
  const result = await page.evaluate(selector => ({
    overflow: document.documentElement.scrollWidth - innerWidth,
    small: [...document.querySelectorAll(selector)].filter(el => {
      const box = el.getBoundingClientRect()
      return box.width && box.height && (box.width < 43.9 || box.height < 43.9)
    }).map(el => el.getAttribute('data-act') ?? el.name ?? el.id),
  }), controls)
  assert.ok(result.overflow <= 1, page.url() + ' overflow ' + result.overflow)
  assert.deepEqual(result.small, [], page.url())
}

export async function checkPeerLayout(browser, sites) {
  const context = await browser.newContext()
  context.setDefaultTimeout(10000)
  try {
    const page = await context.newPage()
    const active = el => el === document.activeElement
    const buttons = '[data-act=back], [data-act=more], .actions button, .viewer-actions button, .bottom button, .bottom a'
    for (const width of widths) {
      await page.setViewportSize({width, height: 844})
      await page.goto(sites.SOCIAL.origin)
      const link = page.locator('main a.picture').nth(3)
      await link.waitFor()
      await fit(page, buttons)
      const y = await link.evaluate(el => {
        el.scrollIntoView({block: 'center'})
        el.focus({preventScroll: true})
        return scrollY
      })
      assert.ok(y > 0)
      await page.keyboard.press('Enter')
      const expand = page.locator('[data-act=expand]')
      await expand.waitFor()
      await fit(page, buttons)
      await expand.press('Enter')
      const preview = page.locator('dialog .full-preview')
      await preview.waitFor()
      assert.equal(await preview.evaluate(el => getComputedStyle(el).objectFit), 'contain')
      assert.ok(await page.locator('dialog [data-act=close]').evaluate(active))
      await page.keyboard.press('Escape')
      assert.ok(await expand.evaluate(active))
      await page.locator('[data-act=back]').click()
      await link.waitFor()
      assert.ok(await link.evaluate(active))
      assert.ok(Math.abs(await page.evaluate(() => scrollY) - y) <= 2)

      await page.goto(sites.VIDEO.origin)
      const thumb = page.locator('a.thumb[href="#post/VIDEO/51"]')
      await thumb.click()
      const input = page.locator('#seek-form input')
      await input.fill('99:99')
      await input.press('Enter')
      const hint = page.locator('#seek-error')
      await hint.waitFor()
      assert.ok(await input.evaluate(active))
      assert.equal(await input.getAttribute('aria-invalid'), 'true')
      assert.equal(await page.locator('#toast.show').count(), 0)
      assert.ok(await hint.evaluate(el => {
        const box = el.getBoundingClientRect()
        const lower = document.querySelector('.bottom').getBoundingClientRect().top || innerHeight
        return box.top >= document.querySelector('.top').getBoundingClientRect().bottom && box.bottom <= lower
      }))
      await fit(page, buttons + ', #seek-form input, #seek-form button')
      await page.waitForFunction(() => Number.isFinite(document.querySelector('video')?.duration))
      await input.fill('00:12')
      await input.press('Enter')
      await page.waitForFunction(() => document.querySelector('video')?.currentTime >= 11.9)
      assert.equal(await input.getAttribute('aria-invalid'), null)
      assert.ok(await page.locator('video').evaluate(active))
      await page.locator('[data-act=back]').click()
      await thumb.waitFor()
      assert.ok(await thumb.evaluate(active))
    }
    await page.goto(sites.DESK.origin)
    const links = await createLinks(page)
    for (const purpose of ['login', 'lookup']) {
      for (const site of ['SOCIAL', 'VIDEO']) {
        const {tab} = await openSite(page, links, site, purpose)
        await tab.setViewportSize({width: 320, height: 720})
        const back = tab.locator('[data-act=return-desk]')
        await back.waitFor()
        await fit(tab, '.connection button')
        assert.equal(await back.innerText(), purpose === 'login' ? 'Return to Desk' : 'Close and return to Desk')
        if (purpose === 'login') {
          await back.click()
          assert.equal(tab.isClosed(), false)
          await tab.close()
        } else {
          // In headless mode direct window focus can be refused. Complete
          // the same return by focusing the original tab if needed.
          const closed = tab.waitForEvent('close')
          await back.click()
          await page.bringToFront()
          await closed
        }
        assert.equal(await page.evaluate(({links, site}) => links.state(site), {links, site}), 'connected')
        assert.equal(await page.evaluate(({links, site}) => links.sessions.has(site), {links, site}), true)
        assert.equal(await page.evaluate(({links, site}) => !!links.demoView(site), {links, site}), purpose === 'lookup')
      }
      await page.evaluate(links => links.reset(), links)
    }
    await links.dispose()
    console.log('PASS Weave and Frame: detail, focus, scroll, inline time feedback and Desk return.')
  } finally { await context.close() }
}
