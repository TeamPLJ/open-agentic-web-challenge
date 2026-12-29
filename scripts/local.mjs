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

function probe(row, path, method = "GET", headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request({host: "127.0.0.1", servername: row.host, port: port(row), ca: tls.cert,
      path, method, headers: {Host: new URL(row.origin).host, ...headers}}, async res => {
      const bytes = [];
      for await (const chunk of res) bytes.push(chunk);
      resolve({code: res.statusCode, headers: res.headers, body: Buffer.concat(bytes)});
    });
    req.on("error", reject).end();
  });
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
    for (const {origin} of rows) {
      for (const [route, header] of [["/mcp","x-demo-view"], ["/compare/image","x-compare-scope"],
          ["/compare/ticket","x-compare-scope"], ["/private/session","content-type"]]) {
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
}

const expanded = process.argv.includes("--expanded");
const preview = expanded && process.argv.includes("--preview");
let feed;
if (expanded) {
  const { loadFeed, stageModels } = await import("./expanded.mjs");
  await stageModels();
  feed = await loadFeed();
}
const policy = deskPolicy(readFileSync("dist/local/desk/index.html","utf8"));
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
  browser = await chromium.launch({channel:"chrome", headless:!preview, args:["--no-proxy-server",
    "--ignore-certificate-errors-spki-list=" + pin,
    "--host-resolver-rules=" + rows.map(r => "MAP " + r.host + " 127.0.0.1").join(", ")]});
  if (preview) {
    const page = await browser.newPage();
    await page.goto(desk);
    await page.waitForSelector("main:not([inert])");
    console.log("Local expanded preview. Close this tab to stop.");
    await page.waitForEvent("close", {timeout:0});
  } else if (expanded) {
    const { checkFaceSearch } = await import("./face-search-browser.mjs");
    await checkFaceSearch(browser, sites);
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
  await checkLuna(b, sites);
  await checkByok(b, sites);
  await checkStatements(browser, sites);
  await checkPeerLayout(browser, sites);
  assert.deepEqual(errors, []);
  console.log("HTTPS passed", browser.version(), "2 profiles, shared tabs, public definitions, MCP 17/51, simulated report, private routes, Range");
}
