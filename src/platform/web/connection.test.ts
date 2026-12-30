import assert from 'node:assert/strict'
import test from 'node:test'
import { connectionPanel, connectionStatus, demoAccounts } from './view.mjs'

for (const [site, name] of [['SOCIAL', 'Weave'], ['VIDEO', 'Frame']]) {
  test(name + ' 112 offers Close and return only after Desk confirmation', () => {
    const login = { site, role: 'VIEWER', alias: 'visitor' }
    const status = (phase: string) => connectionStatus(login, 'Viewer', phase)
    const idle = status('idle')
    const waiting = status('waiting')
    const connected = status('connected')
    const ended = status('ended')
    for (const html of [idle, waiting, connected, ended]) {
      assert.match(html, /Signed in as <strong>@visitor<\/strong> · Viewer/)
      assert.doesNotMatch(html, /@guest|@mod|@demo|@orbit|@riley|SYNTHETIC|IMPERSONATION/)
    }
    for (const html of [idle, waiting, ended]) {
      assert.match(html, /data-act="return-desk" hidden/)
      assert.doesNotMatch(html, /Connected successfully|original Desk tab/)
    }
    assert.ok(idle.includes('Connect ' + name))
    assert.match(waiting, /Connecting to Desk…/)
    assert.match(connected, /Connected successfully/)
    assert.match(connected, /Connected successfully\. You can close this window\./)
    assert.match(connected, /doesn’t send a report/)
    assert.match(connected, /data-act="return-desk">Close and return to Desk/)
    assert.match(connected, /select your original Desk tab/)
    const retained = connectionStatus(login, 'Viewer', 'connected', true)
    assert.match(retained, /Keep this window open/)
    assert.match(retained, /data-act="return-desk">Return to Desk/)
    assert.doesNotMatch(retained, /Close and return|close this window/i)
    assert.doesNotMatch(connected, /Closing this window disconnects|Keep this window open/)
    assert.match(ended, /Desk connection ended/)
    assert.doesNotMatch(ended, /Keep this window open/)
    for (const html of [connected, ended]) assert.ok(html.includes('Reconnect ' + name))
  })
}

test('test accounts stay in a separate dialog, with the switch prominent only for non-viewers', () => {
  for (const account of demoAccounts) {
    const panel = connectionPanel(account, '<button data-act="guide">Demo guide</button>')
    assert.match(panel, /aria-live="polite" aria-atomic="true"/)
    assert.equal(panel.match(/data-act="accounts"/g)?.length, 1)
    assert.match(panel, /data-act="accounts" aria-haspopup="dialog"/)
    assert.match(panel, /Test accounts/)
    assert.match(panel, /Demo guide/)
    assert.doesNotMatch(panel, /data-act="role"|@/)
    assert.match(panel, /different account/)
    assert.match(panel, /out of reports for this case/)
    assert.match(panel, /doesn’t sign you in or prove ownership/)
    const primary = panel.slice(0, panel.indexOf('</section>'))
    assert.equal(primary.includes('data-act="accounts"'), account.role !== 'VIEWER')
    const login = { ...account, site: 'SOCIAL' }
    const status = connectionStatus(login, account.role, 'connected')
    assert.ok(status.includes('@' + account.alias))
    if (account.role === 'VIEWER') assert.match(status, /Connected successfully/)
    else {
      assert.match(status, /Choose a Viewer in Test accounts/)
      assert.match(status, /data-act="return-desk" hidden/)
      assert.doesNotMatch(status, /Connected successfully/)
    }
  }
})
