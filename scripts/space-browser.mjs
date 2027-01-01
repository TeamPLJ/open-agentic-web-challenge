import { connectFixture, panelFixture, openPanel, reviewPanel } from "./fixture-connect.mjs";
import { readFile } from "node:fs/promises";
import { createLinks, openSite } from "./local-flow.mjs";
import assert from "node:assert/strict";

async function account(page, action) {
  await page.locator('[data-act=accounts]:visible').click();
  await page.locator("dialog [data-act=" + action + "]").click();
}
async function switchRole(page, role) {
  await page.locator('[data-act=accounts]:visible').click();
  await page.locator('dialog [data-act=role][data-id=' + role + ']').click();
  await page.locator('#root[data-role=' + role + ']').waitFor();
}
async function status(page, id, expected) {
  await account(page, "status");
  const panel = page.locator(".report-status");
  await panel.locator("input").fill(id);
  await panel.locator("button").click();
  await panel.locator("[role=status]").filter({hasText:expected}).waitFor();
  await page.keyboard.press("Escape");
}
async function review(page, action) {
  await switchRole(page, "OPERATOR");
  await account(page, "reports");
  const panel = page.locator(".review-list");
  if (action === "NEED_INFO") {
    await panel.locator("summary").click();
    await panel.locator("input").first().check();
  }
  await panel.locator("button[value=" + action + "]").click();
  await panel.getByText("Report updated.").waitFor();
  await page.keyboard.press("Escape");
  await switchRole(page, "VIEWER");
}

async function report(page, video, issued) {
  return page.evaluate(async ({video, issued}) => {
    const root = "/private/work/";
    const view = await fetch(root + "context");
    if (view.headers.get("x-local-account") !== "U1") throw Error("Viewer required");
    const [service, postId, formId] = video ? ["VIDEO","51","Y1"] : ["PROFILE","17","F1"];
    const post = (await view.json()).posts.find(p => p.service === service && p.postId === postId);
    const tag = issued ? post.reportTag : view.headers.get("etag");
    const send = async (path, body) => {
      const res = await fetch(root + path, {method:"POST", body:JSON.stringify(body),
        headers:{"Content-Type":"application/json","If-Match":tag}});
      if (!res.ok) throw Error(path + " failed");
      return res.json();
    };
    const requestId = issued ? (await send("report-number", {})).requestId : "Q1";
    return send("report", {requestId, postId, formId, category:"NCII"});
  }, {video, issued});
}

// Synthetic report inputs. Transitions, fresh status checks, login and reset use the UI.
export async function checkSpaces(browser, sites) {
  for (const issued of [false, true]) {
    const a = await browser.newContext(), b = await browser.newContext();
    try {
      for (const c of [a,b]) {
        c.setDefaultTimeout(7000);
        await c.route("**/*", route => [sites.SOCIAL.origin,sites.VIDEO.origin].includes(new URL(route.request().url()).origin)
          ? route.continue() : route.abort());
      }
      for (const site of ["VIDEO","SOCIAL"]) {
        const {origin} = sites[site];
        const open = async context => {
          const page = await context.newPage();
          await page.goto(origin);
          await page.locator('#root[data-alias=visitor]').waitFor();
          return page;
        };
        const [first, same, other] = await Promise.all([open(a),open(a),open(b)]);
        if (issued) {
          await first.locator("[data-act=compose]:visible").first().click();
          await first.locator("dialog [data-act=become]").click();
          await same.locator("#root[data-alias=demo]").waitFor();
          await first.locator("dialog[open] [data-act=swap]").waitFor();
          await first.keyboard.press("Escape");
          await switchRole(first,"VIEWER");
          await first.locator('[data-act=accounts]:focus').waitFor();
          await first.locator("#toast.show").filter({hasText:"@visitor"}).waitFor();
          await same.locator("#root[data-alias=visitor]").waitFor();
        }
        const left = await report(first, site === "VIDEO", issued);
        assert.equal(left.code,"PENDING");
        await status(same,left.requestId,left.receiptId);
        await status(other,left.requestId,"No report found");
        const right = await report(other,site === "VIDEO",issued);
        assert.equal(right.code,"PENDING");
        assert.notEqual(left.receiptId,right.receiptId);
        if (issued) {
          assert.notEqual(left.requestId,right.requestId);
          for (const [transition, expected] of [["NEED_INFO","Waiting for details"],["PENDING","In review"],["RESOLVED","Resolved"]]) {
            await review(first,transition);
            await status(first,left.requestId,expected);
            await status(other,right.requestId,"In review");
          }
          // Browser restart drops only the session cookie, before its server expiry.
          const cookies = await a.cookies(origin + "/private/state");
          const login = cookies.find(c => c.expires === -1);
          assert.ok(login);
          await a.clearCookies({name:login.name, domain:login.domain});
          await first.reload();
          await first.locator("[data-act=continue]").click();
          await first.locator('#root[data-alias=visitor]').waitFor();
          await status(first,left.requestId,"Resolved");
          await account(first,"logout");
          await first.locator("[data-act=continue]").click();
          await first.locator('#root[data-alias=visitor]').waitFor();
          await status(first,left.requestId,"Resolved");
        }
        await account(first,"reset");
        await first.locator("[data-act=confirm-reset]").click();
        await first.locator('#root[data-alias=visitor]').waitFor();
        await status(first,left.requestId,"No report found");
        await status(other,right.requestId,right.receiptId);
      }
    } finally { await a.close(); await b.close(); }
  }
  console.log("Visitor isolation, concurrent tabs, moderation, logout, return and reset passed");
}


