import { panelFixture, openPanel, reviewPanel } from "./fixture-connect.mjs";
import { fixtureDecision } from "./fixture-decision.mjs";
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
export async function withLookupCase(browser, sites, run, main, personId) {
  const desk = sites.DESK.origin, origin = sites.SOCIAL.origin;
  assert.match(desk, /^https:\/\/desk\.test:\d+$/);
  assert.match(origin, /^https:\/\/weave\.test:\d+$/);
  const endpoint = "https://api.openai.com/v1/chat/completions";
  const key = "fixture-only-lookup";
  const bodies = [], issues = [], writes = [], reads = [], models = [], visits = [];
  // Only the published system prompts can contain the full vocabulary of
  // harms. Match the entire request for each operation, including user data.
  const { tools:roles, metadata } = JSON.parse(readFileSync("src/runtime/public/site/desk/desk.network.json","utf8"));
  const role = name => roles.find(tool => tool.name === name).instructions;
  const social = JSON.parse(readFileSync("src/platform/social-agent/social.network.json","utf8")).tools[0];
  const suffix = "\nReturn a single JSON value only. Never submit or authorize anything.";
  const preparations = [];
  let weaveSelected = false;
  function decide(req) {
    const { messages } = req.postDataJSON();
    const data = JSON.parse(messages[1].content);
    function expect(system, input) {
      assert.equal(req.postData(), JSON.stringify({ model:"gpt-6-luna", messages:[
        { role:"system", content:system }, { role:"user", content:JSON.stringify(input) }
      ] }));
    }
    // Match the complete published fragments for this operation only.
    // Keep comparing the entire request, including all visitor data.
    const instructions = (agent, operation) => role(agent) + "\n" + metadata.operations[agent][operation];
    const planner = (operation, detail = "") =>
      instructions("Planner",operation) + "\nOperation: " + operation + detail + suffix;
    if (personId && (data.available || data.step)) {
      const { procedures } = metadata;
      const labels = {
        unauthorized:["Yes","No","Not now"], subject:["Yes","No"], region:["Yes","No"], intimate:["Yes","No","Unsure"],
        issue:["Intimate images shared without permission","Altered or synthetic images","Impersonation"],
        sites:["Weave","Frame","Both sites","No public search"], identity:["Not now"],
        method:["No photo","Face photos","A shared copy","Face and copy"],
        connect:["Connect Weave"], matches:["View investigation"]
      };
      const prompt = instructions("Planner",data.step==="matches" ? "summary" : "stage")+"\nThis is a verified stage update, not a user message. Return only JSON.\nQuestion descriptions by ID: ";
      const sites = weaveSelected ? ["Weave"] : [];
      const scopeSource = {sites:weaveSelected ? "user" : "default",method:"default"};
      const method = "none";
      if (data.available) {
        const available = data.available;
        assert.ok(available.length >= 2 && new Set(available).size === available.length);
        assert.ok(available.every(k=>["issue","subject","region","intimate","identity","sites","method"].includes(k)));
        const ruleFor = k => k === "identity" && personId === "1074" && data.choices.identity?.length === 3 ? "unauthorized" : k;
        const choices = Object.fromEntries(available.map(k=>[k,labels[ruleFor(k)]]));
        const descriptions = Object.fromEntries(available.map(id=>[id,procedures[ruleFor(id)]]));
        expect(prompt+JSON.stringify(descriptions)+"\nKeys: question, actions, reply.",
          {available,choices,sites,method,scopeSource});
        return {question:available[0], actions:choices[available[0]], reply:"What applies to you?"};
      }
      const step = data.step;
      assert.ok(Object.hasOwn(labels,step));
      const choices=labels[step];
      const rule = prompt+JSON.stringify({[step]:procedures[step]})+"\n";
      if (step === "matches") {
        const fields = ["checked","possible","held"];
        expect(rule+"Keys: question, actions, fields. Omit reply and all edits. Count keys: "+JSON.stringify(fields),
          {step,choices,sites,method,result:{checked:1,possible:0,held:0,representativeOnly:false,
            sites:[{site:"Weave",checked:1,possible:0,held:0,unchecked:0}]}});
        return {question:step,actions:choices,fields};
      }
      expect(rule+'Write only {"reply":"one short question for the visitor"}. Desk already owns the step and controls.', {step,choices,sites,method,scopeSource});
      return {reply:"Which option would you like?"};
    }
    if (data.choices) {
      const { clueRef } = data.choices[0];
      assert.match(clueRef, /^[0-9a-f-]{36}$/);
      expect(planner("chooseClue"), {choices:[{delegate:origin+"/SOCIAL",clue:"URL",clueRef}],history:[]});
    } else if (data.target) {
      const postId = personId ?? data.target.postId;
      assert.match(postId, /^\d+$/);
      expect(planner("partnerRead",". Only get_post_public is available. For unsupported actions return null."),
        {instructions:social.instructions, target:{service:"PHOTO",postId}});
      models.push(fixtureDecision(data));
    } else if (data.status) {
      expect(planner("assessReads"), {status:"MATCH",count:1,history:[{site:"SOCIAL",status:"MATCH",count:1}]});
    } else if (data.task === "bio review") {
      assert.equal(personId,"1074");
      expect(instructions("Normalizer","bio")+suffix, {task:"bio review",profile:"official account of [identity]."});
      preparations.push("bio");
      return {selfClaim:true};
    } else {
      assert.ok(["1074","1080","1082","1083"].includes(personId));
      const fake = personId === "1074";
      const category = fake ? "IMPERSONATION" : "SYNTHETIC", formId = fake ? "I2" : "I1";
      expect(role("Drafter"), {service:"PHOTO",options:{[category]:formId},
        confirmedEvidence:[fake ? "OTHER_OPERATOR" : "ALTERATION"]});
      preparations.push(formId);
      return {category,formId,request:"Please review this post."};
    }
    return fixtureDecision(data);
  }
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
        let allowedRead;
        try {
          assert.equal(req.method(),"POST");
          assert.equal(headers.authorization,"Bearer " + key);
          assert.ok(!headers.cookie && !headers.referer);
          allowedRead = decide(req);
        } catch {
          issues.push("unexpected model data");
          return route.abort();
        }
        const message = { role: "assistant", content: JSON.stringify(allowedRead ?? null) };
        return route.fulfill({ headers: cors, json: { choices: [{ message, finish_reason: "stop" }] } });
      }
      if (![origin, desk].includes(url.origin) || headers.authorization ||
          req.url().includes(key) || req.postData()?.includes(key)) {
        issues.push("unexpected destination or credential");
        return route.abort();
      }
      if (req.url() === desk + "/desk/chat/ui/main.js")
        return route.fulfill({ contentType: "application/javascript", body: panelFixture(main || readFileSync("dist/local/desk/desk/chat/ui/main.js","utf8"), {keepThread:!!personId}) });
      if (url.origin === origin) visits.push(url.pathname);
      if (req.method() === "POST" && url.pathname === "/mcp") {
        const rpc = req.postDataJSON();
        if (rpc.method === "tools/call") reads.push(rpc.params);
      }
      if (req.method() === "POST" && url.pathname.startsWith("/case-report/")) {
        const op = url.pathname.split("/").at(-1);
        const target = {service:"PHOTO",postId:personId,version:1};
        const valid = op === "close" ? req.postData() === "{}" :
          personId && personId !== "1053" && (op === "number" || op === "preview") &&
          req.postData() === JSON.stringify(target);
        if (req.url() !== origin + "/case-report/" + op || headers.origin !== desk || !headers["x-case-link"] ||
            headers.cookie || headers.referer || !valid) {
          issues.push("unapproved report operation");
          return route.abort();
        }
        if (op === "number") {
          writes.push("report-number");
          bodies.push(req.postDataJSON());
        }
      }
      if (req.method() === "POST" && /^\/private\/work\/(hash|protect|report|report-number|cancel)$/.test(url.pathname)) {
        writes.push(url.pathname.split("/").at(-1));
        bodies.push(req.postDataJSON());
        if (writes.at(-1) === "report" || personId) {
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
    await page.click("#start-intake");
    await page.selectOption("#provider-choice", { label: "OpenAI" });
    await page.fill("#model-key", key);
    assert.equal(await page.isChecked("#provider-consent"), false);
    assert.ok(await page.isHidden("#provider-consent"));
    assert.equal(await page.innerText('[data-agent-check="key-save"]'),"I agree and save my OpenAI key in this tab");
    await page.click('[data-agent-check="key-save"]');
    await page.waitForSelector("#chat-message");
    await openPanel(page);
    await page.selectOption("[name=subject]", "SELF_ADULT");
    await page.selectOption("[name=region]", "US");
    function checkLookup(id) {
      const args = { service: "PHOTO", postId: id };
      assert.deepEqual(models, id ? [{ action: "get_post_public", args }] : []);
      assert.deepEqual(reads.map(p => [p.name, p.arguments]), id ? [["get_post_public", args]] : []);
    }
    checkLookup();
    async function chooseWeave() {
      weaveSelected = true;
      await page.check("#lookup-options [name=SOCIAL]");
    }
    await run({ page, click, origin, visits, writes, bodies, checkLookup, preparations, chooseWeave });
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
      await reviewPanel(page);
      const requests = page.locator("#references");
      await requests.locator("details > summary").first().click();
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
      // Leaving the connection page does not itself end a verified grant.
      const disconnect = protection.getByRole("button",{name:"Disconnect Weave",exact:true});
      if (await disconnect.isVisible()) await disconnect.click();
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
