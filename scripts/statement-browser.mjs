import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// No URL is supplied. Use a real local Weave session and the shipped desk UI.
// Only the provider answer and K01 implementation are test doubles.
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
        if (req.url() === model + "/chat/completions" && account) {
          const headers = { "access-control-allow-origin": sites.DESK.origin,
            "access-control-allow-headers": "authorization,content-type" };
          if (req.method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
          const { messages } = req.postDataJSON();
          calls.push(JSON.stringify(messages));
          const data = JSON.parse(messages.at(-1).content);
          const reply = data.choices?.[0] ?? data.allowedRead ?? { delegate: "Normalizer" };
          return route.fulfill({ headers, json: { choices: [{ message: { content: JSON.stringify(reply) } }] } });
        }
        if (![sites.DESK.origin, sites.SOCIAL.origin].includes(url.origin)) {
          blocked.push(url.origin);
          return route.abort();
        }
        if (!account && url.origin === sites.DESK.origin && url.pathname === "/desk/chat/ui/main.js") {
          const code = readFileSync("dist/local/desk/desk/chat/ui/main.js", "utf8");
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
      if (account) {
        await click("New case");
        await page.fill("#model-provider", model);
        await page.fill("#model-name", "fixture");
        await page.fill("#model-key", "fixture-key");
        await page.click('[data-agent-check="key-save"]');
        await page.getByText("Key held in this tab.", { exact: true }).waitFor();
      }
      if (!account) await click("New case");
      await page.click("#private-entry");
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
        await click("Review investigation");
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
      await click("Review investigation");
      const popup = page.waitForEvent("popup");
      await click("Connect Weave");
      await popup;
      await page.getByText("Withdraw Weave permission", { exact: true }).waitFor();
      if (account) {
        await click("Allow model for this investigation");
        await page.locator("#checks").getByText(/Public posts checked: [1-9]/).first().waitFor();
        assert.ok(calls.length);
        assert.doesNotMatch(calls.join(""), /Gaon Workshop|captureOther|unauthorized/);
      } else {
        await page.setInputFiles("#copy-photo", "src/platform/media/drift.jpg");
        if (mode === "copy") await page.check("[name=copyStatement]");
        await click("Allow copy comparison");
        await page.locator("#checks").getByText(/Local checks performed: 7/).first().waitFor();
        assert.equal(calls.length, 0);
      }
      await click("Allow Weave preparation");
      const area = page.locator("#drafts");
      const ready = area.locator('article[data-target="PROFILE/17"]');
      await area.getByRole("button", { name: "Recheck Weave" }).waitFor();
      const approvals = area.getByRole("button", { name:"Approve and send demo report", exact:true });
      const number = account ? 2 : mode === "copy" || advert ? 1 : 0;
      if (advert) {
        const ad = area.locator('article[data-target="PHOTO/14"]');
        const detail = ad.locator("textarea[name=postChange]");
        const check = ad.getByRole("button", { name:"Check this post", exact:true });
        assert.equal(await approvals.count(), 0);
        await detail.fill("잘 모르겠어요…");
        await check.click();
        await ad.getByText(/Describe the change you can confirm/).waitFor();
        assert.equal(await approvals.count(), 0);
        await detail.fill("My face was pasted into a product ad.");
        await check.click();
        await approvals.waitFor();
        assert.equal(await approvals.count(), 1);
        assert.match(await ad.innerText(), /Form I1 · SYNTHETIC/);
        await click("Withdraw copy permission");
        await approvals.waitFor({ state:"hidden" });
      } else if (account) {
        assert.equal(await approvals.count(), number);
        assert.match(await ready.innerText(), /Form F2 · IMPERSONATION/);
        assert.match(await area.locator('article[data-target="PHOTO/14"]').innerText(), /Form I2 · IMPERSONATION/);
      } else {
        assert.equal(await approvals.count(), number);
        assert.equal(await area.getByText("There is insufficient evidence for this post.", { exact:true }).count(), 7 - number);
        if (number) {
          assert.match(await ready.innerText(), /Form F1 · NCII/);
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
