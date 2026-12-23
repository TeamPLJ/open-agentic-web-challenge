/** Run after npm run build with Chrome and playwright-core. Only the test
 * injects a verified-session fixture, planner answers and loopback routing. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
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
try {
  await Promise.race([once(server.stdout, "data"), once(server, "exit").then(() => { throw Error("No desk"); })]);
  for (const site of ["SOCIAL", "VIDEO"]) {
    const address = "https://" + site.toLowerCase() + ".example";
    const ctx = { site, origin: address, desk: origin, db: new Library(site) };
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
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && url.pathname.endsWith("/ui/main.js")) {
      const response = await route.fetch();
      const text = await response.text();
      // This is the only change to the actual compiled screen.
      const inject = `
        import { localLimits } from "/desk/executor/read-ledger.js";
        const config = localLimits();
        config.limits.remote = 6;
        config.maximum.remote = 8;
        const fixture = new Map();
        for (const site of ["VIDEO", "SOCIAL"]) fixture.set(site, {
          site, tab: "T", account: "A", space: 1, session: "S", expires: Date.now() + 60000,
          origin: "https://" + site.toLowerCase() + ".example" });
        const investigation = investigationPanel(${setup === "blocked" ? "new Map()" : "fixture"}, {
          config,
          choose: async ({ clues, types }) => {
            const { site, clue, clueRef } = clues[0];
            return { site, clue, clueRef, type: types[0] };
          },
          propose: async ({ target }) => ({ action: "get_post_public", args: target }),
          openPeer: () => false
        });`;
      assert.ok(text.includes("const investigation = investigationPanel(new Map());"));
      return route.fulfill({ response, body: text.replace("const investigation = investigationPanel(new Map());", inject) });
    }
    if (url.origin === origin) return route.continue();
    if (!peers.has(url.origin)) {
      extra.push(url.origin);
      return route.abort();
    }
    const body = request.postDataJSON();
    if (request.method() !== "OPTIONS") sent.push({ origin: url.origin, phase: body?.method ?? url.pathname });
    const headers = { Origin: origin };
    if (body) headers["Content-Type"] = "application/json";
    const response = await fetch(peers.get(url.origin) + url.pathname, {
      method: request.method(), headers, body: request.postData() ?? undefined, redirect: "manual",
    });
    const data = Buffer.from(await response.arrayBuffer());
    const returned = { "Access-Control-Allow-Origin": response.headers.get("access-control-allow-origin") ?? "" };
    for (const key of ["access-control-allow-methods", "access-control-allow-headers", "content-type"]) {
      if (response.headers.has(key)) returned[key] = response.headers.get(key);
    }
    return route.fulfill({ status: response.status, headers: returned, body: data });
  });
  const checks = page.locator("#checks");
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const see = value => page.waitForFunction(s => document.querySelector("#checks").textContent.includes(s), value);
  async function begin(site = "VIDEO") {
    const before = sent.length;
    await page.goto(origin);
    await click("New case");
    const form = page.locator("#intake");
    await form.locator("[name=subject]").selectOption("SELF_ADULT");
    await form.locator("[name=region]").selectOption("US");
    await form.locator("[value=NCII]").check();
    await form.locator("[name=intimate]").selectOption("unknown");
    await form.locator("[name=addresses]").fill(site === "VIDEO"
      ? "https://video.example/VIDEO/51\nhttps://video.example/VIDEO/52"
      : "https://social.example/PROFILE/17\nhttps://social.example/PHOTO/17");
    const allowed = form.locator("[name=" + site + "]");
    const label = await allowed.locator("..").innerText();
    assert.match(label, /Look up my confirmed names or posts/);
    assert.ok(label.includes("https://" + site.toLowerCase() + ".example"));
    assert.equal(await allowed.isChecked(), false);
    await allowed.check();
    assert.equal(sent.length, before);
    await click("Review investigation");
  }

  await begin();
  await see("Used 6 of 6 remote calls");
  assert.equal(sent.length, 6);
  assert.ok(sent.every(item => item.origin === "https://video.example"));
  assert.match(await checks.innerText(), /tools\/list.*Unfinished lookups: 1.*tools\/call.*2 more remote calls.*charge extra/);
  await click("View current results");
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
  await page.locator("#key-form").evaluate(form => form.requestSubmit());
  assert.match(await page.locator("#lookup-error").innerText(), /Settings changed/);
  assert.equal(await checks.locator("button").count(), 0);
  assert.equal(sent.length, 13);
  await click("New case");
  assert.equal(await checks.innerText(), "");
  setup = "blocked";
  await begin();
  await click("Open Frame window");
  assert.match(await page.locator("#lookup-error").innerText(), /Window blocked/);
  await click("Open Frame window");
  assert.equal(sent.length, 13);
  assert.deepEqual(await page.evaluate(() => [sessionStorage.length, localStorage.length]), [0, 0]);
  assert.deepEqual(errors, []);
  assert.deepEqual(extra, []);
  console.log("PASS D17: exact origin, two real loopback peers, view, continue, withdrawal, settings, blocked window, mobile.");
} finally {
  server.kill();
  for (const local of servers) { local.close(); local.closeAllConnections(); }
  await browser?.close();
}
