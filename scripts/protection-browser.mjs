import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Only the test composition point installs synthetic K metadata.
const referenceDevice = allowed => `
  const proofs = new Map();
  const prepared = [];
  const device = {
    async prepare(scope, row) {
      const { caseId, site, purpose, answerVersion, grant, context: {account, session, tag} } = scope;
      prepared.push(purpose);
      const module = purpose === "HASH" ? "HASH" : "FACE";
      const modelVersion = module + "-browser-test";
      const loader = { module, modelVersion, ready: true };
      const recordIds = ["one", "two"];
      proofs.set(grant.grant, {
        binding: { caseId, site, account, session, answerVersion, tag, row, grant: grant.grant },
        result: { ref: row.ref, purpose, released: true }, allowed: ${allowed}, consented: true,
        modelVersion, loader, revision: 1, expiresAt: row.expiresAt,
        evaluation: { ...loader, copyValidation: module === "HASH" },
        ...(module === "HASH" ? { source: "COPY" } : {
          source: "SELF", screenConsent: true, template: {recordIds, from_records: 2},
          records: recordIds.map(record_id => ({ record_id, faces: 1, accepted: true, original_destroyed: true }))
        })
      });
    },
    current: grant => proofs.get(grant),
    destroy: grant => proofs.delete(grant)
  };
  globalThis.proofCount = () => proofs.size;
  globalThis.preparedPurposes = () => prepared.slice();
`;

// Both suites exercise the shipped single-post lookup. Install the guard before
// opening any page so it covers the login and lookup popups as well.
export async function withLookupCase(browser, sites, run, main) {
  const desk = sites.DESK.origin, origin = sites.SOCIAL.origin;
  assert.match(desk, /^https:\/\/desk\.test:\d+$/);
  assert.match(origin, /^https:\/\/weave\.test:\d+$/);
  const endpoint = "https://api.openai.com/v1/chat/completions";
  const key = "fixture-only-lookup";
  const bodies = [], issues = [], writes = [], reads = [], models = [], visits = [];
  const context = await browser.newContext({ serviceWorkers: "block" });
  context.setDefaultTimeout(12000);
  context.on("page", tab => tab.on("pageerror", e => issues.push(e.name)));
  try {
    await context.route("**/*", route => {
      const req = route.request(), url = new URL(req.url());
      const headers = req.headers();
      if (req.url() === endpoint) {
        const cors = { "access-control-allow-origin": desk, "access-control-allow-headers": "authorization,content-type" };
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        const body = req.postDataJSON();
        if (req.method() !== "POST" || headers.authorization !== "Bearer " + key ||
            headers.cookie || headers.referer || body.model !== "gpt-6-luna" ||
            /registration|receiptId|requestId|SYNTHETIC|IMPERSONATION|NCII|caseId|fixture-only-lookup|@riley.daily|endorsement/.test(JSON.stringify(body)))
          issues.push("unexpected model data");
        const { allowedRead } = JSON.parse(body.messages.at(-1).content);
        models.push(allowedRead);
        const message = { role: "assistant", content: JSON.stringify(allowedRead ?? null) };
        return route.fulfill({ headers: cors, json: { choices: [{ message, finish_reason: "stop" }] } });
      }
      if (![origin, desk].includes(url.origin) || headers.authorization ||
          req.url().includes(key) || req.postData()?.includes(key)) {
        issues.push("unexpected destination or credential");
        return route.abort();
      }
      if (main && req.url() === desk + "/desk/chat/ui/main.js")
        return route.fulfill({ contentType: "application/javascript", body: main });
      if (url.origin === origin) visits.push(url.pathname);
      if (req.method() === "POST" && url.pathname === "/mcp") {
        const rpc = req.postDataJSON();
        if (rpc.method === "tools/call") reads.push(rpc.params);
      }
      if (req.method() === "POST" && /^\/private\/work\/(hash|protect|report|report-number|cancel)$/.test(url.pathname)) {
        writes.push(url.pathname.split("/").at(-1));
        bodies.push(req.postDataJSON());
        if (writes.at(-1) === "report") {
          issues.push("unapproved report");
          return route.abort();
        }
      }
      return route.continue();
    });
    const page = await context.newPage();
    const click = name => page.getByRole("button", { name, exact: true }).click();
    await page.goto(desk);
    await page.waitForSelector("main:not([inert])");
    await click("New case");
    await page.selectOption("#provider-choice", { label: "OpenAI · GPT-6 Luna" });
    await page.fill("#model-key", key);
    await page.click('[data-agent-check="key-save"]');
    await page.waitForSelector("#chat-message");
    await page.click("#private-entry");
    await page.selectOption("[name=subject]", "SELF_ADULT");
    await page.selectOption("[name=region]", "US");
    function checkLookup(id) {
      const args = { service: "PHOTO", postId: id };
      assert.deepEqual(models, id ? [{ action: "get_post_public", args }] : []);
      assert.deepEqual(reads.map(p => [p.name, p.arguments]), id ? [["get_post_public", args]] : []);
    }
    checkLookup();
    await run({ page, click, origin, visits, writes, bodies, checkLookup });
  } finally {
    await context.close();
  }
  assert.deepEqual(issues, []);
}