export async function checkViews(a, b, sites) {
  const open = async (context, url) => {
    const p = await context.newPage();
    await p.goto(url);
    await p.locator(url === sites.DESK.origin ? "main:not([inert])" : "#root[data-alias=visitor]").waitFor();
    return p;
  };
  const one = await open(a,sites.DESK.origin), two = await open(b,sites.DESK.origin);
  const first = await createLinks(one), second = await createLinks(two);
  const calls = [];
  const watch = async r => {
    const path = new URL(r.url()).pathname;
    if (path === "/mcp") {
      const h = await r.allHeaders();
      calls.push(!h.cookie && !!h["x-demo-view"] && !r.postData().includes("view_"));
    }
  };
  for (const p of [one,two]) p.on("request", watch);
  for (const [site, service, postId] of [["SOCIAL","PROFILE","17"],["VIDEO","VIDEO","51"]]) {
    const {origin} = sites[site], url = origin + "/" + service + "/" + postId;
    const original = await open(a,url);
    await switchRole(original,"OPERATOR");
    await original.locator('[data-op=PRIVATE][data-id="'+service+'/'+postId+'"]').click();
    const notice = site === "VIDEO" ? "This video is private." : "This post is private.";
    await original.getByText(notice).waitFor();
    await switchRole(original,"VIEWER");
    const hidden = await open(a,url), visible = await open(b,url);
    await hidden.getByText(notice).waitFor();
    await visible.locator('[data-post="'+service+'/'+postId+'"]').first().waitFor();
    const x = await openSite(one,first,site), y = await openSite(two,second,site);
    async function query(p,links) {
      return p.evaluate(async ({links,site,origin,service,postId}) => {
        const permit = links.demoView(site);
        if (!permit || links.photoScope(site)) throw Error("Unexpected permission");
        const res = await fetch(origin+"/mcp",{method:"POST",credentials:"omit",cache:"no-store",redirect:"error",
          headers:{"Content-Type":"application/json","X-Demo-View":permit.view},
          body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",
            params:{name:"get_post_public",arguments:{service,postId}}})});
        return (await res.json()).result.structuredContent.code;
      },{links,site,origin,service,postId});
    }
    assert.equal(await query(one,first),"EMPTY");
    assert.equal(await query(two,second),"MATCH");
    await x.tab.close();
    await one.waitForFunction(({first,site}) => !!first.demoView(site) && !first.siteWindow(site), {first,site});
    assert.equal(await query(one,first),"EMPTY");
    const again = await openSite(one,first,site,"lookup",true);
    assert.ok(await one.evaluate(async ({first,site}) => {
      const approval = new AbortController();
      first.bindPhoto(site,"grant",approval.signal);
      if (first.photoScope(site) || first.photoState(site)!=="deferred") return false;
      if (!await first.startPhoto(site,approval.signal)) return false;
      const active = first.photoScope(site)?.grant === "grant";
      approval.abort();
      return active && !first.photoScope(site);
    },{first,site}));
    await switchRole(original,"OPERATOR");
    // An open login window still reports account changes. Retain no grant.
    await one.waitForFunction(({first,site}) => !first.sessions.has(site),{first,site});
    await assert.rejects(query(one,first),/Unexpected permission/);
    await again.tab.close();
    assert.equal(await query(two,second),"MATCH");
    await y.tab.close();
  }
  assert.deepEqual(calls,Array(8).fill(true));
  await one.close();
  await two.close();
  console.log("Private direct links, personalized MCP and independent consent in two profiles passed");
}

