import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { launch } from './p01.ts'

const { apps, stop } = await launch(4531)
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  for (const { ctx: { site, origin } } of apps) {
    const frame = site === 'VIDEO'
    const page = await browser.newPage({ viewport: { width: frame ? 1180 : 390, height: 800 } })
    page.setDefaultTimeout(4500)
    await page.goto(origin)
    const account = page.locator('[data-act=accounts]:visible').first()
    const open = async action => {
      await account.click()
      await page.locator('dialog [data-act=' + action + ']').click()
    }
    await account.waitFor()
    const base = origin + '/local/' + new URL(origin).port + '/work/'
    const view = await page.request.get(base + 'context')
    const report = await page.request.post(base + 'report', {
      headers: { Origin: origin, 'If-Match': view.headers().etag },
      data: { postId: frame ? '51' : '17', formId: frame ? 'Y1' : 'F1', category: 'NCII', requestId: 'Q1' },
    })
    assert.equal((await report.json()).code, 'PENDING')
    await open('status')
    const input = page.locator('#request-id')
    const output = page.locator('.report-status [role=status]')
    let lookups = 0
    page.on('request', r => { if (r.url() === base + 'status') lookups++ })
    async function check(expected, count = 1, id = 'Q1') {
      const before = lookups
      await input.fill('')
      await input.fill(id)
      await page.locator('dialog button[type=submit]').click()
      await output.getByText(expected).first().waitFor()
      assert.equal(lookups - before, count)
      assert.equal(await input.inputValue(), id)
      assert.equal(await page.locator('dialog[open]').evaluate(d => d.scrollWidth <= d.clientWidth), true)
    }
    const once = (path, handler) => page.route(base + path, handler, { times: 1 })
    const reject = status => route => route.fulfill({ status, json: {} })
    const context = await page.request.get(base + 'status-context')
    const login = await context.json()
    await once('status-context', r => r.fulfill({ response: context, json: { ...login, epoch: login.epoch + 1 } }))
    await check(/session changed/, 0)
    await once('status-context', reject(403))
    await check(/verify access/, 0)
    await once('status', reject(403))
    await check(/verify access/)
    await once('status', reject(412))
    await check(/session changed/)
    await once('status', r => r.abort())
    await check(/same request ID/)
    await once('status', r => r.fulfill({ json: { code: 'LOOKUP_FAILED' } }))
    await check(/same request ID/)
    await check(/No report found/, 1, 'Q2')
    await check(/In review/)
    await page.keyboard.press('Escape')
    await account.click()
    await page.locator('dialog [data-id=OPERATOR]').click()
    await page.locator('#root[data-role=OPERATOR]').waitFor({ state: 'attached' })
    for (const [status, expected] of [[412, /post list changed/], [403, /moderator access/], [0, /unconfirmed/]]) {
      await open('reports')
      await once('transition', status ? reject(status) : r => r.abort())
      await page.locator('dialog [value=RESOLVED]').click()
      await page.locator('.review-list').getByText(expected).waitFor()
      await page.keyboard.press('Escape')
    }
    const { queue } = await (await page.request.get(base + 'queue')).json()
    assert.deepEqual(queue.map(row => [row.code, row.revision]), [['PENDING', 1]])
    console.log(site, 'status, access, stale session, retry, moderation conflict and lost response OK')
    await page.close()
  }
} finally {
  await browser?.close()
  await stop()
}
