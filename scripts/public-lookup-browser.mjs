/** Run after npm run build with Chrome and playwright-core. Only the test
 * injects a verified-session fixture, planner answers and loopback routing. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const root = pathToFileURL(process.cwd() + "/");
const { Library } = await import(new URL("src/platform/fixtures/catalog.ts", root));
const { videoMcp } = await import(new URL("src/platform/video-mcp/server.ts", root));
const { socialMcp } = await import(new URL("src/platform/social-mcp/server.ts", root));
const origin = "http://127.0.0.1:4398";
const server = spawn(process.execPath, ["scripts/desk.ts", "4398"], { stdio: ["ignore", "pipe", "inherit"] });
const peers = new Map();
const servers = [];
let browser;
let frameDb;
try {
  await Promise.race([once(server.stdout, "data"), once(server, "exit").then(() => { throw Error("No desk"); })]);
  for (const site of ["SOCIAL", "VIDEO"]) {
    const address = "https://" + site.toLowerCase() + ".example";
    const ctx = { site, origin: address, desk: origin, db: new Library(site) };
    if (site === "VIDEO") frameDb = ctx.db;
    const mcp = site === "SOCIAL" ? socialMcp : videoMcp;
    const local = createServer(async (req, res) => {
      if (!await mcp(req, res, req.url, ctx)) res.writeHead(404).end();
    });
    servers.push(local);
    local.listen(0, "127.0.0.1");
    await once(local, "listening");
    peers.set(address, "http://127.0.0.1:" + local.address().port);
  }
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(7000);
  const sent = [], errors = [], extra = [];
  let setup = "ready";
  page.on("dialog", async dialog => {
    assert.match(dialog.message(), /^Start a new case/);
    await dialog.accept();
  });
  let waitForFrame;
  let frameSending;
  page.on("pageerror", error => errors.push(error.stack));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === "https://desk.example" &&
        ["/agent-manifest.json", "/desk.network.json"].includes(url.pathname)) {
      assert.equal(request.method(), "GET");
      const response = await route.fetch({ url: origin + url.pathname });
      return route.fulfill({ response, headers: {...response.headers(),
        "access-control-expose-headers": "access-control-allow-origin"} });
    }
    if (url.origin === origin && url.pathname.endsWith("/ui/main.js")) {
      const response = await route.fetch();
      const text = await response.text();
      // Standalone chat never has partners. Mount only D17 with the real
      // verified DESK graph and a fixture for the chat handoff.
      const inject = `
        const config = localLimits();
        config.limits.remote = ${["both", "rate", "lost", "finish", "unavailable"].includes(setup) ? 16 : 6};
        config.maximum.remote = ${["both", "rate", "lost", "finish", "unavailable"].includes(setup) ? 16 : 8};
        ${setup === "fixed" ? "config.maximum.agent = config.limits.agent = 2;" : ""}
        ${setup === "resumeFailure" ? "config.limits.seconds = 2; config.maximum.seconds = 32; globalThis.selections = 0;" : ""}
        const fixture = new Map();
        globalThis.expireFrame = () => fixture.delete("VIDEO");
        globalThis.planCalls = 0;
        for (const site of ["VIDEO", "SOCIAL"]) fixture.set(site, {
          site, tab: "T", account: "A", space: 1, session: "S", expires: Date.now() + 60000,
          origin: "https://" + site.toLowerCase() + ".example" });
        const panel = investigationPanel(${setup === "blocked" ? "new Map()" : "fixture"}, {
          config, register: receive => { globalThis.beginIntake = () => receive("", [], undefined, ["subject"]); },
          choose: async ({ clues, types, details }) => {
            globalThis.planCalls++;
            if (details?.length) {
              const picked = details.at(-1);
              (globalThis.detailCalls ??= []).push([details.length, picked]);
              return picked;
            }
            ${setup === "finish" ? "if (globalThis.planCalls > 1) return { finish: true };" : ""}
            ${setup === "early" ? "return { finish: true };" : ""}
            ${setup === "failure" ? 'throw new Error("private detail");' : ""}
            const { site, clue, clueRef } = clues.find(item => item.site === "VIDEO") ?? clues[0];
            ${setup === "invalid" ? 'if (globalThis.planCalls === 1) return { site, clue, clueRef:"invented", type:types[0] };' : ""}
            return { site, clue, clueRef, type: types[0] };
          },
          propose: async ({ target }) => {
            ${setup === "resumeFailure" ? 'if (++globalThis.selections === 1) return new Promise(() => {}); throw Error("unavailable");' : ""}
            return { action: "get_post_public",
            args: ${setup === "swap" ? '{ ...target, postId: "52" }' : "target"} }; },
          openPeer: () => false
        });
        const investigation = (session, redraw) => panel(session, redraw, graph);`;
      assert.ok(text.includes("const investigation = investigationPanel(new Map());"));
      const graph = 'import { loadDeskNetwork } from "../../executor/desk-network.js"; const graph = await loadDeskNetwork("https://desk.example");';
      return route.fulfill({ response, body: graph+"\n"+text.replace("const investigation = investigationPanel(new Map());", inject) });
    }
    if (url.origin === origin) return route.continue();
    if (!peers.has(url.origin)) {
      extra.push(url.origin);
      return route.abort();
    }
    const body = request.postDataJSON();
    if (request.method() !== "OPTIONS") sent.push({ origin: url.origin, phase: body?.method ?? url.pathname });
    if (setup === "unavailable" && url.origin === "https://video.example" && url.pathname === "/agent-manifest.json") {
      return route.fulfill({ status: 503, headers: { "Access-Control-Allow-Origin": origin }, body: "" });
    }
    if (setup === "rate" && url.origin === "https://video.example" && body?.method === "tools/call") {
      return route.fulfill({ status: 429, headers: { "Access-Control-Allow-Origin": origin }, body: "" });
    }
    if (waitForFrame && body?.params?.arguments?.postId === "51") {
      frameSending.resolve();
      await waitForFrame.promise;
    }
    const headers = { Origin: origin };
    if (body) headers["Content-Type"] = "application/json";
    const response = await fetch(peers.get(url.origin) + url.pathname, {
      method: request.method(), headers, body: request.postData() ?? undefined, redirect: "manual",
    });
    const data = Buffer.from(await response.arrayBuffer());
    if (setup === "changed" && body?.params?.arguments?.alias === "demo") {
      const result = JSON.parse(data.toString());
      result.result.structuredContent.posts[0].version = 2;
      return route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": origin,
        "Content-Type": "application/json" }, body: JSON.stringify(result) });
    }
    const returned = { "Access-Control-Allow-Origin": response.headers.get("access-control-allow-origin") ?? "" };
    for (const key of ["access-control-allow-methods", "access-control-allow-headers", "content-type"]) {
      if (response.headers.has(key)) returned[key] = response.headers.get(key);
    }
    return route.fulfill({ status: response.status, headers: returned, body: data });
  });
  const checks = page.locator("#checks");
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const see = value => page.waitForFunction(s => document.querySelector("#checks").textContent.includes(s), value);
  async function startCase() {
    await page.goto(origin);
    await page.click("#start-intake");
    await page.selectOption("#provider-choice", "custom");
    await page.fill("#model-provider", "https://provider.example/v1");
    await page.fill("#model-name", "fixture");
    await page.fill("#model-key", "fixture-only");
    assert.equal(await page.isChecked("#provider-consent"), false);
    await page.check("#provider-consent");
    await page.click('[data-agent-check="key-save"]');
    await page.locator("#chat-message").waitFor();
    assert.match(await page.locator("#model-status").textContent(), /Settings saved/);
    await page.evaluate(() => globalThis.beginIntake());
  }
  // The conversation now dispatches this event after the visitor reviews
  // the scope. An ordinary form submission must never start a lookup.
  async function review() {
    const form = page.locator("#intake");
    const before = sent.length;
    await form.evaluate(el => el.requestSubmit());
    assert.equal(await form.isVisible(), true);
    assert.equal(await page.evaluate(() => globalThis.planCalls), 0);
    assert.equal(sent.length, before);
    await form.evaluate(el => el.dispatchEvent(new Event("review-investigation")));
  }
  async function begin(site = "VIDEO") {
    const before = sent.length;
    await startCase();
    const form = page.locator("#intake");
    await form.locator("[name=subject]").selectOption("SELF_ADULT");
    await form.locator("[name=region]").selectOption("US");
    await form.locator("[value=NCII]").check();
    await form.locator("[name=intimate]").selectOption("unknown");
    const both = ["both", "rate", "lost", "unavailable"].includes(setup);
    await form.locator("[name=addresses]").fill(both
      ? "https://video.example/VIDEO/51\nhttps://video.example/VIDEO/52\nhttps://social.example/PHOTO/17"
      : setup === "double" ? "https://video.example/VIDEO/51\nhttps://video.example/VIDEO/52\nhttps://video.example/VIDEO/40"
      : site === "VIDEO"
      ? "https://video.example/VIDEO/51\nhttps://video.example/VIDEO/52"
      : "https://social.example/PROFILE/17\nhttps://social.example/PHOTO/17");
    const allowed = form.locator("[name=" + site + "]");
    const label = await allowed.locator("..").innerText();
    assert.match(label, /Look up my confirmed names or posts/);
    assert.ok(label.includes("https://" + site.toLowerCase() + ".example"));
    assert.equal(await allowed.isChecked(), false);
    await allowed.check();
    if (both) await form.locator("[name=SOCIAL]").check();
    assert.equal(sent.length, before);
    await review();
  }

  await begin();
  await see("Used 6 of 6 remote calls");
  assert.equal(sent.length, 6);
  assert.ok(sent.every(item => item.origin === "https://video.example"));
  assert.match(await checks.innerText(), /tools\/list.*Known unfinished tasks: 1.*tools\/call.*2 more remote calls.*charge extra/);
  await click("View current results");
  const prepareFrame = page.getByRole("button", { name: "Allow Frame preparation", exact: true });
  assert.equal(await prepareFrame.isEnabled(), true);
  await prepareFrame.click();
  await page.getByRole("button", { name: "Recheck Frame", exact: true }).waitFor();
  await click("Withdraw Frame preparation");
  assert.equal(sent.length, 6);
  await click("Continue");
  await see("Public posts checked: 2");
  assert.equal(sent.length, 7);
  assert.equal(await checks.locator("button").count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await click("Withdraw Frame permission");
  await see("site permission withdrawn");
  assert.match(await checks.innerText(), /Public posts checked: 0/);

  await begin("SOCIAL");
  await see("Used 6 of 6 remote calls");
  assert.ok(sent.slice(7).every(s => s.origin === "https://social.example"));
  assert.equal(sent.length, 13);
  await page.locator("#setup:not([open]) > summary").click();
  await page.click("#change-provider");
  await page.fill("#model-key", "fixture-replacement");
  assert.equal(await page.isChecked("#provider-consent"), false);
  await page.check("#provider-consent");
  await page.click('[data-agent-check="key-save"]');
  await page.locator("#lookup-error").filter({hasText: "Settings changed"}).waitFor();
  assert.equal(await checks.locator("button").count(), 0);
  assert.equal(sent.length, 13);
  await page.click("#withdraw");
  await page.click("#end-session");
  await page.click("#start-intake");
  assert.equal(await checks.innerText(), "");
  setup = "blocked";
  await begin();
  await click("Open Frame window");
  assert.match(await page.locator("#lookup-error").innerText(), /Window blocked/);
  await click("Open Frame window");
  assert.equal(sent.length, 13);
  setup = "both";
  for (const renew of [false, true]) {
    frameSending = Promise.withResolvers();
    waitForFrame = Promise.withResolvers();
    const count = sent.length;
    await begin();
    await frameSending.promise;
    await click("Withdraw Weave permission");
    if (renew) await click("Approve Weave lookup");
    waitForFrame.resolve();
    await see("Public posts checked: " + (renew ? 3 : 2));
    assert.equal(sent.length, count + (renew ? 13 : 7));
    assert.equal(sent.slice(count).filter(s => s.phase === "tools/call").length, renew ? 3 : 2);
  }
  setup = "double";
  const first = sent.length;
  await begin();
  await see("Used 6 of 6 remote calls");
  const remaining = await page.evaluate(() => {
    const button = document.querySelector("#checks button");
    button.click();
    const count = document.querySelectorAll("#checks button").length;
    button.click();
    document.querySelector("#checks button")?.click();
    return count;
  });
  await see("Public posts checked: 3");
  assert.equal(sent.length, first + 8);
  assert.equal(remaining, 0);
  const after = sent.length;
  setup = "rate";
  await begin();
  await see("Public posts checked: 1");
  assert.match(await page.locator("#lookup-error").innerText(), /Frame.*limited/);
  assert.equal(sent.length, after + 12);
  assert.deepEqual(sent.slice(after).filter(s => s.phase === "tools/call").map(s => s.origin),
    ["https://video.example", "https://social.example"]);
  setup = "fixed";
  const fixed = sent.length;
  await begin();
  await see("Public posts checked: 1");
  assert.match(await page.locator("#lookup-error").innerText(), /Frame.*agent calls/i);
  assert.doesNotMatch(await checks.innerText(), /additional allowance required/);
  assert.equal(await checks.locator("button").count(), 0);
  assert.equal(sent.length, fixed + 6);
  setup = "finish";
  const previous = sent.length;
  await begin();
  await see("Public posts checked: 1");
  assert.equal(await page.evaluate(() => globalThis.planCalls), 2);
  assert.match(await checks.innerText(), /Frame.*not yet checked.*1/);
  assert.equal(await checks.locator("button").count(), 0);
  assert.equal(sent.length, previous + 6);
  for (setup of ["early", "failure"]) {
    await begin();
    await page.waitForFunction(() => document.querySelector("#lookup-error").textContent.includes("paused"));
    assert.doesNotMatch(await page.locator("#lookup-error").innerText(), /private detail/);
    assert.equal(await page.evaluate(() => globalThis.planCalls), 1);
    assert.equal(sent.length, previous + 6);
  }
  setup = "lost";
  frameSending = Promise.withResolvers();
  waitForFrame = Promise.withResolvers();
  await begin();
  await frameSending.promise;
  await page.evaluate(() => globalThis.expireFrame());
  waitForFrame.resolve();
  await see("site session ended or changed");
  await see("Public posts checked: 1");
  assert.deepEqual(sent.slice(previous + 6).filter(s => s.phase === "tools/call").map(s => s.origin),
    ["https://video.example", "https://social.example"]);
  setup = "resumeFailure";
  const beforeResume = sent.length;
  await begin();
  await click("Continue");
  await page.getByRole("button", { name: "Resume investigation" }).waitFor();
  assert.match(await page.locator("#lookup-error").innerText(), /paused/);
  assert.deepEqual(await page.evaluate(() => [globalThis.planCalls, globalThis.selections]), [1, 2]);
  assert.equal(sent.slice(beforeResume).filter(s => s.phase === "tools/call").length, 0);
  setup = "unavailable";
  const held = sent.length;
  await begin();
  await page.waitForFunction(() => document.querySelector("#lookup-error").textContent.includes("on hold"));
  assert.equal(sent.length, held + 1);
  await click("Withdraw Frame permission");
  assert.equal(await page.getByRole("button", { name: "Withdraw Weave permission" }).count(), 1);
  assert.equal(await page.getByRole("button", { name: "Resume investigation" }).count(), 1);
  await click("Resume investigation");
  await see("Public posts checked: 1");
  assert.equal(sent.length, held + 7);
  assert.ok(sent.slice(held + 1).every(s => s.origin === "https://social.example"));
  for (setup of ["invalid", "swap"]) {
    const before = sent.length;
    await begin();
    await page.waitForFunction(() => document.querySelector("#lookup-error").textContent.includes("paused"));
    assert.equal(sent.length, before + (setup === "swap" ? 5 : 0));
    assert.equal(await page.getByRole("button", { name: "Resume investigation" }).count(), 1);
    assert.equal(await page.getByRole("button", { name: "End investigation" }).count(), 1);
    if (setup === "invalid") {
      await click("Resume investigation");
      await see("Used 6 of 6 remote calls");
      assert.equal(sent.length, before + 6);
    } else {
      await click("End investigation");
      assert.equal(sent.length, before + 5);
      assert.equal(await page.locator("#site-access button").count(), 0);
    }
  }
  // Install a test-only K01 status port. The actual compiled D17 panel
  // and executor still plan, check, send, compare and render the results.
  const mixed = [];
  for (setup of ["empty", "changed", "limited"]) {
    await page.goto(origin);
    const count = sent.length;
    const result = await page.evaluate(async scenario => {
      const { lookupPanel } = await import("/desk/chat/ui/lookup-panel.js");
      const { Device } = await import("/desk/investigation/device.js");
      const { startInvestigation } = await import("/desk/investigation/investigation.js");
      const { localLimits } = await import("/desk/executor/read-ledger.js");
      const origin = "https://video.example";
      const owner = { caseId: "C", person: "P" };
      const expires = Date.now() + 60000;
      let checked = 0;
      const core = {
        current: scope => ({ scope, revision: 1, expiresAt: expires,
          evaluation: { ready: true, modelVersion: "m1", module: "HASH" },
          reference: { allowed: true, consented: true, released: true, module: "HASH", ready: true, modelVersion: "m1",
            installed: "m1", source: "COPY", ref: "H1", purpose: "HASH" } }),
        async compare() { checked++; return { verdict: "NO_MATCH", performed: ["pdq", "sscd"] }; },
        destroy() {},
      };
      Device.prototype.installed = kind => kind === "COPY" ? core : undefined;
      const addresses = [origin + "/VIDEO/51"];
      if (scenario !== "changed") addresses.push(origin + "/VIDEO/" + (scenario === "empty" ? "404" : "52"));
      const desk = startInvestigation({ ...owner, type: "NCII", types: ["NCII"], intimate: true, subject: "SELF_ADULT",
        region: "US", addresses, captures: scenario === "changed" ?
          [{ site: "VIDEO", ocr: "demo", edited: "demo", confirmed: true }] : [] },
      site => ({ ...owner, site, tab: "T", account: "A", space: 1, session: "S", expires, origin }));
      const config = localLimits();
      if (scenario === "limited") config.limits.remote = 6;
      let peerChanges = 0;
      const { resetOnAbort } = await import("/desk/write/reset-signal.js");
      const reset = resetOnAbort(new AbortController().signal);
      const panel = lookupPanel(desk, new Map([["VIDEO", { lookup: true, scope: "TARGETS" }]]),
        () => peerChanges++, () => reset, new Map(), {
        config,
        async choose({ clues, checks }) {
          const first = clues.find(c => c.clue === "ACCOUNT") ?? clues[0];
          if (first) {
            const { site, clue, clueRef } = first;
            return { site, clue, clueRef, type: "NCII" };
          }
          const check = checks.find(c => c.status === "PENDING");
          return check ? { kind: check.kind, candidateRef: check.candidateRef } : { finish: true };
        },
        propose: async ({ target }) => ({ args: target, action: "alias" in target ? "lookup_profile" : "get_post_public" }),
      });
      desk.request("COPY", { consented: true, source: "COPY", material: "original" });
      await panel.advance();
      const summary = document.querySelector("#checks").textContent;
      panel.end();
      return { checked, summary, peerChanges };
    }, setup);
    assert.equal(result.peerChanges, 0);
    mixed.push([setup, result.checked, sent.length - count, result.summary.includes("Used 6 of 6 remote calls")]);
  }
  assert.deepEqual(mixed, [["empty", 1, 7, false], ["changed", 2, 7, false], ["limited", 1, 6, true]]);
  setup = "list";
  const intake = page.locator("#intake");
  async function startList() {
    await startCase();
    await intake.locator("[name=subject]").selectOption("SELF_ADULT");
    await intake.locator("[name=region]").selectOption("US");
    await intake.locator("[value=NCII]").check();
    await intake.locator("[name=intimate]").selectOption("unknown");
  }
  await startList();
  const beforeList = sent.length;
  await intake.locator("[name=addresses]").fill("https://video.example/VIDEO/51");
  assert.ok(await intake.locator("[name=explore-VIDEO]").isDisabled());
  await intake.locator("[name=VIDEO]").check();
  assert.equal(await intake.locator("[name=explore-VIDEO]").isChecked(), false);
  await intake.locator("[name=explore-VIDEO]").check();
  await intake.locator("[name=VIDEO]").uncheck();
  assert.equal(await intake.locator("[name=explore-VIDEO]").isChecked(), false);
  await intake.locator("[name=addresses]").fill("");
  await intake.locator("[name=VIDEO]").check();
  assert.equal(sent.length, beforeList);
  await review();
  await see("Locations awaiting review: 6");
  await see("Public posts checked: 0");
  await see("only the location is known");
  assert.doesNotMatch(await checks.innerText(), /No related posts/);
  assert.equal(sent.length, beforeList + 6);
  assert.equal(await page.evaluate(() => globalThis.planCalls), 0);
  assert.match(await checks.innerText(), /representative images only/);
  await click("Withdraw Frame permission");
  await see("Public posts checked: 0");
  assert.doesNotMatch(await checks.innerText(), /Locations awaiting review/);
  assert.deepEqual(await page.evaluate(() => [sessionStorage.length, localStorage.length]), [0, 0]);
  await startCase();
  await intake.locator("[name=subject]").selectOption("SELF_ADULT");
  await intake.locator("[name=region]").selectOption("US");
  await intake.locator("[value=IMPERSONATION]").check();
  await intake.locator("[name=intimate]").selectOption("no");
  await intake.locator("[name=VIDEO]").check();
  const beforeIdentity = sent.length;
  const identityReads = [];
  const recordRead = req => {
    if (req.method() !== "POST" || new URL(req.url()).origin !== "https://video.example") return;
    const params = req.postDataJSON()?.params;
    if (params?.name === "get_post_public") identityReads.push(params.arguments.postId);
  };
  page.on("request", recordRead);
  await review();
  await see("Known unfinished tasks: 6");
  await see("Public posts checked: 0");
  assert.equal(sent.length, beforeIdentity + 6);
  assert.equal(await page.evaluate(() => globalThis.planCalls), 0);
  assert.deepEqual(identityReads, []);
  await click("Continue");
  await see("Public posts checked: 2");
  await see("Locations awaiting review: 4");
  assert.equal(sent.length, beforeIdentity + 8);
  page.off("request", recordRead);
  const [calls, choices] = await page.evaluate(() => [globalThis.planCalls, globalThis.detailCalls]);
  assert.equal(calls, 2);
  assert.deepEqual(choices.map(([count, picked]) => [count, picked.site, picked.type]),
    [[6, "VIDEO", "IMPERSONATION"], [5, "VIDEO", "IMPERSONATION"]]);
  assert.equal(new Set(choices.map(([, picked]) => picked.candidateRef)).size, 2);
  assert.equal(identityReads.length, 2);
  assert.equal(new Set(identityReads).size, 2);
  // A verified empty page is different from zero inspected locations.
  for (const row of frameDb.rows()) assert.ok(frameDb.moderate({ identity: "OPERATOR", epoch: 3 }, row, "PRIVATE"));
  assert.equal(frameDb.rows().length, 0);
  await startList();
  await intake.locator("[name=VIDEO]").check();
  await review();
  await see("No related posts were found in the public list checked on Frame.");
  await click("Withdraw Frame permission");
  await see("Public posts checked: 0");
  assert.doesNotMatch(await checks.innerText(), /No related posts/);
  // Both ends must obtain the very same derivative from the existing
  // synthetic sources. Do not upload either the source or its digest.
  const manifest = JSON.parse(await readFile("dist/compare/manifest.json", "utf8"));
  const inputs = Object.keys(manifest).filter(key => key.endsWith(".SMALL"));
  assert.equal(inputs.length, 7);
  for (const key of inputs) {
    const input = await readFile("src/platform/media/" + key.split(".")[0] + ".jpg");
    const matches = await page.evaluate(async ({ source, id }) => {
      const { normalizeCopy } = await import("/platform/compare/normalize.js");
      const raw = Uint8Array.from(atob(source), value => value.charCodeAt(0));
      const bytes = await normalizeCopy(raw);
      try {
        const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
        return Array.from(hash, x => x.toString(16).padStart(2, "0")).join("") === id;
      } finally { raw.fill(0); bytes.fill(0); }
    }, { source: input.toString("base64"), id: manifest[key].id });
    assert.ok(matches);
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(extra, []);
  console.log("PASS D17: origin, both peers, view, double click, withdrawal, 429, cap, finish, session loss, model error, settings, window, mobile.");
} finally {
  server.kill();
  for (const local of servers) { local.close(); local.closeAllConnections(); }
  await browser?.close();
}
