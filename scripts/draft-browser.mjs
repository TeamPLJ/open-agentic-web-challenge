/** Run after the desk build with Node 24, playwright-core and Chrome. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { request } from "node:http";
import { chromium } from "playwright-core";
import { createSite } from "../src/platform/server/site.ts";
import { socialMcp } from "../src/platform/social-mcp/server.ts";
import { videoMcp } from "../src/platform/video-mcp/server.ts";
import { connectFixture } from "./fixture-connect.mjs";
import { attachInbox } from "../src/platform/inbox/http.ts";

const desk = "http://127.0.0.1:4399";
const weave = "https://social.example";
const frame = "https://video.example";
let failManifest = false;
const notices = process.argv.includes("--notices");
const cancellation = notices || process.argv.includes("--cancellation");
const cancelSends = [], holds = [];
const references = cancellation || process.argv.includes("--references");
const submissions = [];
const requests = [];
const lost = process.argv.includes("--lost");
const withdraw = process.argv.includes("--withdraw");
const closed = withdraw || process.argv.includes("--closed");
let alarmTime;
const supplement = process.argv.includes("--supplement");
const caseWithdraw = process.argv.includes("--case-withdraw");
const caseReport = caseWithdraw || process.argv.includes("--case-report");
const lostCaseReply = lost && caseReport && !caseWithdraw;
const delivery = caseReport || references || supplement || closed || lost || process.argv.includes("--report");
const caseTargets = [
  { origin: weave, postId: "17", formId: "F1" },
  { origin: frame, postId: "51", formId: "Y1" },
  { origin: frame, postId: "52", formId: "Y1" },
];
const reports = [];
const statusReads = [];
const peers = new Map();
let frameBio;
const errors = [];
const contexts = [];
const lookups = [];
const server = spawn(process.execPath, ["scripts/desk.ts", "4399"], { stdio: ["ignore", "pipe", "inherit"] });
let browser;

// The B02 composition point uses the verified network and synthetic viewer, planner and B05 issuer.
// Keep real WindowProxy objects so the desk must transfer its own MessagePort.
const entry = "const investigation = investigationPanel(new Map());";
// Only the test composition point installs synthetic K metadata.
const referenceDevice = `
  const proofs = new Map();
  const device = {
    async prepare(scope, row) {
      const { caseId, site, purpose, answerVersion, grant, context: {account, session, tag} } = scope;
      const module = purpose === "HASH" ? "HASH" : "FACE";
      const modelVersion = module + "-browser-test";
      const loader = { module, modelVersion, ready: true };
      const recordIds = ["one", "two"];
      proofs.set(grant.grant, {
        binding: { caseId, site, account, session, answerVersion, tag, row, grant: grant.grant },
        result: { ref: row.ref, purpose, released: true }, allowed: true, consented: true,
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
`;
const fixture = `
  const sessions = new Map(), windows = new Map(), issued = [];
  globalThis.openSite = origin => { windows.set(origin, window.open(origin + "/#prepare", "_blank")); };
  globalThis.bindSite = ({site, origin, session, space}) => {
    sessions.set(site, { site, origin, session, tab: "T", space, account: "U1", expires: Date.now() + 120000 });
  };
  globalThis.changeOwner = account => {
    sessions.get("VIDEO").account = account;
    window.dispatchEvent(new Event("focus"));
  };
  globalThis.numbers = () => issued.map(({target, signal}) => [target, signal.aborted]);
  ${references ? referenceDevice : ""}
  const panel = investigationPanel(sessions, {
    register: receive => { globalThis.offerCase = () => receive("", [], undefined, ["subject"]); },
    ${references ? "get references() { return globalThis.useDevice ? device : undefined; }," : ""}
    choose: async ({clues, types}) => {
      if (!clues.length) return {finish: true};
      const {site, clue, clueRef} = clues[0];
      return {site, clue, clueRef, type: types[0]};
    },
    propose: async ({target}) => ({action: "get_post_public", args: target}),
    drafts: {
      siteWindow: site => windows.get(sessions.get(site)?.origin),
      issue: ${delivery ? "undefined" : `function({service, postId}, signal) {
        issued.push({target: service + "/" + postId, signal});
        return "B05-" + issued.length;
      }`}
    }
  });
  const investigation = (session, redraw) => panel(session, redraw, graph);`;

// A fulfilled EventSource would immediately disconnect. Keep openSession (including
// the real path-scoped cookie) and deliver just the initial viewer notification.
function oneEvent(source, revision) {
  const start = source.indexOf("export function watchSession()");
  assert.ok(start > 0);
  return source.slice(0, start) + `
    export function watchSession() {
      const source = new EventTarget();
      let closed = false;
      source.close = () => { closed = true; };
      openSession().then(() => {
        if (!closed) source.onmessage({data: JSON.stringify({epoch: 1, revision: ${revision}})});
      }).catch(() => source.onerror?.());
      return source;
    }`;
}

async function forward(route) {
  const req = route.request();
  const { origin, pathname, search } = new URL(req.url());
  const method = req.method();
  if (origin === "https://desk.example" && ["/agent-manifest.json","/desk.network.json"].includes(pathname)) {
    assert.equal(method, "GET");
    const response = await route.fetch({url:desk + pathname});
    return route.fulfill({response, headers:{...response.headers(),
      "access-control-expose-headers":"access-control-allow-origin"}});
  }
  if (origin === desk) {
    assert.equal(method, "GET");
    if (pathname === "/desk/chat/ui/investigation-panel.js") {
      // Stand in for the permitted bio reviewer, bound to the single current
      // video, its exact masked public text and the live investigation.
      const response = await route.fetch();
      const source = await response.text();
      const point = "const current = desk;";
      assert.ok(source.includes(point));
      return route.fulfill({response, body:source.replace(point, point + `
        globalThis.confirmBio = () => {
          const rows = current.candidateVersions();
          if (rows.length !== 1 || rows[0].target !== "VIDEO/32") return;
          const offer = current.reviewBio(rows[0].ref);
          if (offer?.profile !== "official account of [identity].") return;
          offer.confirm(current.closed);
          return offer.profile;
        };`)});
    }
    if (pathname !== "/desk/chat/ui/main.js") return route.continue();
    const response = await route.fetch();
    const source = await response.text();
    assert.ok(source.includes(entry), "Missing B02 entry");
    const graph = 'const graph = await (await import("../../executor/desk-network.js")).loadDeskNetwork("https://desk.example");';
    return route.fulfill({ response, body: graph + "\n" + source.replace(entry, fixture) });
  }
  if (failManifest && origin === weave && pathname === "/agent-manifest.json") {
    failManifest = false;
    return route.fulfill({status:503, headers:{"Access-Control-Allow-Origin":desk}, json:{}});
  }
  const peer = peers.get(origin);
  assert.ok(peer, "Unexpected destination " + origin);
  assert.equal(search, "");
  const headers = await req.allHeaders();
  const local = pathname.startsWith("/private/");
  if (method === "POST" && pathname === "/mcp") {
    assert.equal(headers.origin, desk);
    const { method: rpc, params } = req.postDataJSON();
    assert.ok(["initialize", "notifications/initialized", "tools/list", "tools/call"].includes(rpc));
    if (rpc === "tools/call") {
      assert.equal(params.name, "get_post_public");
      const { service, postId } = params.arguments;
      assert.deepEqual(params.arguments, { service, postId });
      lookups.push(service + "/" + postId);
    }
  } else if (delivery && method === "POST" && pathname.includes("/work/")) {
    assert.equal(headers.origin, origin);
    assert.ok(headers["if-match"]);
    const payload = req.postDataJSON();
    if (notices && pathname.includes("/work/notice-")) {
      assert.deepEqual(Object.keys(payload).sort(), /-(ack|show)$/.test(pathname) ? ["id","ref","token"] : ["ref"]);
    } else if (cancellation && pathname.endsWith("/cancel")) {
      assert.deepEqual(payload, { kind: "CANCEL", ref: holds.at(-1).ref, requestId: holds.at(-1).requestId });
      cancelSends.push(payload);
      if (cancelSends.length === 1) return route.fulfill({status: 412, json: {error:"CHANGED"}});
    } else if (cancellation && pathname.endsWith("/cancel-reservation")) {
      assert.deepEqual(Object.keys(payload).sort(), ["ref","requestId"]);
      holds.push(payload);
    } else if (cancellation && pathname.endsWith("/cancel-context")) {
      assert.deepEqual(Object.keys(payload), ["requestId"]);
      assert.ok(payload.requestId === submissions[0].requestId || (notices && payload.requestId === "QP1"));
    } else if (references && /\/work\/(hash|protect)$/.test(pathname)) {
      const kind = pathname.endsWith("/hash") ? "HASH" : "PROTECT";
      const ref = kind === "HASH" ? "H1" : origin === weave ? "T2" : "T1";
      assert.deepEqual(payload, { kind, ref, requestId: payload.requestId });
      assert.ok(payload.requestId && !payload.requestId.startsWith("RQ_"));
      submissions.push(payload);
    } else if (pathname.endsWith("/report-number")) assert.deepEqual(payload, {});
    else if (pathname.endsWith("/status") || pathname.endsWith("/restore-status")) {
      assert.deepEqual(Object.keys(payload), ["requestId"]);
      if (lostCaseReply) assert.equal(origin, frame);
      statusReads.push({ path: pathname, id: payload.requestId });
    }
    else {
      assert.equal(pathname, "/private/work/report");
      const expected = caseReport && !caseWithdraw ? caseTargets[reports.length] : caseTargets[1];
      assert.ok(expected, "Unexpected extra report");
      assert.equal(origin, expected.origin);
      assert.deepEqual(payload, { postId: expected.postId, formId: expected.formId, category: "NCII", requestId: payload.requestId });
      assert.match(payload.requestId, /^RQ_/);
      reports.push(payload);
      if (closed && reports.length === 1)
        return route.fulfill({status: 412, json: {error: "CHANGED"}});
    }
  } else if (method === "POST") {
    assert.equal(pathname, "/private/session");
    assert.equal(headers.origin, origin);
    assert.ok(!req.postData());
  } else {
    assert.ok(method === "GET" || (method === "OPTIONS" && pathname === "/mcp"));
  }
  if (local) {
    assert.equal(new URL(req.frame().url()).origin, origin);
    if (references && pathname.includes("/work/")) {
      if (!(notices && /\/work\/notice-(claim|show|ack|withdraw)$/.test(pathname)) && (!cancellation || !/\/work\/(my-registrations|cancel(-context|-reservation)?)$/.test(pathname)))
        assert.match(pathname, /^\/private\/work\/(hash|protect|status)(-context)?$/);
      requests.push(pathname);
    } else if (pathname.endsWith("/work/context")) {
      assert.equal(req.frame().url(), origin + "/#prepare");
      contexts.push(origin);
    } else if (pathname.includes("/preview/")) {
      assert.equal(new URL(req.frame().url()).hash, "#post/PROFILE/17");
    } else if (delivery && pathname.includes("/work/")) {
      if (!caseReport) assert.equal(origin, frame);
    }
    else assert.ok(["/private/session", "/private/state"].includes(pathname));
  }

  // The older HTTP fixture keeps its port-scoped cookie behind the HTTPS bridge.
  // Preserve the desk CORS origin and translate only same-site requests to loopback.
  const outgoing = { host: "127.0.0.1" };
  for (const key of ["if-match", "content-type", "mcp-protocol-version", "origin", "cookie", "range"]) {
    if (headers[key]) outgoing[key] = headers[key];
  }
  if (outgoing.origin === origin) outgoing.origin = "http://127.0.0.1";
  const upstream = request({ hostname: "127.0.0.1", port: peer.server.address().port,
    path: local ? pathname.replace("/private/", "/local/80/") : pathname, method, headers: outgoing });
  const reply = once(upstream, "response");
  upstream.end(req.postDataBuffer() ?? undefined);
  const [res] = await reply;
  const chunks = [];
  for await (const chunk of res) chunks.push(chunk);
  let body = Buffer.concat(chunks);
  if (frameBio && origin === frame && pathname === "/mcp" && method === "POST" &&
      req.postDataJSON().params?.arguments?.postId === "32") {
    assert.ok(body.toString().includes(frameBio), "P05 response must include the test bio");
  }
  if (pathname === "/session.mjs") body = Buffer.from(oneEvent(body.toString(), peer.ctx.db.revision));
  const returned = {};
  for (const [name, value] of Object.entries(res.headers)) {
    if (!["connection", "keep-alive", "transfer-encoding", "content-length"].includes(name))
      returned[name] = Array.isArray(value) ? value[0] : value;
  }
  if (pathname.endsWith("/session")) {
    returned["set-cookie"] = returned["set-cookie"]?.replace("Path=/local/80/", "Path=/private/; Secure");
    assert.ok(returned["x-local-stream"]);
    if (peer.stream) assert.equal(returned["x-local-stream"], peer.stream);
    peer.stream = returned["x-local-stream"];
  }
  if (pathname === "/private/state") {
    const { epoch, role } = JSON.parse(body.toString());
    assert.equal(role, "VIEWER");
    assert.ok(Number.isSafeInteger(epoch) && epoch > 0);
    peer.session = peer.stream + "." + epoch;
    peer.space = Number(returned["x-local-space"]);
  }
  if (pathname.endsWith("/work/context")) {
    assert.equal(returned["x-local-account"], "U1");
    assert.equal(returned["x-local-session"], peer.session);
    assert.ok(returned.etag);
  }
  if (references && origin === weave && pathname.endsWith("/work/protect")) {
    assert.equal(JSON.parse(body.toString()).enabled, true);
    return route.fulfill({status: 412, json: {error: "CHANGED"}});
  }
  if (cancellation && pathname.endsWith("/work/cancel")) {
    assert.equal(JSON.parse(body.toString()).enabled, false);
    return route.fulfill({ status:412, json:{error:"CHANGED"} });
  }
  if (cancellation && !notices && pathname.endsWith("/work/status") &&
      JSON.parse(body.toString()).code === "AWAITING_CLOSE" && [2, 5].includes(statusReads.length))
    body = Buffer.from(JSON.stringify({code: "LOOKUP_FAILED"}));
  if (lost && pathname.endsWith("/work/report")) {
    if (!lostCaseReply) return route.fulfill({status: 412, json: {error: "CHANGED"}});
    // Drop only Frame 51's reply, after the site has accepted the report.
    if (origin === frame && req.postDataJSON().postId === "51") {
      assert.ok(res.statusCode >= 200 && res.statusCode < 300);
      return route.abort("failed");
    }
  }
  return route.fulfill({ status: res.statusCode, headers: returned, body });
}

try {
  await Promise.race([once(server.stdout, "data"), once(server, "exit").then(() => { throw Error("No desk"); })]);
  for (const [origin, site, mcp] of [[weave, "SOCIAL", socialMcp], [frame, "VIDEO", videoMcp]]) {
    let inbox;
    // Inject the fictional P05 bio into the catalog actually serving this read.
    // Once signed in, the anonymous MCP catalog differs from the visitor's UI catalog.
    const read = async (req, res, path, ctx) => {
      if (site !== "VIDEO" || path !== "/mcp" || !frameBio) return mcp(req, res, path, ctx);
      const db = ctx.db, rows = db.rows;
      db.rows = () => rows.call(db).map(row => row.postId === "32" ? { ...row, bio: frameBio } : row);
      try { return await mcp(req, res, path, ctx); }
      finally { db.rows = rows; }
    };
    const peer = createSite(site, 80, desk, read, db => {
      const route = attachInbox(db, { now: () => alarmTime ?? Date.now() });
      inbox = route.inbox;
      return route;
    });
    Object.defineProperty(peer, "inbox", { get: () => inbox });
    peer.ctx.origin = origin; // Advertise the same virtual /mcp URL the desk pins.
    peers.set(origin, peer);
    peer.server.listen(0, "127.0.0.1");
    await once(peer.server, "listening");
  }
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext();
  context.setDefaultTimeout(9000);
  context.on("page", tab => tab.on("pageerror", error => errors.push(error)));
  await context.route("**/*", async route => {
    try { await forward(route); }
    catch (error) {
      errors.push(error);
      await route.abort().catch(() => {});
    }
  });
  let page = await context.newPage();
  await page.goto(desk);
  async function connect(origin) {
    // Page load can finish before the same-origin guide has been verified.
    await page.waitForSelector("main:not([inert])", {state:"attached"});
    const popup = page.waitForEvent("popup");
    await page.evaluate(url => globalThis.openSite(url), origin);
    const tab = await popup;
    await tab.locator('#root[data-page="prepare"][data-role="VIEWER"]').waitFor();
    assert.equal(await tab.opener(), page);
    const peer = peers.get(origin);
    await page.evaluate(data => globalThis.bindSite(data),
      { site: peer.ctx.site, origin, session: peer.session, space: peer.space });
    return tab;
  }
  const social = await connect(weave);
  const video = await connect(frame);
  assert.notEqual(peers.get(weave).stream, peers.get(frame).stream);

  const click = name => page.getByRole("button", { name, exact: true }).click();
  if (references) {
    await runReferences(page, click);
    if (notices) {
      const { ctx: {db}, inbox } = peers.get(weave);
      const viewer = { identity: "VIEWER", epoch:1 };
      const z1 = inbox.submitReference(viewer, "PROTECT", {kind:"PROTECT", ref:"T1", requestId:"QP1"}).reply.registration;
      const z2 = inbox.status(viewer, submissions[0].requestId).registration;
      const fresh = async () => {
        page = await context.newPage();
        await page.goto(desk);
        const tab = await connect(weave);
        await click("Manage protection");
        return { desk: page, tab };
      };
      const left = await fresh(), right = await fresh();
      async function select({ desk, tab }, registration) {
        await desk.getByRole("button", { name: "Choose on Weave (" + weave + ")" }).click();
        const row = tab.locator("#modal details").filter({ hasText:registration });
        await row.locator("summary").click();
        await row.getByRole("button", {name:"Share this registration"}).click();
        await desk.getByRole("button", {name:"Check protection once"}).click();
        await desk.getByRole("button", {name:"Allow alerts for this registration"}).click();
        return desk.locator("#protection article").filter({has:desk.locator("strong", {hasText:registration})});
      }
      const a = await select(left, z1);
      const b = await select(right, z1);
      const other = await select(right, z2);
      await left.desk.getByRole("button", {name:"Consent to cancellation"}).click();
      await left.desk.getByRole("button", {name:"Approve cancellation"}).click();
      await left.desk.getByText(/Cancellation result unknown/).waitFor();
      assert.equal(cancelSends.length, 1);
      const check = async (box, message = /Check complete/) => {
        await box.getByRole("button", {name:"Check protection and alerts once"}).click();
        await box.getByText(message).waitFor();
      };
      const removed = {service:"PROFILE",postId:"20"};
      for (const position of [{service:"PHOTO",postId:"20"}, removed, {service:"PHOTO",postId:"23"}])
        assert.ok(db.publish({ identity:"AUTHOR",epoch:1 }, position));
      assert.ok(db.publish({identity:"STUDIO",epoch:1}, {service:"PHOTO",postId:"22"}));
      await check(b, /Alerts on hold/);
      await check(other);
      assert.deepEqual(await other.locator("li").allTextContents(), ["Candidate · Weave · PHOTO/22"]);
      assert.equal(await b.locator("li").count(), 0);
      await right.desk.getByRole("button", {name:"Choose on Weave (" + weave + ")"}).click();
      const pending = right.tab.locator("#modal details").filter({hasText:z1});
      await pending.locator("summary").click();
      await pending.getByRole("button", {name:"Share this registration"}).click();
      failManifest = true;
      await right.desk.getByRole("button", {name:"Check cancellation once"}).click();
      await right.desk.getByText(/Result unconfirmed/).waitFor();
      assert.equal(failManifest, false);
      assert.deepEqual(await other.locator("li").allTextContents(), ["Candidate · Weave · PHOTO/22"]);
      assert.equal(cancelSends.length, 1);
      await check(other);
      assert.ok(db.moderate({identity:"OPERATOR",epoch:1}, {...removed,version:1}, "DELETE"));
      alarmTime = Date.now() + 121000;
      inbox.runDueCancellations();
      await left.desk.getByRole("button", {name:"Check cancellation once"}).click();
      await left.desk.getByRole("button", {name:"Check protection once"}).click();
      await left.desk.getByRole("button", {name:"Consent to cancellation"}).waitFor();
      await Promise.all([check(a), check(b)]);
      const all = async () => [...await a.locator("li").allTextContents(), ...await b.locator("li").allTextContents()].sort();
      const expected = ["Candidate · Weave · PHOTO/20","Candidate · Weave · PHOTO/23"];
      assert.deepEqual(await all(), expected);
      await check(a);
      await check(b);
      assert.deepEqual(await all(), expected);
      await other.getByRole("button", {name:"Withdraw alerts"}).click();
      await right.desk.getByText(/Waiting alerts cleared/).waitFor();
      assert.equal(inbox.status(viewer, submissions[0].requestId).enabled, true);
      assert.deepEqual([lookups, reports, errors], [[], [], []]);
      assert.equal(cancelSends.length, 1);
      console.log("PASS Two tabs hold Z1, show one on Z2, then two surviving Z1 candidates once, no investigation or report.");
    } else if (cancellation) {
      const reopen = async () => {
        await page.close();
        page = await context.newPage();
        await page.goto(desk);
        const tab = await connect(weave);
        await click("Manage protection");
        await click("Choose on Weave (" + weave + ")");
        await tab.locator("#modal details summary").click();
        await tab.getByRole("button", {name:"Share this registration"}).click();
      };
      await reopen();
      await click("Check protection once");
      await click("Consent to cancellation");
      await click("Withdraw cancellation consent");
      assert.equal(holds.length, 0);
      await click("Check protection once");
      await click("Consent to cancellation");
      await click("Approve cancellation");
      await page.getByText(/Cancellation result unknown/).waitFor();
      assert.equal(cancelSends.length, 1);
      await click("Check cancellation once");
      await page.getByText(/You can check once more/).waitFor();
      const coverage = await page.locator("#case-report").innerText();
      assert.match(coverage, /Current coverage unconfirmed/);
      assert.doesNotMatch(coverage, /Cancellation pending|Active at last check/);
      await click("Check cancellation once");
      await page.getByText(/Waiting for cancellation delivery/).waitFor();
      await click("Check cancellation once");
      await page.getByText(/Waiting for cancellation delivery/).waitFor();
      await page.locator("#case-report").getByText("Cancellations: 1 sent, 0 confirmed, 0 rejected, 1 unknown").waitFor();
      await click("Check cancellation once");
      await page.getByText(/Check directly on the site/).waitFor();
      assert.equal(await page.getByText("Check cancellation once").count(), 0);
      assert.equal(cancelSends.length, 1);
      alarmTime = Date.now() + 121000;
      peers.get(weave).inbox.runDueCancellations();
      await reopen();
      await click("Check cancellation once");
      await page.getByText(/Cancellation was not processed/).waitFor();
      assert.equal(await page.getByText("Consent to cancellation").count(), 0);
      await click("Check protection once");
      await click("Consent to cancellation");
      await click("Approve cancellation");
      await page.getByText(/Cancellation result unknown/).waitFor();
      assert.equal(cancelSends.length, 2);
      await reopen();
      await click("Check cancellation once");
      await page.locator("#protection").getByText(/Cancellation confirmed/).waitFor();
      await page.locator("#case-report").getByText(/Cancellation confirmed/).waitFor();
      assert.doesNotMatch(await page.locator("#case-report").innerText(), /Cancellations: [1-9]/);
      assert.equal(cancelSends.length, 2);
      assert.equal(new Set(cancelSends.map(x => x.requestId)).size, 2);
      assert.deepEqual(statusReads.map(x => x.id), [submissions[0].requestId,
        ...Array(4).fill(cancelSends[0].requestId), ...cancelSends.map(x => x.requestId)]);
      assert.deepEqual([lookups, reports, errors], [[], [], []]);
      console.log("PASS Separate approvals, unused reservation closure, fresh QP, lost QC reply and read-only recovery without resending.");
    }
  }
  else await runReports(page, click, social, video);
} catch (error) {
  if (errors.length) throw new AggregateError([...errors, error], "Draft browser failed");
  throw error;
} finally {
  await browser?.close();
  for (const peer of peers.values()) {
    peer.disconnect();
    peer.server.close();
  }
  server.kill();
}

