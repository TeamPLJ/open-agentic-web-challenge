import assert from "node:assert/strict";
import { reviewPanel } from "./fixture-connect.mjs";
import { withLookupCase } from "./protection-browser.mjs";

// Use one address per case so a statement cannot authorize a different post.
export async function checkPeople(browser, sites) {
  for (const [id, person, alias] of [
    ["1053", "Riley", "riley.daily"],
    ["1074", "Riley", "riley.official"],
    ["1080", "Riley", "onebluecup"],
    ["1082", "Jordan", "morningshift"],
    ["1083", "Casey", "windowseat"],
  ]) {
    const own = id === "1053", fake = id === "1074";
    const target = "PHOTO/" + id;
    await withLookupCase(browser, sites, async ({ page, click, origin, visits, writes, bodies, checkLookup, preparations }) => {
      await page.check(fake ? "[value=IMPERSONATION]" : "[value=SYNTHETIC]");
      await page.selectOption("[name=intimate]", "no");
      await page.fill("[name=addresses]", origin + "/" + target);
      const section = page.locator(own ? "#exclusions" : "#statement");
      if (!await section.evaluate(el => el.open)) await section.locator("summary").first().click();
      if (own) {
        await click("Add an account");
        await page.selectOption("[name=excludedSite]", "SOCIAL");
        await page.selectOption("[name=excludedRole]", "OWN");
        await page.fill("[name=excludedAlias]", "@" + alias);
        await click("Confirm exclusion");
      } else if (fake) {
        await page.fill("[name=identity]", person);
        await page.check("[name=unauthorized]");
      } else {
        await page.fill("[name=change]", "My face was added to a product endorsement without my permission.");
        await click("I confirm someone else made this change without my permission");
      }
      await page.check("#lookup-options [name=SOCIAL]");
      await page.locator("#local-choices").getByRole("button", {name:"Weave",exact:true}).waitFor();
      await reviewPanel(page);
      const connect = page.locator("#local-choices").getByRole("button", {name:"Connect Weave",exact:true});
      await connect.waitFor();
      assert.deepEqual(visits, [], "No site requests before permission");
      checkLookup();
      const [tab] = await Promise.all([page.waitForEvent("popup"), connect.click()]);
      const back = tab.getByRole("button", {name:"Close and return to Desk"});
      await back.waitFor();
      const closed = tab.waitForEvent("close");
      await back.click();
      await page.bringToFront();
      await closed;
      await page.getByText("Withdraw Weave permission", { exact: true }).waitFor();

      await page.locator("#checks").getByText(/Public posts checked: 1\./).waitFor();
      checkLookup(id);
      assert.deepEqual(writes, []);
      assert.deepEqual(preparations, []);
      // Mirror the explicit Allow drafts action on the original per-site
      // checkbox. The panel fixture keeps that control in the DOM.
      const optIn = page.locator('#site-access [data-prepare-site="SOCIAL"]');
      assert.equal(await optIn.isChecked(), false);
      await optIn.evaluate(control => control.click());
      assert.equal(await optIn.isChecked(), true);
      const area = page.locator("#drafts");
      const row = area.locator('article[data-target="' + target + '"]');
      await area.getByRole("button", { name: "Recheck Weave", exact: true }).waitFor();
      await row.waitFor();
      assert.equal(await area.locator("article[data-target]").count(), 1);
      assert.equal(await row.getAttribute("data-outcome"), own ? "EXCLUDED" : "READY");
      const text = await row.innerText();
      assert.ok(text.includes("Weave · " + target + " · v1 · @" + alias));
      if (own) {
        assert.match(text, /Excluded under your account or publication permissions\./);
        assert.doesNotMatch(text, /Request |Approve and send/);
      } else {
        const fields = row.locator(".report-comparison dl");
        assert.deepEqual(await fields.locator("dt").allTextContents(), ["Post ID","Form ID","Category","Request ID"]);
        const values = await fields.locator("dd").allTextContents();
        assert.deepEqual(values.slice(0,-1), [id, fake ? "I2" : "I1", fake ? "IMPERSONATION" : "SYNTHETIC"]);
        assert.match(values.at(-1), /^RQ_[0-9a-f-]{36}$/);
        assert.equal(await row.locator("blockquote").innerText(),"Please review this post.");
        await row.getByRole("button", { name: "Approve and send demo report", exact: true }).waitFor();
      }
      assert.equal(await area.locator(".approve-report").count(), own ? 0 : 1);
      assert.deepEqual(writes, own ? [] : ["report-number"]);
      assert.deepEqual(bodies, own ? [] : [{service:"PHOTO",postId:id,version:1}]);
      assert.deepEqual(preparations, own ? [] : fake ? ["bio","I2"] : ["I1"]);
      checkLookup(id);
    }, undefined, id);
    console.log(person, target, own ? "excluded" : fake ? "I2" : "I1", "no submission");
  }
}
