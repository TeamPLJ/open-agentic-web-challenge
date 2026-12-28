import assert from 'node:assert/strict'
import test from 'node:test'
import { connectionPanel, connectionStatus, demoAccounts } from './view.mjs'

for (const [site, name] of [['SOCIAL', 'Weave'], ['VIDEO', 'Frame']]) {
  test(name + ' offers Return to Desk only while connected and explains how to reconnect', () => {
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
      assert.doesNotMatch(html, /Connected to Desk|original Desk tab/)
    }
    assert.ok(idle.includes('Connect ' + name))
    assert.match(waiting, /Connecting to Desk…/)
    assert.match(connected, /Connected to Desk/)
    assert.match(connected, /open so Desk can check your login/)
    assert.match(connected, /doesn’t send a report/)
    assert.match(connected, /data-act="return-desk">Return to Desk/)
    assert.match(connected, /switch to your original Desk tab/)
    assert.ok(connected.includes('Closing this window disconnects ' + name))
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
    if (account.role === 'VIEWER') assert.match(status, /Connected to Desk/)
    else {
      assert.match(status, /Choose a Viewer in Test accounts/)
      assert.match(status, /data-act="return-desk" hidden/)
      assert.doesNotMatch(status, /Connected to Desk/)
    }
  }
})
