import { connectFixture, panelFixture, openPanel, reviewPanel } from "./fixture-connect.mjs";
import { observeFlow, settled, ordinaryView } from "./flow-observe.mjs";
import { localLimits } from "../src/desk/executor/read-ledger.ts";
import { pageLimit } from "../src/platform/public-page.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Keep the real list cursor, tab, site, grant, clock and MCP responses.
// Only the local calculation is fixed. No model or report can be sent.
export async function checkListPause(browser, sites, expire) {
  await checkBudget(browser, sites, false, true);
  await checkBudget(browser, sites, false, true, 1);
  await checkBudget(browser, sites, expire, false);
}

// Force exhaustion independently of the production defaults. Use a fresh
// visitor for the real allowance so neither the cursor nor site quota is reused.
async function checkBudget(browser, sites, expire, constrained, extra = 0) {
  const config = localLimits();
  if (constrained) {
    config.limits.remote = 40 + extra;
    config.maximum.remote = 48 + extra;
    config.add.remote = 2;
  }
  const context = await browser.newContext({ viewport: {width:390,height:844} });
  const events = [], errors = [], photoRequests = [], verified = [], offsite = [];
  const identity = (url, args) => [url.origin, args.service, args.postId].join("/");
  const origins = Object.values(sites).map(s => s.origin);
  const main = readFileSync("dist/local/desk/desk/chat/ui/main.js","utf8");
  const copy = `
    import { photoDevice } from "./photo-panel.js";
    globalThis.comparisons=0;
    const fixtureCopy={
      approved:()=>({ready:true,copyValidation:true,requiresSSCD:false,modelVersion:"1",installed:"1"}),
      loadSSCD:async()=>{throw Error("unexpected");},
      async prepareCopy(_,scope) {return {accepted:true,tiles_pending:Promise.resolve(true),
        receipt:{scope,revision:1,expiresAt:Date.now()+100000,requiresSSCD:false,
        evaluation:{module:"HASH",modelVersion:"1",ready:true},reference:{ref:"reference",source:"COPY",purpose:"HASH",
        released:true,module:"HASH",modelVersion:"1",installed:"1",ready:true,allowed:true,consented:true}}}},
      freeOriginal:async()=>({original_destroyed:true}),dispose:()=>{},
      async compareCopy(){globalThis.comparisons++;return {verdict:"NO_MATCH",performed:["pdq"]};}
    };
  `;
  const device = "photoDevice: approvedDevice()";
  const limits = "const config = localLimits();";
  for (const anchor of [device, limits]) assert.equal(main.split(anchor).length, 2, anchor);
  const body = copy + main.replace(device, "photoDevice: photoDevice({copy:fixtureCopy})")
    .replace(limits, constrained ? "const config = " + JSON.stringify(config) + ";" : limits);
  const initial = Promise.withResolvers();
  const release = Promise.withResolvers();
  context.on("page", page => page.on("pageerror", e => errors.push(e.message)));
  context.setDefaultTimeout(12000);
  const page = await context.newPage();
  const button = name => page.getByRole("button",{name,exact:true});
  const click = name => button(name).click();
  const quiet = ms => new Promise(resolve => setTimeout(resolve,ms));
  const list = () => events.filter(e => e==="first"||e==="next");
  const access = page.locator("#site-access");
  const board = page.locator('#case-board details [data-site="SOCIAL"]');
  const checkListCount = async () => {
    assert.match(await board.textContent(), new RegExp("List requests " + list().length + " ·"));
  };

  try {
    await context.route("**/*",async route=>{
      const req=route.request(), url=new URL(req.url());
      if(!origins.includes(url.origin)) { offsite.push(url.origin); return route.abort(); }
      if(url.origin === sites.DESK.origin && url.pathname === "/desk/chat/ui/main.js" && req.method() === "GET") {
        return route.fulfill({contentType:"application/javascript",body:panelFixture(body,{listOnly:true})});
      }
      if(req.method()==="POST" && url.pathname==="/mcp"){
        const call=req.postDataJSON(), args=call.params?.arguments;
        if (call.params?.name === "get_post_public") verified.push(identity(url, args));
        if(args && "cursor" in args){
          events.push(args.cursor===null?"first":"next");
          if(list().length===1){
            initial.resolve(Date.now());
            await release.promise;
            return route.continue();
          }
        } else events.push(call.params?.name ?? call.method);
      } else if(req.method()==="POST" && url.pathname.startsWith("/compare/")){
        const closing = url.origin === sites.SOCIAL.origin && url.pathname === "/compare/renew" &&
          req.postData() === JSON.stringify({close:true});
        events.push(closing ? "close-photo-renewal" : url.pathname);
        if(url.pathname==="/compare/fetch")photoRequests.push(identity(url, req.postDataJSON()));
      }
      return route.continue();
    });
    await observeFlow(page, sites.DESK.origin);
    await page.goto(sites.DESK.origin);
    await connectFixture(page);
    await openPanel(page);
    await page.selectOption("[name=subject]","SELF_ADULT");
    await page.selectOption("[name=region]","US");
    await page.check("[name=reason][value=NCII]");
    await page.selectOption("[name=intimate]","yes");
    await page.check("#lookup-options [name=SOCIAL]");
    await page.check("[name=copy]");
    await reviewPanel(page);
    const popup=page.waitForEvent("popup");
    await click("Connect Weave"); await popup;
    await button("Withdraw Weave permission").waitFor();
    const started = await Promise.race([initial.promise,quiet(9000).then(()=>0)]);
    assert.ok(started, "no list at the site");
    const sent=events.length;
    await ordinaryView(page);
    const before=Date.now();
    await click("Pause investigation");
    const paused=Date.now();
    release.resolve();
    await button("Resume investigation").waitFor();
    assert.equal(await button("Resume investigation").count(),1);
    const pausedAt=Date.now();
    const pausedView = await settled(page, { paused: true });
    assert.equal(pausedView.coverage[0].site, "SOCIAL");
    assert.ok(pausedView.coverage[0].moreUnknown);
    assert.equal(pausedView.coverage[0].known, pageLimit);
    assert.equal(pausedView.used + pausedView.remaining, config.limits.remote);
    await checkListCount();
    await access.getByText(/Investigation paused. Resume uses only the remaining allowance/).waitFor();
    if(process.env.PLJ_SHOTS)await page.screenshot({path:process.env.PLJ_SHOTS+"/paused.png",fullPage:true});
    await quiet(expire?61500:280);
    assert.equal(events.length,sent);
    assert.deepEqual(list(),["first"]);
    const still = await settled(page, {paused:true});
    assert.equal(still.used, pausedView.used);
    assert.equal(still.remaining, pausedView.remaining);
    await click("Resume investigation");
    if(expire){
      const agree = button("Allow a new public list scan on Weave");
      await agree.waitFor();
      await quiet(240);
      assert.deepEqual(list(),["first","next"]);
      assert.equal(await button("Resume investigation").count(),0);
      if(process.env.PLJ_SHOTS)await page.screenshot({path:process.env.PLJ_SHOTS+"/cursor-expired.png",fullPage:true});
      const rejected = await settled(page);
      assert.equal(rejected.coverage[0].cursorRejected, true);
      assert.equal(rejected.used, pausedView.used + 1);
      await agree.click();
    }
    const { coverage } = await settled(page, { paused: false });
    if (expire) assert.deepEqual(list().slice(0,3),["first","next","first"]);
    else assert.equal(list().filter(s=>s==="first").length,1);
    assert.deepEqual(photoRequests,[]);
    assert.ok(!events.includes("/compare/renew"));
    assert.equal(coverage.length, 1);
    assert.equal(coverage[0].site, "SOCIAL");
    assert.equal(coverage[0].moreUnknown, false);
    assert.equal(coverage[0].cursorRejected, false);
    const total = coverage[0].known;
    assert.equal(total, 103);
    assert.equal(list().length, Math.ceil(total / pageLimit) + (expire ? 2 : 0));
    await checkListCount();
    assert.equal(coverage[0].checked, 0);
    assert.equal(coverage[0].unchecked, total);
    assert.equal(await page.evaluate(() => globalThis.comparisons), 0);
    await page.setInputFiles("#copy-photo","src/platform/media/drift.jpg");
    await click("Allow copy comparison");
    await page.waitForFunction(()=>globalThis.comparisons>=2);
    await settled(page);
    assert.ok(photoRequests.length > 1 && photoRequests.length <= total);
    const stages = [];
    const inspect = async () => {
      const { coverage: [compared], used, remaining } = await settled(page);
      const confirmed = events.filter(e => e === "get_post_public").length;
      const judged = await page.evaluate(() => globalThis.comparisons);
      // A grant or a received image can use the last call. Only the
      // version-checked public post is counted as finished.
      assert.equal(compared.checked, confirmed);
      assert.equal(compared.known, total);
      assert.equal(compared.checked + compared.held + compared.unchecked, total);
      await checkListCount();
      assert.ok(confirmed <= judged && judged <= photoRequests.length && photoRequests.length <= confirmed+1);
      assert.equal(new Set(photoRequests).size,photoRequests.length);
      assert.deepEqual(verified, photoRequests.slice(0, confirmed));
      assert.equal(used + remaining, config.limits.remote + stages.length * config.add.remote);
      assert.ok(used <= config.maximum.remote);
      stages.push({used,issued:photoRequests.length,judged,confirmed});
    };
    await inspect();
    const more=page.locator("#checks").getByRole("button",{name:"Continue",exact:true});
    for(let i=0; constrained && i<4 && await more.count(); i++) {
      const previous=stages.at(-1).used;
      assert.match(await page.innerText("#checks"), /Continuing allows up to 2 more remote calls/);
      await more.click();
      await page.waitForFunction(old => globalThis.flowChecks.used > old, previous);
      await inspect();
      assert.ok(stages.at(-1).used <= previous+2);
    }
    assert.equal(await more.count(),0);
    assert.equal(events.filter(path=>path==="/compare/renew").length,1);
    assert.equal(events.indexOf("/compare/renew")+1,events.indexOf("/compare/fetch"));
    if (constrained) {
      // A temporary limit can pause between fetch and verification. At
      // the hard ceiling a spare call must not start an unfinishable pair.
      assert.deepEqual(stages.map(s=>s.used),extra ? [41,43,45,47,49] : [40,42,44,46,47]);
      assert.equal(stages.at(-1).issued,stages.at(-1).confirmed);
      for (const [i,stage] of stages.entries()) assert.equal(stage.confirmed, stages[0].confirmed+i);
      assert.ok(stages.at(-1).confirmed < total);
    } else {
      assert.equal(stages.length,1);
      assert.equal(stages[0].confirmed,total);
      assert.equal(stages[0].judged,total);
      assert.equal(photoRequests.length,total);
      for (const path of ["/PROFILE/17","/PHOTO/17"]) assert.ok(verified.includes(sites.SOCIAL.origin + path));
      assert.equal((await settled(page)).coverage[0].unchecked, 0);
    }
    assert.ok(!events.includes("close-photo-renewal"));
    const beforeWithdraw = events.length;
    await click("Withdraw copy permission");
    await button("Withdraw copy permission").waitFor({state:"hidden"});
    await quiet(330);
    assert.deepEqual(events.slice(beforeWithdraw), ["close-photo-renewal"]);
    assert.equal(await page.evaluate(() => globalThis.comparisons), stages.at(-1).judged);
    assert.equal(await page.inputValue("#copy-photo"), "");
    await click("Withdraw Weave permission");
    await page.locator('#case-board [data-site="SOCIAL"]').getByText("No active search permission").waitFor();
    assert.equal(await board.count(), 0);
    assert.equal(await more.count(), 0);
    await quiet(280);
    assert.deepEqual(events.slice(beforeWithdraw), ["close-photo-renewal"]);
    assert.equal(await button("Approve and send demo report").count(),0);
    assert.deepEqual(offsite,[]);
    assert.deepEqual(errors,[]);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    console.log("PASS",JSON.stringify({constrained,expire,elapsed:Date.now()-started,clickMs:paused-before,
      settleMs:pausedAt-paused,pages:list(),coverage,stages,photoRequests:photoRequests.length,withdrawMore:0,external:0}));
  } catch(e) {
    console.log("list check",events.slice(-20),errors,(await access.innerText()).slice(-620));
    throw e;
  } finally {
    release.resolve();
    await context.close();
  }
}
