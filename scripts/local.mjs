import { checkAgentTurns, checkReopen, checkDiscoveredOperator } from "./agent-turn-browser.mjs";
import { checkPeerLayout } from "./peer-layout-browser.mjs";
import { checkConsultation, checkLuna } from "./consultation-browser.mjs";
import { checkSpaces, checkViews, checkRestore, checkConnectionControls } from "./space-browser.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, X509Certificate } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock } from "node:test";
import { chromium } from "playwright-core";
import { deskPolicy } from "./deploy-files.mjs";
import { serveDesk } from "./desk.ts";
import { settings, names, publicFiles } from "./sites.ts";
import { createSite } from "../src/platform/server/site.ts";
import { socialMcp } from "../src/platform/social-mcp/server.ts";
import { videoMcp } from "../src/platform/video-mcp/server.ts";
import { attachInbox } from "../src/platform/inbox/http.ts";
import { checkFlow } from "./local-flow.mjs";
import { checkByok } from "./byok-flow.mjs";
import { checkStatements } from "./statement-browser.mjs";

const sites = settings("local");
const rows = Object.values(sites);
const desk = sites.DESK.origin;
const port = row => Number(new URL(row.origin).port);
function certificate() {
  const dir = mkdtempSync(join(tmpdir(), "plj-"));
  const key = join(dir, "key.pem"), cert = join(dir, "cert.pem");
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
      "-subj", "/CN=" + sites.DESK.host, "-addext", "subjectAltName=" + rows.map(r => "DNS:" + r.host).join(","),
      "-keyout", key, "-out", cert], {stdio: "pipe"});
    return { key: readFileSync(key), cert: readFileSync(cert) };
  } finally { rmSync(dir, {recursive: true, force: true}); }
}
const tls = certificate();
const pin = createHash("sha256").update(new X509Certificate(tls.cert).publicKey.export(
  { type: "spki", format: "der" })).digest("base64");

function probe(row, path, method = "GET", headers = {}, payload) {
  return new Promise((resolve, reject) => {
    const req = request({host: "127.0.0.1", servername: row.host, port: port(row), ca: tls.cert,
      path, method, headers: {Host: new URL(row.origin).host, ...headers}}, async res => {
      const bytes = [];
      for await (const chunk of res) bytes.push(chunk);
      resolve({code: res.statusCode, headers: res.headers, body: Buffer.concat(bytes)});
    });
    req.on("error", reject).end(payload);
  });
}

async function checkPhotoRenewal(row, session) {
  const cookie = session.headers["set-cookie"].map(v => v.split(";")[0]).join("; ");
  const post = (path, headers, body) => probe(row, path, "POST",
    {"Content-Type":"application/json", ...headers}, JSON.stringify(body));
  const login = {Origin:row.origin, Cookie:cookie};
  const consent = {epoch:1, consented:true};
  const view = await post("/private/demo-view", login, consent);
  assert.equal(view.code, 200);
  const paired = await post("/private/compare-scope",
    {...login, "X-Photo-View":JSON.parse(view.body).view}, consent);
  assert.equal(paired.code, 200);
  const key = paired.headers["x-photo-renewal"];
  assert.ok(/^renew_[\w-]{43}$/.test(key));
  const {expiresAt, scope} = JSON.parse(paired.body);
  const renew = (headers = {}) => post("/compare/renew",
    {Origin:desk, "X-Photo-Renewal":key, ...headers}, {previousExpiry:expiresAt, consented:true});
  assert.equal((await renew({"X-Photo-Renewal":scope})).code, 403);
  assert.equal((await renew()).code, 409);
  // The local server runs in this process. Advance both the grant and the
  // comparison clocks together, restoring real time before Chrome starts.
  const clock = mock.method(Date, "now", () => expiresAt);
  try {
    const fresh = await renew();
    assert.equal(fresh.code, 200);
    assert.equal(fresh.headers["access-control-allow-origin"], desk);
    const next = JSON.parse(fresh.body);
    assert.ok(next.scope !== scope && next.expiresAt > expiresAt);
    assert.equal((await renew()).code, 403);
  } finally { clock.mock.restore(); }
}