export async function checkProtection(browser, sites, ids = ["20", "23"]) {
  const [allowId, declineId] = ids.map(String);
  const main = readFileSync("dist/local/desk/desk/chat/ui/main.js", "utf8");
  const anchor = "references: submissionDevice()";
  assert.equal(main.split(anchor).length, 2);
  for (const mode of ["A", "B", "absent"]) {
    const fixture = mode === "absent" ? "" : referenceDevice(mode === "A");
    const script = fixture + main.replace(anchor, "references: " + (fixture ? "device" : "undefined"));
    await withLookupCase(browser, sites, async ({ page, click, origin, writes, bodies, checkLookup }) => {
      await page.check("[value=NCII]");
      await page.check("[value=SYNTHETIC]");
      await page.selectOption("[name=intimate]", "yes");
      await click("Review investigation");
      const requests = page.locator("#references");
      const protection = page.locator("#protection");
      async function connect(panel, label) {
        const popup = page.waitForEvent("popup");
        await panel.getByRole("button", { name: label, exact: true }).click();
        const tab = await popup;
        await panel.getByRole("button", { name: "Disconnect Weave" }).waitFor();
        return tab;
      }
      const viewer = await connect(requests, "Connect Weave");
      for (const kind of ["HASH", "PROTECT"]) {
        const slot = requests.locator('[data-purpose="' + kind + '"]');
        await slot.getByRole("checkbox").check();
        await click("Prepare " + kind);
        if (mode === "A") {
          const body = JSON.parse(await slot.locator("code").innerText());
          assert.deepEqual(body, { kind, ref: kind === "HASH" ? "H1" : "T1", requestId: body.requestId });
          assert.equal(writes.length, kind === "HASH" ? 0 : 1);
          assert.equal(await page.evaluate(() => globalThis.proofCount()), 1);
          await click("Approve " + kind);
          await requests.getByText(/Demo receipt/).nth(kind === "HASH" ? 0 : 1).waitFor();
          assert.deepEqual(bodies.at(-1), body);
        } else {
          await slot.getByText(mode === "B" ? /Could not verify the sample or site/ : /module is unavailable/).waitFor();
          assert.equal(await slot.locator("code").count(), 0);
        }
        if (mode !== "absent") assert.equal(await page.evaluate(() => globalThis.proofCount()), 0);
      }
      assert.deepEqual(writes, mode === "A" ? ["hash", "protect"] : []);
      if (fixture) assert.deepEqual(await page.evaluate(() => globalThis.preparedPurposes()), ["HASH", "PROTECT"]);
      checkLookup();
      if (mode !== "A") return;
      const summary = page.locator("#case-report");
      await summary.getByText("Reports: 0 sent", {exact:true}).waitFor();
      await summary.getByText("A protection receipt alone does not verify current coverage.", {exact:true}).waitFor();
      await click("Manage protection");

      // A publication requires a different role. Reconnect as the same viewer
      // before selecting a registration. Neither role change can start a read.
      await viewer.goto(origin + "/");
      async function role(id) {
        await viewer.locator("[data-act=accounts]:visible").first().click();
        await viewer.locator('dialog [data-act=role][data-id=' + id + ']').click();
        await viewer.locator('#root[data-role=' + id + ']').waitFor();
      }
      await role("AUTHOR");
      for (const id of [allowId, declineId]) {
        await viewer.locator("[data-act=compose]:visible").first().click();
        await viewer.locator("#publish label").filter({ hasText: "PHOTO/" + id }).locator("input").check();
        await viewer.locator("#publish button").click();
        await viewer.waitForURL("**/#post/PHOTO/" + id);
      }
      await role("VIEWER");
      const tab = await connect(protection, "Reconnect Weave");
      await click("Choose on Weave (" + origin + ")");
      await tab.locator("#modal details summary").click();
      await tab.getByRole("button", { name: "Share this registration" }).click();
      await click("Check protection once");
      await click("Allow alerts for this registration");
      await click("Check protection and alerts once");
      await page.getByText(/Check complete. No post opened/).waitFor();
      assert.equal(await protection.locator("li").count(), 2);
      const candidate = id => protection.locator("li").filter({ hasText: "PHOTO/" + id });
      await candidate(declineId).getByRole("button", { name: "Decline lookup" }).click();
      await candidate(declineId).getByText("Lookup declined. No post opened.").waitFor();
      checkLookup();
      assert.ok(await candidate(allowId).getByRole("button", { name: "Allow one post lookup" }).isDisabled());
      await candidate(allowId).getByRole("checkbox").check();
      checkLookup();
      await candidate(allowId).getByRole("button", { name: "Allow one post lookup" }).click();
      await candidate(allowId).getByText("Public post verified. No report sent.").waitFor();
      checkLookup(allowId);
      assert.deepEqual(writes, ["hash", "protect"]);
    }, script);
  }
  console.log("PASS protection A/B/absent, two alerts, one declined, one authorized lookup, no reports.");
}