// The standalone desk has no connected chat. Supply the synthetic Intake
// handoff and the same review event a confirmed chat action dispatches.
async function startCase(page) {
  if (!await page.isVisible("#start-intake")) {
    await page.click("#withdraw");
    await page.click("#end-session");
  }
  // The two synthetic viewer sessions already exist before the first case.
  page.once("dialog", dialog => {
    assert.match(dialog.message(), /^Start a new case\?/);
    return dialog.accept();
  });
  await connectFixture(page);
  await page.evaluate(() => globalThis.offerCase());
}
async function reviewInvestigation(page) {
  await page.locator("#intake").evaluate(form => form.dispatchEvent(new Event("review-investigation")));
  await page.locator("#intake").waitFor({state:"hidden"});
}

async function runReferences(page, click) {
  const form = page.locator("#intake");
  const area = page.locator("#references");
  const hash = area.locator('[data-purpose="HASH"]');
  const protect = area.locator('[data-purpose="PROTECT"]');
  const allow = box => box.getByRole("checkbox").check();
  async function start() {
    await startCase(page);
    await form.locator("[name=subject]").selectOption("SELF_ADULT");
    await form.locator("[name=region]").selectOption("US");
    for (const harm of ["NCII", "IMPERSONATION", "SYNTHETIC"]) await form.locator("[value=" + harm + "]").check();
    await form.locator("[name=intimate]").selectOption("yes");
    await reviewInvestigation(page);
    await area.waitFor();
  }
  await start();
  await allow(hash);
  await click("Prepare HASH");
  await hash.getByText(/module is unavailable/).waitFor();
  assert.deepEqual(requests, []);
  await page.evaluate(() => { globalThis.useDevice = true; });
  await start();
  await protect.locator("select").selectOption({ label: "Weave · Impersonation" });
  await allow(protect);
  await click("Prepare PROTECT");
  await protect.locator("code").filter({hasText:"T2"}).waitFor();
  assert.ok(requests.every(x => x.endsWith("/protect-context")));
  await allow(hash);
  await click("Prepare HASH");
  await hash.locator("code").filter({hasText:"H1"}).waitFor();
  assert.equal(submissions.length, 0);
  await click("Withdraw HASH consent");
  assert.equal(await page.evaluate(() => globalThis.proofCount()), 1);
  await click("Approve PROTECT");
  await area.getByText(/Do not resend/).first().waitFor();
  assert.equal(statusReads.length, 0);
  failManifest = true;
  await click("Check original number");
  await page.locator("#case-report").getByText(/Last check unsuccessful/).waitFor();
  assert.equal(failManifest, false);
  assert.equal(statusReads.length, 0);
  await click("Check original number");
  await area.getByText(/Demo receipt/).first().waitFor();
  assert.deepEqual(statusReads, [{path: "/private/work/status", id: submissions[0].requestId}]);
  const summary = page.locator("#case-report");
  await summary.getByText("Reports: 0 sent").waitFor();
  await summary.getByText("Protection requests: 1 sent, 1 confirmed, 0 rejected, 0 unknown").waitFor();
  assert.doesNotMatch(await summary.innerText(), /Active at last check|1 submitted|Last check unsuccessful|removal/);
  await allow(hash);
  await click("Prepare HASH");
  await click("Approve HASH");
  await area.getByText(/Demo receipt/).nth(1).waitFor();
  await summary.getByText(/Fingerprint processed/).waitFor();
  assert.doesNotMatch(await summary.innerText(), /removal/);
  await protect.locator("select").selectOption({ label: "Frame · Altered or synthetic images" });
  await allow(protect);
  await click("Prepare PROTECT");
  await click("Approve PROTECT");
  await area.getByText(/Demo receipt/).nth(2).waitFor();
  assert.deepEqual(submissions.map(s => s.ref), ["T2", "H1", "T1"]);
  assert.equal(new Set(submissions.map(s => s.requestId)).size, 3);
  assert.equal(await page.evaluate(() => globalThis.proofCount()), 0);
  assert.equal(peers.get(weave).inbox.size + peers.get(frame).inbox.size, 0);
  assert.deepEqual([lookups, reports, errors], [[], [], []]);
  await click("Check an existing request");
  assert.equal(await area.isVisible(), false);
  assert.equal(await page.locator("#manage-protection").isDisabled(), true);
  console.log("PASS No lookup or report. Missing module held, Weave T2 lost reply recovered, H1 and Frame T1 separately approved.");
}