async function routes() {
  for (const name of names) {
    const row = sites[name];
    for (const [file, data] of Object.entries(publicFiles(name, sites))) {
      const {code, headers, body} = await probe(row, "/" + file);
      assert.equal(code, 200);
      assert.equal(headers["access-control-allow-origin"], "*");
      assert.match(headers["content-type"], /^application\/json/);
      assert.equal(headers["set-cookie"], undefined);
      assert.deepEqual(JSON.parse(body), data);
    }
    assert.equal((await probe(row, "/", "GET", {Host:"other.test"})).code, 403);
    for (const path of ["/missing.network.json", "/runtime/network/site.mjs", "/runtime/public/index.mjs",
          "/_internal/media/harbour.mp4", "/local/80/state", "/%5Finternal/media/harbour.mp4",
          name === "VIDEO" ? "/PHOTO/17" : "/VIDEO/51"])
      for (const method of ["GET", "HEAD"]) assert.ok((await probe(row, path, method)).code >= 400, path);
    if (name === "DESK") continue;
    assert.equal((await probe(row,"/compare/renew","POST",{Origin:desk,"X-Photo-View":"invalid"})).code,403);
    for (const {origin} of rows) {
      for (const [route, header] of [["/mcp","x-demo-view"], ["/compare/image","x-compare-scope"], ["/compare/fetch","x-compare-scope"],
          ["/compare/ticket","x-compare-scope"], ["/compare/renew","content-type,x-photo-renewal"], ["/private/session","content-type"]]) {
        const {code, headers} = await probe(row, route, "OPTIONS", {Origin: origin,
          "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": header});
        const allowed = origin === desk && !route.startsWith("/private");
        assert.equal(code === 204, allowed);
        assert.equal(headers["access-control-allow-origin"], allowed ? desk : undefined);
        assert.equal(headers["set-cookie"], undefined);
      }
      if (origin !== row.origin) assert.equal((await probe(row, "/private/session", "POST", {Origin: origin})).code, 403);
    }
  }
  const row = sites.VIDEO, url = "/private/play/VIDEO/51/1";
  const open = await probe(row, "/private/session", "POST", {Origin:row.origin});
  const cookie = open.headers["set-cookie"][0];
  assert.match(cookie, /Path=\/private\/; HttpOnly; SameSite=Strict; Secure/);
  const get = (method, range) => probe(row, url, method, {Cookie:open.headers["set-cookie"].map(v => v.split(";")[0]).join("; "), ...(range && {Range:range})});
  const full = await get("GET"), size = full.body.length;
  assert.equal(full.code, 200);
  assert.equal((await get("HEAD")).body.length, 0);
  const part = await get("GET","bytes=3-17");
  assert.equal(part.code,206);
  assert.equal(part.headers["content-range"],"bytes 3-17/" + size);
  assert.equal(part.headers["content-length"],"15");
  assert.deepEqual(part.body,full.body.subarray(3,18));
  for (const range of ["bytes=-", "bytes=1-2,5-7", "bytes=" + size + "-"]) {
    const bad = await get("GET",range);
    assert.equal(bad.code,416);
    assert.equal(bad.headers["content-range"],"bytes */" + size);
  }
  await checkPhotoRenewal(row,open);
}

const festival = process.argv.includes("--festival");
const expanded = process.argv.includes("--expanded") || festival;
const team = process.argv.includes("--team");
const smoke = process.argv.includes("--smoke-preview");
const core = process.argv.includes("--core");
const coverage = festival && !process.env.PLJ_MEDIA_DIR;
if (coverage && (core || process.argv.includes("--preview") && !smoke))
  throw Error("The interactive expanded feed requires PLJ_MEDIA_DIR");
