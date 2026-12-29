import assert from "node:assert/strict";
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
    await withLookupCase(browser, sites, async ({ page, click, origin, visits, writes, checkLookup }) => {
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
      }
      await page.check("#lookup-options [name=SOCIAL]");
      await click("Review investigation");
      await page.getByRole("button", { name: "Connect Weave", exact: true }).waitFor();
      assert.deepEqual(visits, [], "No site requests before permission");
      await click("Connect Weave");
      await page.getByText("Withdraw Weave permission", { exact: true }).waitFor();
      checkLookup();
      await click("Allow model for this investigation");
      await page.locator("#checks").getByText(/Public posts checked: 1\./).waitFor();
      checkLookup(id);
      assert.deepEqual(writes, []);
      await click("Allow Weave preparation");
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
        assert.match(text, fake ? /Form I2 · IMPERSONATION · Request RQ_/ : /Form I1 · SYNTHETIC · Request RQ_/);
        await row.getByRole("button", { name: "Approve and send demo report", exact: true }).waitFor();
      }
      assert.equal(await area.locator(".approve-report").count(), own ? 0 : 1);
      assert.deepEqual(writes, own ? [] : ["report-number"]);
      checkLookup(id);
    });
    console.log(person, target, own ? "excluded" : fake ? "I2" : "I1", "no submission");
  }
}
