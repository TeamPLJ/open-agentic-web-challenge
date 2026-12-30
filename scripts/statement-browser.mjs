import { panelFixture, openPanel, reviewPanel, connectFixture } from "./fixture-connect.mjs";
import { fixtureDecision } from "./fixture-decision.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// No URL is supplied. Use a real local Weave session and the shipped desk UI.
// Supply a panel proposal, a simulated provider and a positive K01 verdict.
export async function checkStatements(browser, sites) {
  for (const mode of ["account", "copy", "unscoped", "advert"]) {
    const context = await browser.newContext();
    context.setDefaultTimeout(10000);
    const page = await context.newPage();
    const model = "https://model.example/v1";
    const calls = [], blocked = [];
    const click = name => page.getByRole("button", { name, exact: true }).click();
    const account = mode === "account", advert = mode === "advert";
    try {
      await context.route("**/*", async route => {
        const req = route.request(), url = new URL(req.url());
        if (req.url() === model + "/chat/completions") {
          const headers = { "access-control-allow-origin": sites.DESK.origin,
            "access-control-allow-headers": "authorization,content-type" };
          if (req.method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
          const { messages } = req.postDataJSON();
          assert.ok(account, "List-only checks must not use the provider");
          assert.doesNotMatch(JSON.stringify(messages), /Gaon Workshop/i);
          // The published Planner instructions contain the field names. No
          // answer from those controls may be added to the model input.
          assert.equal(messages[0].role, "system");
          assert.doesNotMatch(JSON.stringify(messages.slice(1)), /captureOther|unauthorized/);
          const data = JSON.parse(messages.at(-1).content);
          calls.push(data);
          let reply;
          if (data.step || data.available) {
            const question = data.step ?? data.available[0];
            const actions = data.step ? data.choices : data.choices[question];
            reply = question === "matches" ? {question,actions,fields:["checked","possible","held"]} :
              {question,actions,reply:"Please confirm."};
          } else if (data.task === "bio review") {
            assert.equal(data.profile, "official account of [identity].");
            reply = {selfClaim:true};
          } else if (data.options) {
            reply = {category:"IMPERSONATION",formId:data.options.IMPERSONATION,request:"Please review this post."};
          } else reply = fixtureDecision(data);
          return route.fulfill({ headers, json: { choices: [{ message: { content: JSON.stringify(reply) } }] } });
        }
        if (![sites.DESK.origin, sites.SOCIAL.origin].includes(url.origin)) {
          blocked.push(url.origin);
          return route.abort();
        }
        if (url.origin === sites.DESK.origin && url.pathname === "/desk/chat/ui/main.js") {
          const code = panelFixture(readFileSync("dist/local/desk/desk/chat/ui/main.js", "utf8"),{listOnly:!account,keepThread:account});
          if (account) return route.fulfill({contentType:"application/javascript",body:code});
          // The adapter computes content equality independently. Even a positive
          // similarity for every image must not expand the original statement.
          const core = `
            import { photoDevice } from "./photo-panel.js";
            const device = photoDevice({ copy: {
              approved: () => ({ready:true, copyValidation:true, requiresSSCD:false, modelVersion:"1", installed:"1"}),
              loadSSCD: async () => { throw Error("unexpected"); },
              async prepareCopy(_,scope) {
                return {accepted:true, tiles_pending:Promise.resolve(true), receipt:{scope, revision:1,
                  expiresAt:Date.now()+60000, requiresSSCD:false, evaluation:{module:"HASH", modelVersion:"1", ready:true},
                  reference:{ref:"reference", source:"COPY", purpose:"HASH", released:true, module:"HASH",
                    modelVersion:"1", installed:"1", ready:true, allowed:true, consented:true}}};
              },
              freeOriginal: async () => ({original_destroyed:true}), dispose() {},
              async compareCopy() {return {verdict:"MATCH", performed:["pdq"], basis:"pdq"};}
            }});
          `;
          return route.fulfill({ contentType:"application/javascript", body:core +
            code.replace("photoDevice: approvedDevice()", "photoDevice: device") });
        }
        return route.continue();
      });
      await page.goto(sites.DESK.origin);
      await connectFixture(page, model);
      await openPanel(page,[account ? "IMPERSONATION" : advert ? "SYNTHETIC" : "NCII"]);
      await page.click("#edit-clues");
      await page.selectOption("[name=subject]", "SELF_ADULT");
      await page.selectOption("[name=region]", "US");
      await page.check(account ? "[value=IMPERSONATION]" : advert ? "[value=SYNTHETIC]" : "[value=NCII]");
      await page.selectOption("[name=intimate]", account || advert ? "no" : "yes");
      await page.locator("#intake details").first().evaluate(el => { el.open = true; });
      if (account) {
        await page.fill("[name=identity]", "Gaon Workshop");
        await page.setInputFiles("#capture", "src/desk/capture/fixtures/virtual-capture.png");
        await page.fill("[name=alias]", "demo");
        await page.check("[name=confirmed]");
        await reviewPanel(page);
        await page.getByText("Check the site and account name.", { exact: true }).waitFor();
        await page.selectOption("[name=captureSite]", "SOCIAL");
        await page.fill("[name=alias]", "@demo");
        await page.check("[name=confirmed]");
        await page.check("[name=captureOther]");
        await page.fill("[name=alias]", "demo");
        assert.equal(await page.isChecked("[name=captureOther]"), false);
        await page.check("[name=confirmed]");
        await page.check("[name=captureOther]");
      } else {
        if (!advert) {
          await page.selectOption("[name=creationStatement]", "ADULT");
          await page.check("[name=denial]");
        }
        await page.check("[name=copy]");
      }
      await page.check("#lookup-options [name=SOCIAL]");
      await reviewPanel(page);
      const popup = page.waitForEvent("popup");
      await page.locator("#site-access").getByRole("button",{name:"Connect Weave",exact:true}).click();
      await popup;
      await page.locator("#site-access").getByText("Withdraw Weave permission", { exact: true }).waitFor();
      if (account) {
        await page.locator("#checks").getByText(/Public posts checked: [1-9]/).first().waitFor();
        assert.ok(calls.some(call => call.target?.alias === "demo"));
        assert.ok(!calls.some(call => call.task === "bio review" || call.options));
      } else {
        await page.setInputFiles("#copy-photo", "src/platform/media/drift.jpg");
        if (mode === "copy") await page.check("[name=copyStatement]");
        await click("Allow copy comparison");
        await page.locator("#checks").getByText(/Local checks performed: 7/).first().waitFor();
        assert.equal(calls.length, 0);
      }
      const optIn = page.locator("[data-prepare-site=SOCIAL]");
      assert.equal(await optIn.isChecked(),false);
      // The guided panel mirrors the permission control in the conversation.
      if (account) await optIn.evaluate(control => control.click());
      else await optIn.check();
      assert.equal(await optIn.isChecked(),true);
      const area = page.locator("#drafts");
      const ready = area.locator('article[data-target="PROFILE/17"]');
      await area.getByRole("button", { name: "Recheck Weave" }).waitFor();
      const approvals = area.getByRole("button", { name:"Approve and send demo report", exact:true });
      const number = account ? 2 : mode === "copy" || advert ? 1 : 0;
      if (advert) {
        const ad = area.locator('article[data-target="PHOTO/14"]');
        const detail = ad.locator("textarea[name=postChange]");
        const check = ad.getByRole("button", { name:"I confirm someone else made this change to this post without my permission", exact:true });
        assert.equal(await approvals.count(), 0);
        // This direct-entry fixture tests the I1 form on PHOTO/14. With
        // no model, earlier matches remain in discovery order.
        const held = new Set();
        while (!await detail.count()) {
          const current = area.locator("article[data-target]:has(textarea[name=postChange])");
          assert.equal(await current.count(),1);
          const target = await current.getAttribute("data-target");
          assert.ok(target && !held.has(target));
          held.add(target);
          await current.locator("[data-hold-post]").click();
          assert.equal(await approvals.count(),0);
        }
        await detail.fill("잘 모르겠어요…");
        assert.equal(await approvals.count(), 0);
        await detail.fill("  ");
        await check.click();
        await ad.getByRole("status").filter({hasText:/Describe the change you can confirm.*No change recorded/}).waitFor();
        assert.equal(await approvals.count(), 0);
        await detail.fill("My face was pasted into a product ad.");
        await check.click();
        await approvals.waitFor();
        assert.equal(await approvals.count(), 1);
        assert.match(await ad.innerText(), /Form ID\s+I1\s+Category\s+SYNTHETIC/);
        await click("Withdraw copy permission");
        await approvals.waitFor({ state:"hidden" });
      } else if (account) {
        await approvals.nth(number-1).waitFor();
        assert.deepEqual(calls.filter(call => call.options).map(call => call.options.IMPERSONATION), ["F2","I2"]);
        assert.equal(await approvals.count(), number);
        assert.match(await ready.innerText(), /Form ID\s+F2\s+Category\s+IMPERSONATION/);
        assert.match(await area.locator('article[data-target="PHOTO/14"]').innerText(), /Form ID\s+I2\s+Category\s+IMPERSONATION/);
      } else {
        if (number) await approvals.nth(number-1).waitFor();
        assert.equal(await approvals.count(), number);
        assert.equal(await area.getByText("There is insufficient evidence for this post.", { exact:true }).count(), 7 - number);
        if (number) {
          assert.match(await ready.innerText(), /Form ID\s+F1\s+Category\s+NCII/);
          await click("Withdraw copy permission");
          await approvals.waitFor({ state:"hidden" });
          assert.equal(await page.isChecked("[name=copyStatement]"), false);
        }
      }
      console.log("PASS no address:", mode, number, "drafts. No submission.");
      assert.deepEqual(blocked, []);
    } finally { await context.close(); }
  }
}