if (team && (!expanded || !process.argv.includes("--preview"))) throw Error("Team preview requires --festival --preview");
if (smoke && !team) throw Error("Smoke preview requires --team");
const preview = process.argv.includes("--preview");
let feed;
if (coverage) {
  const { coverageFeed } = await import("./coverage-feed.mjs");
  const { readAssets, root } = await import("../src/platform/compare/assets.ts");
  feed = await coverageFeed(readAssets(JSON.parse(readFileSync(new URL("manifest.json", root), "utf8"))));
} else if (expanded) {
  const { loadFeed, stageModels } = await import("./expanded.mjs");
  if (!festival || core || (preview && !team)) await stageModels();
  feed = await loadFeed();
}
const policy = deskPolicy(readFileSync("dist/local/desk/index.html","utf8"), !team);
if (team) policy["Content-Security-Policy"] = policy["Content-Security-Policy"].replace("connect-src 'self' https:",
  "connect-src 'self' " + sites.SOCIAL.origin + " " + sites.VIDEO.origin);
const apps = [{ server: createServer(tls, (req,res) => {
    if (req.headers.host !== new URL(desk).host) return res.writeHead(403).end();
    for (const [name,value] of Object.entries(policy)) res.setHeader(name,value);
    return serveDesk(req,res,expanded && req.url?.startsWith("/models/") ? "dist/expanded" : "dist/local/desk");
  }) },
  ...rows.slice(1).map(row => createSite(row.site, port(row), desk,
    row.site === "SOCIAL" ? socialMcp : videoMcp, attachInbox, {origin:row.origin,tls,feed}))];
let browser;
try {
  for (const [i, {server}] of apps.entries()) {
    server.listen(port(rows[i]), "127.0.0.1");
    await once(server, "listening");
  }
  await routes();
  browser = await chromium.launch({channel:"chrome", headless:!preview || smoke, args:["--no-proxy-server",
    "--ignore-certificate-errors-spki-list=" + pin,
    "--host-resolver-rules=" + rows.map(r => "MAP " + r.host + " 127.0.0.1").join(", ")]});
  if (process.argv.includes("--review-recovery")) {
    await checkDiscoveredOperator(browser,sites);
    const context=await browser.newContext({serviceWorkers:"block"});
    try {
      await context.route("**/*",r=>new URL(r.request().url()).origin===desk ? r.continue() : r.abort());
      await checkLuna(context,sites);
    } finally { await context.close(); }
  } else if (preview) {
    // An interactive preview must follow its real window and display scale. A
    // fixed viewport leaves space on the right and enlarges native menus.
    const context = await browser.newContext({serviceWorkers:"block", ...(!smoke && {viewport:null})});
    const { openTeamPreview, checkTeamFeeds } = await import("./team-preview.mjs");
    if (team) await openTeamPreview(context, sites);
    const page = await context.newPage();
    const response = await page.goto(desk);
    if (team) {
      const csp = await response.headerValue("content-security-policy");
      assert.equal(csp.split(";").find(s=>s.trim().startsWith("connect-src")).trim(),
        "connect-src 'self' " + sites.SOCIAL.origin + " " + sites.VIDEO.origin);
    }
    await page.waitForSelector("main:not([inert])");
    if (smoke) await checkTeamFeeds(context,page,sites);
    else {
      // Guide access follows the visitor’s own connection and consent.
      console.log("Local preview at",desk,"Close this tab to stop.");
      await page.waitForEvent("close", {timeout:0});
    }
  } else if (process.argv.includes("--linked-core") && expanded && !coverage) {
    const { checkCore } = await import("./core-browser.mjs");
    await checkCore(browser,sites);
  } else if (process.argv.includes("--media-check") && festival) {
    const { checkFestival } = await import("./festival-browser.mjs");
    await checkFestival(browser,sites,coverage);
  } else if (festival && !core) {
    const { checkListPause } = await import("./festival-lookup.mjs");
    await checkListPause(browser, sites, process.argv.includes("--cursor-wait"));
    const { checkProtection } = await import("./protection-browser.mjs");
    await checkProtection(browser,sites,["1020","1087"]);
    const { checkPeople } = await import("./riley-browser.mjs");
    await checkPeople(browser,sites);
    const { checkFestival } = await import("./festival-browser.mjs");
    await checkFestival(browser,sites,coverage);
  } else if (expanded) {
    const { checkFaceSearch } = await import("./face-search-browser.mjs");
    if (core && festival && !process.argv.includes("--scan")) {
      const { checkCore } = await import("./core-browser.mjs");
      await checkCore(browser,sites);
    }
    await checkFaceSearch(browser, sites, core && !festival);
  } else await checkStandard(browser);
} finally {
  await browser?.close();
  for (const app of apps) {
    app.server.close();
    app.disconnect?.();
    app.server.closeAllConnections();
  }
}