async function runReports(page, click, social, video) {
  const context = page.context();
  const numbers = () => page.evaluate(() => globalThis.numbers());
  const area = page.locator("#drafts");
  const article = target => area.locator('article[data-target="' + target + '"]');
  const field = (target, name) => area.locator("form label").filter({ hasText: target + " — " })
    .locator('[name="' + name + '"]');
  const profile = article("PROFILE/17");
  const first = article("VIDEO/51");
  const second = article("VIDEO/52");
  const check = async () => {
    await click("Check my answers");
    await area.getByText("Checking…", { exact: true }).first().waitFor({ state: "hidden" });
  };
  const counts = async (ready, waiting, held = 0) => {
    await area.getByText(`Ready: ${ready} · Waiting: ${waiting} · On hold: ${held} · Guidance: 1 · Excluded: 0 · Checking: 0`,
      { exact: true }).waitFor();
  };
  await startCase(page);
  const form = page.locator("#intake");
  await form.locator("[name=subject]").selectOption("SELF_ADULT");
  await form.locator("[name=region]").selectOption("US");
  await form.locator("[value=NCII]").check();
  await form.locator("[name=intimate]").selectOption("yes");
  await form.locator("[name=addresses]").fill([weave + "/PROFILE/17", frame + "/VIDEO/51?t=12",
    frame + "/VIDEO/52"].join("\n"));
  if (caseReport) {
    await form.locator("details").first().evaluate(details => { details.open = true; });
    await form.locator("[name=creationStatement]").selectOption("ADULT");
    await form.locator("[name=denial]").check();
  }
  for (const site of ["SOCIAL", "VIDEO"]) await form.locator("[name=" + site + "]").check();
  await reviewInvestigation(page);
  await page.locator("#checks").getByText(/Public posts checked: 3/).first().waitFor();
  assert.deepEqual(lookups.sort(), ["PROFILE/17", "VIDEO/51", "VIDEO/52"]);

  await click("Allow Weave preparation");
  if (caseReport) return checkCaseReport();
  await field("PROFILE/17", "ageAtCreation").selectOption("MINOR");
  assert.equal(await area.locator("form [name]").count(), 1);
  await check();
  await counts(0, 2);
  assert.equal(await area.getByRole("button", { name: "Allow Frame preparation" }).count(), 1);
  assert.match(await profile.innerText(), /under 18[\s\S]*No report was submitted automatically/);
  assert.doesNotMatch(await profile.innerText(), /Request |receipt|sharing permission/i);
  assert.equal(await area.locator("[name=ageAtCreation], [name=consent]").count(), 0);
  assert.equal(await area.getByRole("button", { name: /approve|send|submit/i }).count(), 0);
  assert.deepEqual(await numbers(), []);
  assert.deepEqual(contexts, []);

  const opened = context.waitForEvent("page");
  await profile.getByRole("link", { name: "How to report directly on Weave" }).click();
  const guide = await opened;
  const instructions = guide.locator("#modal .direct-guide");
  await instructions.waitFor();
  assert.equal(guide.url(), weave + "/#report/PROFILE/17/2");
  assert.equal(await guide.evaluate(() => window.opener === null && !document.referrer), true);
  assert.equal(await instructions.locator("form, input, img, video").count(), 0);
  const direct = await instructions.innerText();
  assert.match(direct, /PROFILE\/17 · v2 · @demo/);
  assert.match(direct, /Demo only[\s\S]*No real report is filed and no information is sent to any outside organization/);
  await social.goto(weave + "/#post/PROFILE/17");
  await social.getByRole("button", { name: "More options for PROFILE/17" }).click();
  await social.getByRole("button", { name: "Report", exact: true }).click();
  assert.equal(await social.locator("#modal .direct-guide").innerText(), direct);
  await guide.close();
  assert.deepEqual(await numbers(), []);
  assert.deepEqual(contexts, []);

  await click("Allow Frame preparation");
  await field("VIDEO/51", "consent").selectOption("no");
  assert.equal(await area.locator("[name=consent]").count(), 2);
  await check();
  assert.deepEqual(contexts, [frame]);
  assert.equal(await field("VIDEO/52", "consent").inputValue(), "");
  assert.equal(await field("VIDEO/51", "timeRange").inputValue(), "");
  await field("VIDEO/51", "medium").selectOption("IMAGE");
  await field("VIDEO/51", "description").fill("Private image in clip 51");
  await field("VIDEO/51", "timeRange").fill("00:12");
  await field("VIDEO/52", "consent").selectOption("no");
  await check();
  await counts(1, 1);
  if (delivery) {
    assert.match(await first.innerText(), /Demo only.+No real report/);
    assert.match(await first.innerText(), /Photos, statements and answers stay on this device/);
    assert.equal(await second.getByRole("button", { name: /Approve/ }).count(), 0);
    const send = first.getByRole("button", { name: "Approve and send demo report" });
    assert.equal(reports.length, 0);
    await send.evaluate(button => { button.click(); button.click(); });
    if (closed) {
      await area.getByText(/Outcome unknown/).waitFor();
      await field("VIDEO/52", "timeRange").fill("00:35");
      await click("Allow up to 3 checks, 15 seconds apart");
      await area.getByText(/Waiting for delivery/).waitFor();
      assert.equal(await field("VIDEO/52", "timeRange").inputValue(), "00:35");
      assert.equal(await area.getByText("Review a new draft").count(), 0);
      const { inbox } = peers.get(frame);
      const alarm = inbox.deliveryAlarms().find(item => item.requestId === reports[0].requestId);
      alarmTime = alarm.dueAt;
      inbox.runDelivery(alarm);
      alarmTime = undefined;
      if (withdraw) await click("Withdraw Frame preparation");
      await click("Allow one status check");
      await click("Review a new draft");
      if (withdraw) {
        assert.equal(await area.getByText("Review a new draft").count(), 0);
        assert.equal(await send.count(), 0);
        await click("Allow Frame preparation");
        await field("VIDEO/51", "consent").selectOption("no");
        await check();
        await field("VIDEO/51", "medium").selectOption("IMAGE");
        await field("VIDEO/51", "description").fill("Private image in clip 51");
        await field("VIDEO/51", "timeRange").fill("00:12");
        await check();
      }
      await send.waitFor();
      assert.equal(reports.length, 1);
      assert.equal(inbox.original("U1", reports[0].requestId), undefined);
      await send.click();
      await area.getByText(/Receipt confirmed/).waitFor();
      await page.locator("#case-report").getByText("Reports: 2 sent, 1 confirmed, 1 rejected, 0 unknown").waitFor();
      assert.doesNotMatch(await page.locator("#case-report").innerText(), /Awaiting confirmation/);
      assert.equal(reports.length, 2);
      assert.notEqual(reports[0].requestId, reports[1].requestId);
      assert.equal(inbox.original("U1", reports[1].requestId).current.code, "PENDING");
      assert.equal(statusReads.length, 2);
      console.log(withdraw ? "PASS Withdrawn and separately reauthorized." : "PASS", "Awaiting closure → final non-receipt → fresh approval and new number. One receipt.");
    } else await checkSavedReport();
    async function checkSavedReport() {
      await area.getByText(lost ? /Outcome unknown/ : /Receipt confirmed/).waitFor();
      assert.equal(statusReads.length, 0);
      const downloading = page.waitForEvent("download");
      await click("Save case file");
      const download = await downloading;
      const chunks = [];
      for await (const chunk of await download.createReadStream()) chunks.push(chunk);
      const buffer = Buffer.concat(chunks);
      const file = JSON.parse(buffer.toString());
      assert.deepEqual(file, {version:1, caseId:file.caseId, requests:[{site:"VIDEO", requestId:reports[0].requestId}]});
      const change = (revision, transition, missing = []) => {
        const inbox = peers.get(frame).inbox;
        const { receiptId } = inbox.original("U1", reports[0].requestId).current;
        const state = inbox.change({ identity:"OPERATOR", epoch:1 }, { receiptId, revision, transition, missing });
        assert.equal(state.code, transition);
      };
      if (supplement) change(1, "NEED_INFO", ["timeRange"]);
      await click("Allow one status check");
      await page.waitForFunction(() => document.querySelector("[data-request]")?.textContent.includes("Receipt confirmed") &&
        !document.querySelector("[data-request]")?.textContent.includes("Checking…"));
      assert.deepEqual(statusReads, [{path:"/private/work/status", id:reports[0].requestId}]);
      await page.locator("#case-report").getByText("Reports: 1 sent, 1 confirmed, 0 rejected, 0 unknown").waitFor();
      if (supplement) {
        await area.getByText(/No new answers needed/).waitFor();
        assert.equal(await area.locator("[data-request] form").count(), 0);
        for (const [revision, next] of [[2,"PENDING"], [3,"RESOLVED"]]) {
          change(revision, next);
          assert.equal(statusReads.length, revision - 1);
          await click("Allow one status check");
          await area.getByText(next === "PENDING" ? /Receipt confirmed · .+ · Pending review/ : /Receipt confirmed · .+ · Resolved\. Removal unverified/).waitFor();
          assert.equal(await area.getByText(/Supplement requested/).count(), 0);
          assert.equal(reports.length, 1);
        }
        assert.equal(await area.getByRole("button", {name:"Allow one status check"}).count(), 0);
        console.log("PASS NEED_INFO → PENDING → RESOLVED. Fresh consent, no repeat question or additional report.");
      }
      await click("Withdraw Frame preparation");
      await click("Allow Frame preparation");
      assert.equal(await first.count(), 0);
      assert.equal(await field("VIDEO/51", "consent").count(), 0);
      assert.equal(reports.length, 1);
      assert.ok((await area.innerText()).includes(reports[0].requestId));
      await click("Check an existing request");
      const upload = area.getByLabel("Open a case file");
      const load = data => upload.setInputFiles({ name:"case-file.json", mimeType:"application/json", buffer:data });
      await load(Buffer.from(JSON.stringify({...file, active:true})));
      await area.getByText(/Invalid case file/).waitFor();
      await load(buffer);
      const consent = area.getByRole("button", {name:"Allow one status check"});
      await consent.waitFor();
      assert.equal(statusReads.length, supplement ? 3 : 1);
      await consent.click();
      await area.getByText(/Receipt confirmed/).waitFor();
      assert.equal(await area.getByText(/The demo site is reviewing this report/).count(), supplement ? 0 : 1);
      assert.equal(await page.locator("#case-report").innerText(), "");
      assert.equal(await area.getByRole("button", {name:/Approve|automatic|up to 3/}).count(), 0);
      assert.deepEqual(statusReads.at(-1), {path:"/private/work/restore-status", id:reports[0].requestId});
      assert.equal(reports.length, 1);
      assert.deepEqual(errors, []);
      console.log("PASS Frame 51 double click, one send. 52 held.", lost ? "412 retained number" : "Receipt confirmed");
    }
  } else await checkDrafts();

  async function checkCaseReport() {
    const approve = box => box.getByRole("button", { name: "Approve and send demo report", exact: true });
    const panel = page.locator("#case-report");
    async function expectReport(box,form) {
      await approve(box).waitFor();
      const values=await box.locator(".report-comparison dd").allTextContents();
      assert.deepEqual(values.slice(1,3),[form,"NCII"]);
    }
    async function verify(total) {
      await panel.filter({ hasText: `Reports: ${total} sent, ${total} confirmed, 0 rejected, 0 unknown` }).waitFor();
      // Let requests triggered by the redraw reach the route handler.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.deepEqual(errors, []);
      assert.doesNotMatch(await panel.innerText(), /Investigation paused/);
      assert.deepEqual(lookups, ["PROFILE/17", "VIDEO/51", "VIDEO/52"]);
      assert.deepEqual(statusReads, lostCaseReply ? [{path:"/private/work/status",id:reports[1].requestId}] : []);
      assert.equal(reports.length, total);
      assert.equal(peers.get(weave).inbox.size, 1);
      assert.equal(peers.get(frame).inbox.size, total - 1);
      for (const [index, body] of reports.entries()) {
        const { inbox } = peers.get(caseTargets[index].origin);
        const record = inbox.original("U1", body.requestId);
        assert.deepEqual(record?.body, body);
        assert.equal(record.current.code, "PENDING");
      }
    }

    await expectReport(profile,"F1");
    await click("Allow Frame preparation");
    for (const id of ["51", "52"]) {
      await field("VIDEO/" + id, "medium").selectOption("IMAGE");
      await field("VIDEO/" + id, "description").fill("Private image in clip " + id);
    }
    await field("VIDEO/51", "timeRange").fill("00:12");
    await check();
    await expectReport(first,"Y1");
    assert.equal(await approve(second).count(), 0);
    assert.equal(reports.length, 0);
    if (caseWithdraw) {
      // Leave PROFILE/17 and VIDEO/52 unsent so both preparation controls remain available.
      await approve(first).click();
      const row = area.locator("[data-request]").filter({ hasText: "VIDEO/51" });
      await row.getByText(/Receipt confirmed/).waitFor();
      const enable = row.getByRole("button", { name: "Allow up to 3 checks, 15 seconds apart" });
      const enabled = row.getByText(/Automatic checks remaining for this number · [12]$/);
      await enable.click();
      await row.getByText(/Automatic checks remaining for this number · 2$/).waitFor();
      await click("Withdraw Weave preparation");
      await area.getByRole("button", { name: "Allow Weave preparation" }).waitFor();
      assert.equal(await enabled.count(), 1);
      const read = { path: "/private/work/status", id: reports[0].requestId };
      assert.deepEqual(statusReads, [read]);
      // Observe the next scheduled check on the wire, not just the enabled label.
      await page.context().waitForEvent("response", { timeout: 23000, predicate: response =>
        response.url() === frame + read.path && response.request().method() === "POST" });
      await row.getByText(/Automatic checks remaining for this number · 1$/).waitFor();
      assert.deepEqual(statusReads, [read, read]);
      await click("Withdraw Frame preparation");
      await enable.waitFor();
      assert.equal(await enabled.count(), 0);
      assert.deepEqual(errors, []);
      assert.equal(reports.length, 1);
      assert.deepEqual(statusReads, [read, read]);
      assert.equal(peers.get(weave).inbox.size, 0);
      assert.equal(peers.get(frame).inbox.size, 1);
      console.log("PASS Frame 51 automatic checks survive Weave withdrawal and stop on Frame withdrawal, no resends.");
      return;
    }
    await approve(profile).click();
    await area.locator("[data-request]").filter({ hasText: "PROFILE/17" }).getByText(/Receipt confirmed/).waitFor();
    assert.equal(reports.length, 1);
    await approve(first).click();
    if (lostCaseReply) {
      const row = area.locator("[data-request]").filter({ hasText: "VIDEO/51" });
      await row.getByRole("button",{name:"Allow one status check",exact:true}).waitFor();
      assert.doesNotMatch(await row.innerText(),/Receipt confirmed/);
      assert.equal(reports.length, 2);
      assert.deepEqual(statusReads, []);
      const original = reports[1].requestId;
      assert.equal(peers.get(frame).inbox.original("U1", original).current.code, "PENDING");
      assert.ok((await row.innerText()).includes(original));
      await row.getByRole("button", {name:"Allow one status check",exact:true}).click();
      await row.getByText(/Receipt confirmed/).waitFor();
      assert.deepEqual(statusReads, [{path:"/private/work/status",id:original}]);
    }
    await verify(2);
    assert.equal(await approve(second).count(), 0);
    assert.equal(await area.locator("form [name]").count(), 1);
    assert.equal(await field("VIDEO/52", "timeRange").inputValue(), "");
    await field("VIDEO/52", "timeRange").fill("00:35");
    await check();
    await expectReport(second,"Y1");
    await verify(2);
    await approve(second).click();
    await verify(3);
    assert.doesNotMatch(await panel.innerText(), /Private image in clip|00:35|submitted/);
    await page.evaluate(() => globalThis.changeOwner("U2"));
    const partial = await panel.innerText();
    assert.match(partial, /Only currently verified sites/);
    assert.match(partial, /Reports: 1 sent, 1 confirmed, 0 rejected, 0 unknown/);
    assert.ok(partial.includes(reports[0].requestId));
    assert.doesNotMatch(partial, /Frame|VIDEO\/5[12]/);
    for (const report of reports.slice(1)) assert.ok(!partial.includes(report.requestId));
    await page.evaluate(() => globalThis.changeOwner("U1"));
    await verify(3);
    await startCase(page);
    assert.equal(await panel.innerText(), "");
    console.log(lostCaseReply
      ? "PASS C6: lost Frame 51 reply recovered by one original-number check, 3 confirmed reports across both sites, no resends."
      : "PASS C6 in one tab: 3 public lookups, 0 status reads, 2 then 3 confirmed reports, no resends.");
  }

  async function checkDrafts() {
    assert.match(await first.innerText(), /Form Y1 · NCII · Request B05-1/);
    assert.doesNotMatch(await second.innerText(), /Request /);
    assert.deepEqual(await numbers(), [["VIDEO/51", false]]);
    for (const name of ["medium", "description", "timeRange"])
      assert.equal(await field("VIDEO/52", name).inputValue(), "");
    await field("VIDEO/52", "medium").selectOption("VOICE");
    await field("VIDEO/52", "description").fill("Private voice in clip 52");
    await field("VIDEO/52", "timeRange").fill("00:48"); // Exactly the duration, outside the clip.
    await check();
    await counts(1, 1);
    assert.equal(await area.locator("form [name]").count(), 1);
    assert.equal(await field("VIDEO/52", "timeRange").getAttribute("aria-invalid"), "true");
    assert.deepEqual(await numbers(), [["VIDEO/51", false]]);
    await field("VIDEO/52", "timeRange").fill("00:35");
    await check();
    await counts(2, 0);
    assert.match(await second.innerText(), /Form Y1 · NCII · Request B05-2/);

    await first.locator("summary").click();
    await first.getByRole("button", { name: "Clear start time" }).click();
    await field("VIDEO/51", "timeRange").waitFor();
    await counts(1, 1);
    assert.equal(await field("VIDEO/51", "timeRange").inputValue(), "");
    assert.doesNotMatch(await first.innerText(), /Request /);
    assert.match(await second.innerText(), /Request B05-2/);
    assert.deepEqual(await numbers(), [["VIDEO/51", true], ["VIDEO/52", false]]);
    await field("VIDEO/51", "timeRange").fill("00:12");
    await check();
    await counts(2, 0);
    assert.match(await first.innerText(), /Request B05-3/);
    assert.match(await second.innerText(), /Request B05-2/);
    assert.equal(await area.getByRole("button", { name: /approve|send|submit/i }).count(), 0);
    await click("Withdraw Frame preparation");
    await counts(0, 2);
    assert.equal(await area.getByRole("button", { name: "Allow Frame preparation" }).count(), 1);
    assert.deepEqual(await numbers(), [["VIDEO/51", true], ["VIDEO/52", true], ["VIDEO/51", true]]);
    await click("Allow Frame preparation");
    await counts(0, 2);
    assert.equal(await area.locator("[name=consent]").count(), 2);
    assert.equal(await area.locator("[name=timeRange]").count(), 0);
    assert.equal(await profile.count(), 1);
    assert.ok(contexts.length >= 2 && contexts.every(origin => origin === frame));
    assert.equal(video.url(), frame + "/#prepare");
    // The stock Frame bios make no identity claim. Supply just that fictional P05 fact
    // to exercise the unsupported impersonation route through the real desk link.
    frameBio = "Official account of Alex.";
    const beforeGuidance = (await numbers()).length;
    const checksBefore = contexts.length;
    await startCase(page);
    await form.locator("[name=subject]").selectOption("SELF_ADULT");
    await form.locator("[name=region]").selectOption("US");
    await form.locator("[value=IMPERSONATION]").check();
    await form.locator("[name=intimate]").selectOption("no");
    await form.locator("[name=addresses]").fill(frame + "/VIDEO/32");
    await form.locator("details").first().locator("summary").click();
    await form.locator("[name=identity]").fill("Alex");
    await form.locator("[name=unauthorized]").check();
    await form.locator("[name=VIDEO]").check();
    await reviewInvestigation(page);
    await click("Allow Frame preparation");
    const unsupported = article("VIDEO/32");
    await unsupported.getByText("There is insufficient evidence for this post.").waitFor();
    assert.equal(await unsupported.getByRole("link").count(), 0);
    assert.equal(await page.evaluate(() => globalThis.confirmBio()), "official account of [identity].");
    await click("Recheck Frame");
    await unsupported.getByText("No report was submitted automatically.").waitFor();
    const nextPage = context.waitForEvent("page");
    await unsupported.getByRole("link", { name: "How to report directly on Frame" }).click();
    const nextGuide = await nextPage;
    const videoGuide = nextGuide.locator("#modal .direct-guide");
    await videoGuide.waitFor();
    assert.equal(nextGuide.url(), frame + "/#report/VIDEO/32/1");
    assert.equal(await nextGuide.evaluate(() => window.opener === null && !document.referrer), true);
    assert.match(await videoGuide.innerText(), /VIDEO\/32[\s\S]*Demo only[\s\S]*No real report is filed/);
    assert.equal(await videoGuide.locator("form, input, img, video").count(), 0);
    assert.equal((await numbers()).length, beforeGuidance);
    assert.equal(contexts.length, checksBefore);
    await nextGuide.close();
    frameBio = undefined;
    await social.goto(weave + "/#prepare");
    await social.locator('#root[data-page="prepare"][data-role="VIEWER"]').waitFor();

    await startCase(page);
    await form.locator("[name=subject]").selectOption("SELF_ADULT");
    await form.locator("[name=region]").selectOption("US");
    await form.locator("[value=NCII]").check();
    await form.locator("[name=intimate]").selectOption("yes");
    await form.locator("[name=addresses]").fill(weave + "/PROFILE/17");
    await form.locator("details").first().evaluate(details => { details.open = true; });
    const age = form.locator("[name=creationStatement]");
    const denial = form.locator("[name=denial]");
    await age.selectOption("ADULT");
    await denial.check();
    await age.selectOption("MINOR");
    assert.equal(await denial.isVisible(), false);
    assert.equal(await denial.isChecked(), false);
    await age.selectOption("ADULT");
    await denial.check();
    await form.locator("[name=SOCIAL]").check();
    await reviewInvestigation(page);
    await click("Allow Weave preparation");
    await profile.getByText(/Form F1 · NCII/).waitFor();
    assert.equal(await area.locator("form [name]").count(), 0);
    assert.equal(await denial.isChecked(), false);
    assert.equal(await age.inputValue(), "");
    assert.deepEqual(errors, []);
    console.log("Draft browser passed: Weave guidance, Frame preview ports, separate answers, correction and withdrawal.");
  }
}
