import { observeFlow, settled, ordinaryView } from "./flow-observe.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { models, wireSize } from "../src/desk/investigation/model-versions.ts";
const transfers = model => Math.ceil(model.size / wireSize);

const provider = "https://model.example/v1";
const secret = "PrivateCanary812";
const approve = "Approve and send demo report";

// Only intercept the model planner and simulate missing downloads. The camera
// inputs, WASM, comparisons, site requests and receipt all use the shipped flow.
export async function checkCore(browser, sites) {
  for (const scenario of ["partial", "own", "combined"]) await runCase(browser, sites, scenario);
}

async function runCase(browser, sites, scenario) {
  const samples = process.env.PLJ_LOCAL_RILEY ?? "samples/Riley";
  const faces = [1, 2, 3].map(i => join(samples, "face-" + i + ".jpg"));
  const original = join(samples, "original.jpg");
  const combined = scenario === "combined", partial = scenario === "partial", own = scenario === "own";
  const context = await browser.newContext({ serviceWorkers: "block" });
  context.setDefaultTimeout(12000);
  const requests = [], reports = [], issues = [], decisions = [];
  const parts = new Set();
  const peers = [sites.SOCIAL.origin, sites.VIDEO.origin];
  let failedParts = 0, modelCalls = 0, permitted = false, missing = combined || partial;
  const receiver = readFileSync("dist/local/desk/desk/executor/receive-photo.js", "utf8");
  assert.ok(receiver.includes("return work.completed;"));
  context.on("page", tab => tab.on("pageerror", e => issues.push(e.name)));
  const page = await context.newPage();
  const click = name => page.getByRole("button", { name, exact: true }).click();
  page.on("console", msg => {
    if (msg.text().startsWith("verified:")) decisions.push(JSON.parse(msg.text().slice(9)));
  });
  try {
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname;
      const body = req.postData() ?? "";
      const headersText = JSON.stringify(req.headers());
      if (/PrivateCanary812|original\.jpg|face-[123]\.jpg|auraface|embedding|data:image|\/9j\//i.test(body + req.url() + headersText) ||
          body.length > 32768 || /"(?:auraface|sface|pdq|sscd|features|embedding|pixels|score|landmarks|faceVector|faceTemplate)"\s*:/i.test(body)) issues.push("unexpected private content or size " + path);
      if (req.url() === provider + "/chat/completions") {
        if (!permitted) issues.push("provider before consent");
        const headers = { "access-control-allow-origin": sites.DESK.origin,
          "access-control-allow-headers": "authorization,content-type" };
        if (req.method() === "OPTIONS") return route.fulfill({ headers, status:204 });
        if (req.headers().authorization !== "Bearer fixture-key" || /@riley.daily|caseId|Riley|IMPERSONATION|SYNTHETIC/.test(body))
          issues.push("unexpected model data or credential");
        modelCalls++;
        const data = JSON.parse(req.postDataJSON().messages.at(-1).content);
        const reply = data.choices?.[0] ?? data.allowedRead ?? { delegate:"Normalizer" };
        return route.fulfill({ headers, json:{ choices:[{ message:{ content:JSON.stringify(reply) } }] } });
      }
      if (req.headers().authorization || body.includes("fixture-key")) issues.push("unexpected credential");
      if (url.origin === sites.DESK.origin) {
        if (combined && path === "/desk/executor/receive-photo.js") {
          return route.fulfill({ contentType:"text/javascript", body:receiver
            .replace("return work.completed;",
            'console.log("verified:" + JSON.stringify([service + "/" + postId, copy ? "copy" : "face", work.completed.finding.code, work.completed.finding.basis, work.completed.same])); return work.completed;') });
        }
        if (path.startsWith("/models/")) {
          // Let copy registration finish before exercising the failed face download and retry.
          if (missing && (partial || !path.startsWith("/models/" + models.sscd.id + "/"))) {
            failedParts++;
            return route.fulfill({ status:404, body:"" });
          }
          parts.add(path);
        }
        return route.continue();
      }
      if (!peers.includes(url.origin)) {
        issues.push("unexpected origin " + url.origin);
        return route.abort();
      }
      requests.push(path);
      if (req.method() === "POST") {
        if (path === "/private/work/report") reports.push(req.postDataJSON());
        if (path === "/compare/ticket" || path === "/compare/image") issues.push("split request");
        const keys = path === "/compare/fetch" ? ["postId","purpose","quality","service","version"] : null;
        if (keys && Object.keys(req.postDataJSON()).sort().join() !== keys.join()) issues.push("compare fields");
      }
      return route.continue();
    });
    await observeFlow(page, sites.DESK.origin);
    await page.goto(sites.DESK.origin);
    await click("New case");
    await page.fill("#model-provider", provider);
    await page.fill("#model-name", "fixture");
    await page.fill("#model-key", "fixture-key");
    await page.click('[data-agent-check="key-save"]');
    await page.waitForSelector("#chat-message");
    await page.click("#private-entry");
    const ids = combined ? ["1001","1095","1074","1080","1002","2002"] :
      partial ? ["1001","1095"] : ["1053"];
    const addresses = ids.map(id => id === "2002" ?
      sites.VIDEO.origin + "/VIDEO/" + id : sites.SOCIAL.origin + "/PHOTO/" + id).join("\n");
    await page.selectOption("[name=subject]", "SELF_ADULT");
    await page.selectOption("[name=region]", "US");
    await page.check(combined ? "[value=IMPERSONATION]" : "[value=SYNTHETIC]");
    await page.selectOption("[name=intimate]", "no");
    await page.fill("[name=addresses]", addresses);
    const open = async id => {
      if (!await page.locator(id).evaluate(node => node.open)) await page.locator(id + " > summary").click();
    };
    if (!partial) await open("#statement");
    if (combined) {
      await page.fill("[name=identity]", "Riley");
      await page.check("[name=unauthorized]");
    }
    if (own) {
      await open("#exclusions");
      await page.fill("[name=change]", "My face was pasted into an endorsement. " + secret);
      await click("Add an account");
      await page.selectOption("[name=excludedSite]", "SOCIAL");
      await page.selectOption("[name=excludedRole]", "OWN");
      await page.fill("[name=excludedAlias]", "@riley.daily");
      await click("Confirm exclusion");
    }
    if (!partial) await page.check("[name=face]");
    if (!own) await page.check("[name=copy]");
    await page.check("#lookup-options [name=SOCIAL]");
    if (combined) await page.check("#lookup-options [name=VIDEO]");
    await click("Review investigation");
    assert.deepEqual(requests, []);
    for (const site of combined ? ["Weave","Frame"] : ["Weave"]) {
      const opened = page.waitForEvent("popup");
      await click("Connect " + site);
      await opened;
      await page.getByText("Withdraw " + site + " permission", { exact:true }).waitFor();
    }
    assert.equal(parts.size + failedParts + modelCalls, 0);
    assert.ok(!requests.some(path => path.startsWith("/compare/")));
    const allowFace = "I consent to face comparison on connected sites";
    const start = performance.now();
    if (combined || partial) {
      await page.setInputFiles("#copy-photo", original);
      assert.equal(parts.size + failedParts + modelCalls, 0);
      await click("Allow copy comparison");
      await page.getByText("Reference registered. Shared image ready on this device.").waitFor({ timeout:120000 });
      assert.equal(await page.isVisible("#copy-photo"), false);
      assert.equal(failedParts, Number(partial));
      assert.equal(parts.size, partial ? 0 : transfers(models.sscd));
      console.log(scenario, "copy ready", Math.round(performance.now() - start), "ms elapsed");
    }
    if (!partial) {
      await page.setInputFiles("#face-photos", faces);
      assert.equal(parts.size, combined ? transfers(models.sscd) : 0);
      assert.equal(failedParts + modelCalls, 0);
      assert.ok(!requests.some(path => path.startsWith("/compare/")));
      if (combined) {
        await click(allowFace);
        await page.getByText(/Reference unavailable or expired|Registration on hold/).waitFor();
        assert.equal(await page.locator("#face-photos").inputValue(), "");
        assert.equal(requests.filter(p => p.startsWith("/compare/")).length, 0);
        assert.equal(failedParts, 1);
        missing = false;
        await page.setInputFiles("#face-photos", faces);
      }
      await click(allowFace);
      await page.getByText("Reference registered. Face photos ready on this device.").waitFor({ timeout:90000 });
      assert.equal(await page.isVisible("#face-photos"), false);
      assert.equal(parts.size, transfers(models.det) + transfers(models.sface) + transfers(models.auraface) +
        (combined ? transfers(models.sscd) : 0));
      console.log(scenario, "face registered", Math.round(performance.now() - start), "ms elapsed");
    }
    assert.equal(modelCalls, 0);
    permitted = true;
    await click("Allow model for this investigation");
    const checks = page.locator("#checks");
    if (partial) {
      await settled(page, { investigated: 2, performed: 1, skipped: 1 });
      assert.match(await checks.textContent(), /PDQ checked 1 image.*without SSCD/);
      assert.match(await checks.innerText(), /Edited or cropped copies may be missed/);
      assert.match(await checks.innerText(), /Possible matches: 1/);
      assert.match(await checks.innerText(), /Copy — comparison inconclusive \(1\)/);
      assert.doesNotMatch(await checks.innerText(), /No match/);
      assert.equal(parts.size, 0);
    } else if (combined) {
      await settled(page, { investigated: 6, performed: 12, skipped: 0 }, 150000);
      assert.match(await checks.innerText(), /representative images only/);
      assert.doesNotMatch(await checks.innerText(), /without SSCD/);
      assert.equal(decisions.length, 12);
      for (const id of ids) {
        const key = (id === "2002" ? "VIDEO/" : "PHOTO/") + id;
        const basis = {1001:"pdq", 1095:"sscd", 2002:"sscd"}[id];
        assert.deepEqual(decisions.find(([post,kind]) => post === key && kind === "copy"),
          [key,"copy",basis ? "MATCH" : "NO_MATCH",basis ?? null,id === "1001"]);
        assert.deepEqual(decisions.find(([post,kind]) => post === key && kind === "face"),
          [key,"face",id === "1002" ? "NO_FACE" : "MATCH",id === "1002" ? null : "face",false]);
      }
    } else {
      await settled(page, { investigated: 1, performed: 1, skipped: 0 }, 60000);
      assert.match(await checks.innerText(), /Possible matches: 1/);
    }
    console.log(scenario, "completed", Math.round(performance.now() - start), "ms", modelCalls, "provider responses");
    assert.deepEqual(reports, []);
    assert.ok(!requests.includes("/private/work/report-number"));
    await click("Allow Weave preparation");
    const area = page.locator("#drafts");
    await area.getByRole("button", { name:"Recheck Weave", exact:true }).waitFor();
    const target = combined ? "1074" : ids[0];
    const row = area.locator('article[data-target="PHOTO/' + target + '"]');
    const allowed = combined;
    assert.equal(requests.filter(p => p === "/private/work/report-number").length, Number(allowed));
    assert.equal(await area.getByRole("button", { name:approve, exact:true }).count(), Number(allowed));
    assert.deepEqual(reports, []);
    if (own) assert.match(await row.innerText(), /Excluded under/);
    assert.ok(modelCalls > 0);
    if (allowed) {
      assert.match(await row.innerText(), /Form I2 · IMPERSONATION · Request RQ_/);
      await row.getByRole("button", { name:approve, exact:true }).click();
      await page.locator("#case-report").filter({hasText:"Reports: 1 sent, 1 confirmed"}).waitFor();
      assert.deepEqual(reports.map(r => r.postId), [target]);
      assert.equal(reports[0].formId, "I2");
      assert.deepEqual(Object.keys(reports[0]).sort(), ["category","formId","postId","requestId"]);
    }
    await ordinaryView(page);
    const worker = page.workers().find(w => w.url().endsWith("/infer-worker.js"));
    assert.equal(!!worker, !partial);
    if (combined || partial) {
      await click("Withdraw Weave permission");
      await page.locator(partial ? "#site-access:not([data-photo-ready])" : "#site-access[data-photo-ready]").waitFor();
      await page.locator('#case-board [data-site="SOCIAL"]').filter({hasText:"No active search permission"}).waitFor();
      assert.equal(await page.isVisible("#copy-photo"), false);
      await click("Withdraw copy permission");
      console.log("PASS local copy permission can be withdrawn after disconnect");
    }
    if (combined) assert.ok(page.workers().includes(worker), "Face permission still active on Frame");
    const stopped = worker?.waitForEvent("close", { timeout:12000 });
    if (own) await click("Withdraw face permission");
    if (combined) {
      await click("Withdraw Frame permission");
      await page.locator("#site-access:not([data-photo-ready])").waitFor();
      assert.equal(await page.inputValue("#face-photos"), "");
    }
    if (own || combined) await stopped;
    await page.click("#end-session");
    assert.equal(await page.locator("#photo-checks input").count(), 0);
    assert.equal(reports.length, Number(allowed));
    assert.deepEqual(issues, []);
    console.log("PASS", browser.version(), scenario, "confirmed", reports.map(r => r.postId));
  } catch (error) {
    console.error(issues, "model parts", parts.size, "provider", modelCalls, "recent", requests.slice(-5),
      await page.locator("#photo-checks, #checks, #investigation-status, #site-access, #drafts").allInnerTexts());
    throw error;
  } finally { await context.close(); }
}
