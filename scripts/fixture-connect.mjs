import assert from "node:assert/strict";

// A local fixture only. Saving does not send a request. Tests that exercise
// messaging must intercept this reserved destination before submitting.
export async function connectFixture(page, provider="https://model.example/v1") {
  await page.waitForSelector("main:not([inert])");
  if (await page.isVisible("#start-intake")) await page.click("#start-intake");
  await page.selectOption("#provider-choice","custom");
  await page.fill("#model-provider",provider);
  await page.fill("#model-name","simulation");
  await page.fill("#model-key","fixture-only");
  assert.equal(await page.isChecked("#provider-consent"),false);
  await page.check("#provider-consent");
  await page.click('[data-agent-check="key-save"]');
  await page.waitForSelector("#chat-message");
}

// Panel integration fixtures supply a synthetic proposal at the same register
// boundary as chat. Leave all panel validation, permissions and I/O in place.
// Actual visitor navigation is covered separately by the chat and layout tests.
export function panelFixture(source, { listOnly = false, keepThread = false } = {}) {
  // Keep the step narrator out of isolated panel tests. List-only tests
  // exercise the built-in list/photo reader, without any model decisions.
  const thread = "main.dataset.thread = String(!!network && canAsk && !manual);";
  assert.equal(source.split(thread).length,2);
  if (!keepThread) source=source.replace(thread,'main.dataset.thread = "false";');
  if (listOnly) {
    assert.equal(source.split("useProvider: true").length,2);
    source=source.replace("useProvider: true","useProvider: false");
  }
  const callback = "receive = callback;";
  const mode = 'if (!network && travel.view() === "chat")';
  for(const anchor of [callback,mode]) assert.equal(source.split(anchor).length,2,anchor);
  return source.replace(callback,callback+' globalThis.fixtureProposal = callback;')
    .replace(mode,'if (travel.view() === "chat")');
}

export async function openPanel(page, types = []) {
  await page.evaluate(types => globalThis.fixtureProposal("",types,undefined,["subject"]), types);
  await page.waitForSelector("#intake");
}
export const reviewPanel = page => page.locator("#intake").dispatchEvent("review-investigation");