async function checkStandard(browser) {
  const errors = [];
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  for (const context of contexts) {
    context.setDefaultTimeout(10000);
    await context.route("**/*", route => rows.some(r => r.origin === new URL(route.request().url()).origin)
      ? route.continue() : (errors.push("unapproved origin"), route.abort()));
    context.on("page", p => p.on("pageerror", e => errors.push(e.name)).on("response", r => {
      if (r.status() >= 400 && /\.(m?js|css)$/.test(r.url())) errors.push("missing dependency");
    }));
  }
  async function visit(context, url) {
    const page = await context.newPage();
    assert.equal((await page.goto(url)).status(), 200);
    if (url === desk) await page.waitForSelector("main:not([inert])", {state:"attached"});
    else {
      await page.waitForFunction(() => location.hash.startsWith("#post/") && document.querySelector("#root img"));
      assert.equal(await page.evaluate(() => location.hash), "#post" + new URL(url).pathname);
    }
    return page;
  }
  const [a,b] = contexts;
  const page = await visit(a,desk);
  await visit(b,desk);
  await visit(a,desk);
  assert.equal(await page.locator("#model-provider").count(),1);
  const receipt = await checkFlow(page, sites);
  const broken = await b.newPage();
  await broken.route(desk + "/desk.network.json", route =>
    route.fulfill({contentType:"text/html", body:"<html></html>"}));
  await broken.goto(desk);
  await broken.getByText("Desk configuration could not be verified.", {exact:false}).waitFor();
  assert.equal(await broken.locator("#model-provider").count(),0);
  for (const row of rows.slice(1)) {
    const link = row.origin + (row.site === "VIDEO" ? "/VIDEO/51" : "/PROFILE/17");
    await visit(a,link);
    await visit(a,link);
    await visit(b,link);
    const session = async context => (await context.cookies(row.origin + "/private/state")).map(c => c.value);
    const first = await session(a), second = await session(b);
    assert.equal(first.length,2);
    assert.equal(second.length,2);
    assert.ok(first.every(value => !second.includes(value)));
  }
  await checkRestore(a,sites,receipt);
  await checkConnectionControls(b,sites);
  await checkViews(a,b,sites);
  await checkSpaces(browser, sites);
  await checkConsultation(b, sites);
  await checkAgentTurns(b, sites);
  await checkReopen(browser, sites);
  await checkDiscoveredOperator(browser, sites);
  await checkLuna(b, sites);
  await checkByok(b, sites);
  await checkStatements(browser, sites);
  await checkPeerLayout(browser, sites);
  const { checkJourney } = await import("./journey-browser.mjs");
  await checkJourney(browser,sites);
  const { checkProtection } = await import("./protection-browser.mjs");
  await checkProtection(browser,sites);
  assert.deepEqual(errors, []);
  console.log("HTTPS passed", browser.version(), "2 profiles, shared tabs, public definitions, MCP 17/51, simulated report, private routes, Range");
}
