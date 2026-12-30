import assert from "node:assert/strict";
import { connectFixture } from "./fixture-connect.mjs";

// Exercise the real case UI and Weave in a fresh context. The provider is
// simulated at the HTTP boundary. No report or photo comparison is submitted.
export async function checkJourney(browser, sites) {
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 840 } });
  const errors = [];
  let connections = 0, revocations = 0;
  context.on("page", page => page.on("pageerror", error => errors.push(error.name)));
  await context.route("**/*", route => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    if (req.url() === "https://model.example/v1/chat/completions") {
      const headers = {"access-control-allow-origin":sites.DESK.origin, "access-control-allow-headers":"authorization,content-type"};
      if (req.method() === "OPTIONS") return route.fulfill({status:204, headers});
      const { messages } = req.postDataJSON();
      const system = messages[0].content;
      const data = messages.at(-1).content;
      let answer;
      if (system.includes("You are Intake.")) answer = {delegate:"Planner",intent:"investigate"};
      else if (system.includes("You are Planner.")) answer = {
        reply:"Let’s check.", suggestions:["SYNTHETIC"], search:"scope:both:both", questions:["subject","region","intimate"],
        prompt:{question:"subject",reply:"An adult acting for yourself?",actions:["Yes","No"]}
      };
      else {
        const { step, choices } = JSON.parse(data);
        answer = {question:step, actions:choices, reply:"Please check."};
      }
      return route.fulfill({headers, json:{choices:[{message:{content:JSON.stringify(answer)}}]}});
    }
    // The retained Weave case link is revoked explicitly. Block all other
    // reporting calls, including preview, request number and submission.
    if (req.url() === sites.SOCIAL.origin + "/case-report/close" && req.method() === "POST" && req.postData() === "{}") {
      revocations++;
      return route.continue();
    }
    if (![sites.DESK.origin, sites.SOCIAL.origin].includes(origin) ||
        /^\/(compare|work|case-report)\//.test(pathname) && req.method() === "POST") {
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
    const jump = async value => {
      if (!await page.isVisible("#case-jump")) await page.click("#steps-menu summary");
      await page.selectOption("#case-jump", value);
      assert.equal(await page.inputValue("#case-jump"),value);
    };
    const focused = selector => page.waitForFunction(s => document.activeElement.matches(s), selector);
    await page.goto(sites.DESK.origin);
    await page.click("#start-intake");
    const phase = () => page.locator("#case-phases [aria-current=step]").innerText();
    assert.equal(await phase(), "Start");
    assert.equal(await page.locator("#private-entry").count(), 0);
    assert.ok(await page.locator("#provider-choice").evaluate(el => el.getBoundingClientRect().bottom < innerHeight));
    await connectFixture(page);
    assert.equal(await phase(), "Tell us");
    await page.fill("#chat-message", "Please look for altered photos using face and copy comparison on both sites.");
    await page.press("#chat-message", "Enter");
    await page.locator("#local-choices button").first().waitFor();
    assert.equal(await page.locator("#case-jump option").count(), 11);
    const device = async name => {
      await focused("#device-field");
      assert.equal(await page.inputValue("#device-field"),name);
    };
    const answer = async (name, value) => {
      await page.selectOption("#device-value", value);
      await page.click("#apply-device");
      assert.equal(await page.inputValue('[name="' + name + '"]'), value);
    };
    await jump("eligibility");
    await device("subject");
    await page.click("#step-forward");
    await device("region");
    await page.click("#step-back");
    await device("subject");
    await page.goBack();
    await device("region");
    await page.goForward();
    await device("subject");
    assert.deepEqual(await page.evaluate(() => Object.keys(history.state).sort()), ["deskView","turn"]);
    await answer("subject", "SELF_ADULT");
    await jump("region");
    await answer("region", "US");
    await jump("harm");
    await device("reason");
    await page.check("#device-control [value=SYNTHETIC]");
    await page.click("#apply-device");
    await jump("privacy");
    await answer("intimate", "no");
    await jump("clues");
    await device("addresses");
    await jump("accounts");
    assert.ok(await page.evaluate(() => document.querySelector("#exclusions").open));
    await jump("statement");
    await device("change");
    assert.ok(await page.isHidden("#statement"));
    await jump("permission");
    for (const field of ["SOCIAL", "VIDEO"]) assert.ok(await page.isChecked("[name=" + field + "]"));
    await jump("comparison");
    for (const field of ["face", "copy"]) assert.ok(await page.isChecked("[name=" + field + "]"));
    await page.click("#return-chat");
    await click("Review investigation");
    await page.locator("#local-choices").getByRole("button", {name:"Connect Weave"}).waitFor();
    await jump("permission");
    await page.click("#return-board");
    await focused("#case-board");
    assert.equal(await phase(), "Access");
    await page.click("#data-link");
    await page.keyboard.press("Escape");
    assert.ok(await page.isVisible("#case-board"));
    assert.equal(connections, 0);
    await jump("comparison");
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
    assert.equal(await page.locator("#site-access").getByText(/Include images on/).count(),2);
    await click("Skip copy comparison");
    assert.equal(await page.locator("#site-access").getByText(/Include images on/).count(),0);
    assert.ok(await page.locator('#case-jump option[value="region"]').isDisabled());
    assert.ok(await page.isVisible("#edit-intake"));
    await click("Choose face photos");
    assert.equal(await page.locator("#site-access").getByText(/Include images on/).count(),2);
    assert.equal(await page.getByLabel(/Include images on Weave/).isChecked(),false);
    await click("Skip face comparison");
    await page.click("#case-next");
    await focused(".connect-site");
    assert.equal(connections, 0);
    assert.ok(await page.isVisible("#edit-intake"));
    const [tab] = await Promise.all([page.waitForEvent("popup"), click("Connect Weave")]);
    const back = tab.getByRole("button", {name:"Close and return to Desk"});
    await back.waitFor();
    const closed = tab.waitForEvent("close");
    await back.click();
    await page.bringToFront();
    await closed;
    assert.ok(connections > 0);
    await page.getByText("Withdraw Weave permission", { exact: true }).waitFor();
    await click("Use only the connected site for now");
    await page.getByText(/Using only Weave for now/).waitFor();
    assert.equal(await page.isVisible("#edit-intake"), false);
    assert.equal(await page.locator('#case-jump option[value="region"]').isDisabled(), true);
    await page.click("#return-board");
    const board = page.locator("#case-board");
    assert.match(await board.innerText(), /Weave\s*Search allowed/);
    assert.match(await board.innerText(), /Frame\s*No active search permission/);
    assert.doesNotMatch(await board.innerText(), /MCP reads|List requests/);
    await board.locator("summary").click();
    assert.match(await board.innerText(), /MCP reads/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.doesNotMatch(await page.textContent("#checks"),/Face checks still needed|permission missing or withdrawn/);
    await jump("permission");
    assert.equal(revocations, 0);
    const closedCase = page.waitForResponse(response =>
      response.url() === sites.SOCIAL.origin + "/case-report/close" && response.request().method() === "POST");
    await click("Withdraw Weave permission");
    assert.ok((await closedCase).ok());
    await page.click("#return-board");
    await page.locator('#case-board [data-site="SOCIAL"]').filter({ hasText: "No active search permission" }).waitFor();
    await page.click("#data-link");
    await page.click("#data-withdraw");
    await page.click("#withdraw-dialog[open] #end-session");
    assert.equal(await board.textContent(), "");
    assert.equal(await page.isVisible("#case-travel"), false);
    assert.equal(await page.textContent("#case-guidance"), "");
    assert.equal(revocations, 1);
    assert.deepEqual(errors, []);
    console.log("PASS Case navigation, independent photo skips, one-site choice, board and cleanup.");
  } finally {
    await context.close();
  }
}