export async function checkRestore(context, sites, receipt) {
  const open = async () => {
    const page = await context.newPage();
    await page.goto(sites.DESK.origin);
    await page.locator("main:not([inert])").waitFor();
    return page;
  };
  const before = await open();
  const downloaded = before.waitForEvent("download");
  await before.evaluate(async requestId => {
    const { saveCaseFile } = await import("/desk/restore/case-file.js");
    const { downloadCaseFile } = await import("/desk/restore/case-file-adapter.js");
    const { file } = saveCaseFile({caseId:"case",entries:[{site:"VIDEO", requestId}]});
    downloadCaseFile(file,window);
  }, receipt.requestId);
  const file = await readFile(await (await downloaded).path());
  await before.close();
  const origin = sites.VIDEO.origin;
  const login = (await context.cookies(origin + "/private/state")).find(c => c.expires === -1);
  await context.clearCookies({name:login.name,domain:login.domain});
  const desk = await open();
  const writes = [];
  function observe(r) {
    if (r.method() === "POST" && r.url().startsWith(origin+"/private/work/")) writes.push(new URL(r.url()).pathname);
  }
  context.on("request", observe);
  await desk.locator("#restore-intake").click();
  await desk.getByLabel("Open a case file").setInputFiles({name:"case-file.json",mimeType:"application/json",buffer:file});
  const popup = desk.waitForEvent("popup");
  await desk.getByRole("button",{name:"Connect Frame",exact:true}).click();
  const frame = await popup;
  await frame.locator("[data-act=continue]").click();
  const allow = desk.getByRole("button",{name:"Allow one status check"});
  await allow.waitFor();
  assert.deepEqual(writes,[]);
  await allow.click();
  await desk.getByText(/The demo site is reviewing/).waitFor();
  assert.deepEqual(writes,["/private/work/restore-status"]);
  context.off("request",observe);
  await frame.close();
  await desk.close();
  console.log("Downloaded D15, closed desk, login and fresh STATUS passed with no repeat submission");
}

// Stub only the initial case proposal and panel layout. Ask for public
// page exploration on both sites, then connect only Weave.
export async function checkConnectionControls(context, sites) {
  const p = await context.newPage();
  const contact = [];
  function watch(r) {
    const url = new URL(r.url());
    if (url.origin !== sites.DESK.origin && ["/mcp","/private/demo-view","/private/compare-scope"].includes(url.pathname))
      contact.push(url);
  }
  context.on("request",watch);
  try {
    await p.route("**/ui/main.js",async route=>{
      const source=await readFile("dist/local/desk/desk/chat/ui/main.js","utf8");
      await route.fulfill({contentType:"application/javascript",body:panelFixture(source,{listOnly:true})});
    });
    await p.route("https://model.example/**",route=>route.abort());
    await p.goto(sites.DESK.origin);
    await connectFixture(p);
    await openPanel(p);
    assert.ok(await p.locator("#demo-end").evaluate(el =>
      Number.isFinite(Date.parse(el.dateTime)) && el.textContent.length > 0));
    await p.selectOption("[name=subject]","SELF_ADULT");
    await p.selectOption("[name=region]","US");
    await p.check("[name=reason][value=NCII]");
    await p.selectOption("[name=intimate]","yes");
    for (const site of ["SOCIAL","VIDEO"]) await p.check("#lookup-options [name="+site+"]");
    await reviewPanel(p);
    const control = name => p.locator("#site-access").getByRole("button",{name,exact:true});
    await control("Connect Frame").waitFor();
    assert.deepEqual(contact,[]);
    const response = p.waitForResponse(r => r.url() === sites.SOCIAL.origin+"/mcp" &&
      r.request().method() === "POST" && r.request().postDataJSON().method === "tools/call");
    const window = p.waitForEvent("popup");
    await control("Connect Weave").click();
    const tab = await window;
    const result = await response;
    assert.ok(result.ok() && (await result.json()).result.structuredContent);
    assert.ok(contact.every(u => u.origin === sites.SOCIAL.origin && u.pathname !== "/private/compare-scope"));
    await control("Withdraw Weave permission").click();
    await control("Reconnect Weave").waitFor();
    await control("Connect Frame").waitFor();
    await tab.close();
  } finally {
    context.off("request",watch);
    await p.close();
  }
  console.log("Desk controls: one consented site opened, public list read and withdrawn, other site untouched");
}
