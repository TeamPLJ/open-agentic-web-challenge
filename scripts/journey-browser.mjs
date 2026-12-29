import assert from "node:assert/strict";

// Use the shipped Desk with a fresh context and local Weave. Step changes,
// photo selection and the one-site shortcut never need a model or a write.
export async function checkJourney(browser, sites) {
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 840 } });
  const errors = [];
  let connections = 0;
  context.on("page", page => page.on("pageerror", error => errors.push(error.name)));
  await context.route("**/*", route => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    if (![sites.DESK.origin, sites.SOCIAL.origin].includes(origin) ||
        /^\/(compare|work)\//.test(pathname) && req.method() === "POST") {
      errors.push("Unexpected destination or write");
      return route.abort();
    }
    if (origin === sites.SOCIAL.origin) connections++;
    return route.continue();
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const click = name => page.getByRole("button", { name, exact: true }).click();
    const jump = value => page.selectOption("#case-jump", value);
    const focused = selector => page.waitForFunction(s => document.activeElement.matches(s), selector);
    await page.goto(sites.DESK.origin);
    await page.click("#start-intake");
    await page.click("#private-entry");
    assert.equal(await page.locator("#case-jump option").count(), 11);
    await jump("eligibility");
    await focused("[name=subject]");
    await page.selectOption("[name=subject]", "SELF_ADULT");
    await page.click("#step-forward");
    await focused("[name=region]");
    await page.selectOption("[name=region]", "US");
    await page.click("#step-back");
    await focused("[name=subject]");
    await page.goBack();
    await focused("[name=region]");
    await page.goForward();
    await focused("[name=subject]");
    assert.equal(await page.inputValue("[name=region]"), "US");
    assert.deepEqual(await page.evaluate(() => Object.keys(history.state).sort()), ["deskView","turn"]);
    await jump("harm");
    await page.check("[value=SYNTHETIC]");
    await jump("privacy");
    await page.selectOption("[name=intimate]", "no");
    for (const step of ["clues", "accounts", "statement", "permission"]) await jump(step);
    assert.ok(await page.evaluate(() => document.querySelector("#statement").open && document.querySelector("#exclusions").open));
    for (const field of ["SOCIAL", "VIDEO", "face", "copy"]) await page.check("[name=" + field + "]");
    await click("Review investigation");
    await page.waitForSelector("#case-board");
    for (const name of ["copy", "face"]) {
      const input = name === "face" ? "#face-photos" : "#copy-photo";
      await page.setInputFiles(input, { name: "fixture.png", mimeType: "image/png", buffer: Buffer.from("unread") });
      await click("Skip " + name + " comparison");
      assert.equal(await page.isVisible(input), false);
      await click("Choose " + name + " photos");
      await focused(input);
      assert.equal(await page.locator(input).evaluate(node => node.files.length), 0);
    }
    await click("Skip face comparison");
    assert.equal(await page.getByText(/Allow image comparison on/).count(),2);
    await click("Skip copy comparison");
    assert.equal(await page.getByText(/Allow image comparison on/).count(),0);
    await jump("region");
    await focused("#edit-intake");
    assert.equal(await page.isVisible("#case-board"),true);
    await click("Choose face photos");
    assert.equal(await page.getByText(/Allow image comparison on/).count(),2);
    assert.equal(await page.getByLabel("Allow image comparison on Weave").isChecked(),false);
    await click("Skip face comparison");
    await page.click("#case-next");
    await focused(".connect-site");
    assert.equal(connections, 0);
    assert.ok(await page.isVisible("#edit-intake"));
    await click("Connect Weave");
    await page.getByText("Withdraw Weave permission", { exact: true }).waitFor();
    await click("Use only the connected site for now");
    await page.getByText(/Using only Weave for now/).waitFor();
    assert.equal(await page.isVisible("#edit-intake"), false);
    assert.equal(await page.locator('#case-jump option[value="region"]').isDisabled(), true);
    const board = page.locator("#case-board");
    assert.match(await board.innerText(), /Weave\s*Search allowed/);
    assert.match(await board.innerText(), /Frame\s*No active search permission/);
    assert.doesNotMatch(await board.innerText(), /MCP reads|List requests/);
    await board.locator("summary").click();
    assert.match(await board.innerText(), /MCP reads/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.doesNotMatch(await page.textContent("#checks"),/Face checks still needed|permission missing or withdrawn/);
    await click("Withdraw Weave permission");
    await page.locator('#case-board [data-site="SOCIAL"]').filter({ hasText: "No active search permission" }).waitFor();
    await page.click("#end-session");
    assert.equal(await board.textContent(), "");
    assert.equal(await page.isVisible("#case-travel"), false);
    assert.equal(await page.textContent("#case-guidance"), "");
    assert.deepEqual(errors, []);
    console.log("PASS Case navigation, independent photo skips, one-site choice, board and cleanup.");
  } finally {
    await context.close();
  }
}
