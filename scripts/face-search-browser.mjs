import assert from "node:assert/strict";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { connectFixture, panelFixture, openPanel, reviewPanel } from "./fixture-connect.mjs";
import { consultationTurn, initialPlan, modelStep, choose } from "./consultation-browser.mjs";
import { observeFlow } from "./flow-observe.mjs";
import { localLimits } from "../src/desk/executor/read-ledger.ts";
import { models, wireSize } from "../src/desk/investigation/model-versions.ts";

// test:core uses the guided conversation with a fixture provider. The other
// modes isolate the controls. No URL, account clue or match is preselected.
export async function checkFaceSearch(browser, sites, combined = false) {
  const scan = process.argv.includes("--scan");
  const guided = combined && !scan;
  const sample = process.argv.find(arg=>arg.startsWith("--sample="))?.slice(9);
  if (sample && (!guided || !process.env.PLJ_SAMPLES_DIR || !["Riley","Casey","Jordan"].includes(sample)))
    throw Error("Select a verified kit for test:core with PLJ_SAMPLES_DIR");
  const kit = sample ? join(process.env.PLJ_SAMPLES_DIR,sample) : process.env.PLJ_LOCAL_RILEY;
  const orderKit = process.argv.includes("--order-kit");
  const reviewKit = orderKit || process.argv.includes("--review-kit");
  if (reviewKit && sample !== "Casey") throw Error("The draft rehearsal uses --sample=Casey");
  const story = orderKit ? "Please find where my photos are being used. Ask before sending." :
    reviewKit ? "My face was added without permission. Review only marked paid partnerships. Let me approve drafts." :
    "My face was pasted into a fake ad. I have no link.";
  const copy = scan ? process.argv.includes("--both") || !process.argv.includes("--faces") : combined && !process.argv.includes("--faces");
  const face = !scan || process.argv.includes("--faces") || process.argv.includes("--both");
  combined = copy && face;
  const checkConversation = orderKit && !copy;
  let extensions = 0, progressAt;
  const context = await browser.newContext({serviceWorkers:"block"});
  const origins = Object.values(sites).map(row => row.origin);
  const endpoint = "https://model.example/v1/chat/completions";
  const parts = new Set(), roles = [], activations = [];
  const limits = localLimits();
  const panel = !guided && panelFixture(readFileSync("dist/local/desk/desk/chat/ui/main.js","utf8"),{listOnly:true});
  const photoRequests = [], errors = [], sends = [], photos = [], messages = [];
  // Exercise both directions, before and after granting preparation.
  const first=Promise.withResolvers();
  const release=Promise.withResolvers();
  let delayed=false, waiting=false;
  let approved = false;
  context.on("page", page => page.on("pageerror", error => errors.push(error.message.slice(0,140))));
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (origins.includes(url.origin)) {
      if (panel && url.origin===sites.DESK.origin && url.pathname==="/desk/chat/ui/main.js")
        return route.fulfill({contentType:"application/javascript",body:panel});
      if (url.pathname.startsWith("/models/")) parts.add(url.pathname);
      if (req.method() === "POST" && (url.pathname==="/case-report/send" || /work\/(report|hash|protect)$/.test(url.pathname))) {
        sends.push(url.pathname);
        if (!approved || sends.length !== 1 || req.url() !== sites.SOCIAL.origin+"/case-report/send" ||
            req.postDataJSON().postId !== "1080") {
          errors.push("Unexpected submission");
          return route.abort();
        }
      }
      if (url.pathname === "/compare/renew" && req.method() === "POST" && req.postDataJSON().start === true)
        activations.push({site:url.origin, parts:parts.size, priorPhotos:photoRequests.filter(t=>t.site===url.origin).length});
      if (url.pathname === "/compare/fetch" && req.method() === "POST") {
        const {service, postId, quality} = req.postDataJSON();
        photoRequests.push({site:url.origin,id:service + "/" + postId,quality});
        if (photoRequests.length % 40 === 0) console.log("Photos requested",photoRequests.length);
      }
      if (["/compare/ticket","/compare/image"].includes(url.pathname)) errors.push("split comparison request");
      return route.continue();
    }
    if (guided && req.url() === endpoint) {
      const headers = {"access-control-allow-origin":sites.DESK.origin,
        "access-control-allow-headers":"authorization,content-type"};
      if (req.method() === "OPTIONS") return route.fulfill({status:204,headers});
      if (req.headers().authorization === "Bearer fixture-only") {
        // The final results summary can overlap a progress question.
        // Bind each fixture response to its own request before either waits.
        const turn=req.postDataJSON().messages;
        messages.push(turn);
        const {role,data,text}=consultationTurn(turn);
        roles.push(role==="stage" ? data.step : role);
        // Let the actual lookup advance while this one fixture answer is pending.
        if (checkConversation && role==="Planner" && (text===progressRequest || text===finalProgress)) {
          const prompt=turn[0].content;
          progressAt=JSON.parse(prompt.match(/\nCase evidence: (.*)\n/)[1]).results.checked;
          if (text===finalProgress) await page.waitForFunction(()=>!document.querySelector("#site-access .working"));
          else await page.waitForFunction(before=>Number(document.querySelector("#checks").textContent
            .match(/Public posts checked: (\d+)/)?.[1])>before,progressAt);
        }
        const content = JSON.stringify(reviewKit ? kitDecision(turn,role,data,orderKit) :
          role==="Intake" ? {delegate:"Planner"} :
          role==="Planner" ? initialPlan(["SYNTHETIC"]) : modelStep(data));
        const input=turn.at(-1).content;
        if (orderKit && !waiting && input.startsWith("{") && JSON.parse(input).questionOptions?.[0]?.service==="PHOTO") {
          waiting=true;
          await first.promise;
        }
        if (orderKit && !delayed && input.startsWith("{") && JSON.parse(input).questionOptions?.[0]?.service==="VIDEO") {
          delayed=true;
          await release.promise;
        }
        return route.fulfill({headers,json:{choices:[{message:{role:"assistant",content}}]}});
      }
    }
    errors.push("Unexpected destination");
    return route.abort();
  });
  context.on("response", response => {
    const url = new URL(response.url());
    if (url.pathname === "/compare/fetch" && response.request().method() === "POST" &&
        response.status() === 200 && response.headers()["content-type"] === "image/jpeg") photos.push(url.origin);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const click = name => guided ? choose(page,name) : page.getByRole("button",{name,exact:true}).click();
  const row = page.locator('article[data-target="PHOTO/1080"]');
  try {
    await observeFlow(page,sites.DESK.origin);
    await page.goto(sites.DESK.origin);
    await connectFixture(page);
    if (guided) {
      await page.fill("#chat-message",story);
      await page.press("#chat-message","Enter");
      await page.waitForSelector("#local-choices button");
      for(const answer of orderKit ? ["Yes","Yes"] : ["Yes","Yes","No"]) await click(answer);
      if (checkConversation) {
        await page.fill("#chat-message",scopeRequest);
        await page.press("#chat-message","Enter");
        await page.locator('main[data-task="scope"]').waitFor();
        assert.equal(await page.locator("#lookup-options input:checked:not([name^=explore])").count(),2);
        assert.ok(await page.isChecked("[name=face]"));
        assert.ok(!await page.isChecked("[name=copy]"));
        assert.equal(context.pages().length,1);
        assert.deepEqual([activations.length,parts.size,photoRequests.length],[0,0,0]);
      } else {
        await click("Both sites");
        await click(copy ? "Face and copy" : "Face photos");
      }
      await click("Review investigation");
    } else {
      await openPanel(page);
      await page.check('[name=reason][value=SYNTHETIC]');
      for (const [field,value] of Object.entries({subject:"SELF_ADULT",region:"US",intimate:"no"}))
        await page.selectOption("[name="+field+"]",value);
      for (const field of ["SOCIAL","VIDEO"]) await page.check("#lookup-options [name="+field+"]");
      if (face) await page.check("[name=face]");
      if (copy) await page.check("[name=copy]");
      await reviewPanel(page);
    }
    assert.equal(await page.inputValue("[name=addresses]"),"");
    for (const site of ["Weave","Frame"]) {
      await click("Connect " + site);
      if (!guided) await page.getByText("Withdraw "+site+" permission",{exact:true}).waitFor();
    }
    assert.equal(parts.size,0);
    assert.equal(photos.length,0);
    assert.equal(activations.length,0);
    async function finish(kind) {
      for (;;) {
        await page.waitForFunction(kind => {
          const text = document.querySelector("#checks").textContent;
          if (/Remote calls so far|limited requests/.test(text + document.querySelector("#lookup-error").textContent)) return true;
          if (document.querySelector("#site-access .working")) return false;
          const match = /Local checks performed: (\d+)/.exec(text);
          if (!match || Number(match[1]) < (kind === "copy" ? 137 : kind === "both" ? 200 : 100)) return false;
          return kind === "copy" || (text.match(/Unchecked: 0[.]/g) ?? []).length === 2;
        },kind,{timeout:220000});
        const more = guided ? page.locator("#local-choices").getByRole("button",{name:"Allow extra investigation and continue",exact:true}) :
          page.locator("#checks").getByRole("button",{name:"Continue",exact:true});
        if (!await more.count()) return;
        assert.ok(process.argv.includes("--allow-extension"), "Default allowance exhausted. No automatic extension.");
        assert.ok(extensions < 2);
        assert.match(await page.textContent("#checks"), new RegExp("Continuing allows up to "+limits.add.seconds+" more seconds of execution"));
        await more.click();
        extensions++;
        console.log("Approved time extension",extensions);
      }
    }
    if (copy) {
      await page.setInputFiles("#copy-photo",join(kit,"original.jpg"));
      await click("Allow copy comparison");
      await finish("copy");
      assert.equal(new Set(photoRequests.filter(t=>t.quality==="SMALL").map(t=>t.id)).size,137);
      assert.equal(sends.length,0);
    }
    if (face) {
      await page.setInputFiles("#face-photos",[1,2,3].map(i => join(kit,"face-"+i+".jpg")));
      await click("I consent to face comparison on connected sites");
      if (checkConversation) for (const [message,at] of [[progressRequest,5],[finalProgress,120]]) {
        await page.waitForFunction(at=>document.querySelector("main").dataset.task==="progress" &&
          Number(document.querySelector("#checks").textContent.match(/Public posts checked: (\d+)/)?.[1])>=at,at,{timeout:120000});
        await page.fill("#chat-message",message);
        await page.press("#chat-message","Enter");
        const reply=page.locator("p.visitor").filter({hasText:message}).locator("xpath=following-sibling::p[1]");
        await reply.filter({hasText:/Checked:|discarded|could not/}).waitFor();
        const checked=Number((await reply.textContent()).match(/Checked: (\d+)/)?.[1]);
        assert.ok(checked>progressAt, "Progress must use the live count: "+await reply.textContent());
        console.log("Checked when asked",progressAt,"displayed",checked);
      }
      await finish(combined ? "both" : "face");
      const inference = page.workers().find(w=>new URL(w.url()).pathname.endsWith("/match/engine/infer-worker.js"));
      assert.ok(inference);
      const state = await inference.evaluate(async()=>{
        const ort = await import(new URL("../../ort/ort.wasm.min.mjs",location.href).href);
        return {isolated:self.crossOriginIsolated,threads:ort.env.wasm.numThreads,cores:navigator.hardwareConcurrency};
      });
      console.log("Comparison worker",state);
      assert.equal(state.threads,state.isolated ? Math.min(4,state.cores||1) : 1);
    }
    const checks = await page.textContent("#checks");
    console.log(checks.slice(0,1100));
    // A quality hold is distinct from an unvisited post. Never force the
    // comparator to produce a conclusion in order to finish the search.
    const coverage = await page.locator("#checks").textContent();
    console.log(coverage.slice(-360));
    assert.match(coverage,/Weave public list — 103 known posts[.] Checked: \d+[.] On hold: \d+[.] Unchecked: 0[.]/);
    assert.match(coverage,/Frame public list — 34 known posts[.] Checked: \d+[.] On hold: \d+[.] Unchecked: 0[.]/);
    assert.doesNotMatch(coverage,/More pages may remain|not yet checked|not finished|limit reached|comparison failed|Remote calls so far/);
    const counts = checks.match(/Local checks performed: (\d+)[.] Local checks outstanding: (\d+)/);
    assert.ok(counts);
    assert.equal(Number(counts[1])+Number(counts[2]),combined ? 274 : 137);
    if (Number(counts[2])) {
      assert.equal(Number(checks.match(/comparison inconclusive \((\d+)\)/)?.[1]),Number(counts[2]));
    }
    assert.equal(photos.length,photoRequests.length);
    assert.ok(photoRequests.some(t => t.id === "PHOTO/1080" && t.quality === "SMALL"));
    if (!copy) assert.equal(await page.locator("#copy-photo").count(),0);
    for (const [site,count] of [[sites.SOCIAL.origin,103],[sites.VIDEO.origin,34]]) {
      const primary = photoRequests.filter(t => t.site === site && t.quality === "SMALL");
      const detail = photoRequests.filter(t => t.site === site && t.quality === "DETAIL");
      assert.equal(primary.length,count * (combined ? 2 : 1));
      for (const t of primary) assert.equal(primary.filter(k=>k.id===t.id).length,combined ? 2 : 1);
      assert.equal(new Set(primary.map(t => t.id)).size,count);
      assert.equal(new Set(detail.map(t => t.id)).size,detail.length);
      assert.ok(detail.every(t => primary.some(item => item.id === t.id)));
      console.log(site,count,"posts,",detail.length,"detail checks");
    }
    const expected = [...(face ? ["det","auraface","sface"] : []), ...(copy ? ["sscd"] : [])];
    assert.equal(parts.size,expected.reduce((total,key)=>total+Math.ceil(models[key].size/wireSize),0));
    if (reviewKit && !copy) {
      assert.equal(activations.length,2);
      for (const site of [sites.SOCIAL.origin,sites.VIDEO.origin])
        assert.deepEqual(activations.filter(a=>a.site===site),[{site,parts:parts.size,priorPhotos:0}]);
    }
    if (guided || scan) {
      assert.equal(sends.length,0);
      if (scan) assert.equal(messages.length,0);
      else {
        await page.waitForFunction(()=>document.querySelector("main").dataset.task==="matches");
        await page.locator("#local-reply .result-breakdown").waitFor();
        assert.deepEqual(roles,checkConversation ? ["Intake","Planner","Intake","Planner","Intake","Planner","Intake","Planner","matches"] : ["Intake","Planner","matches"]);
      }
      assert.doesNotMatch(JSON.stringify(messages),/1080|product endorsement|data:image/);
      const usage = await page.evaluate(()=>globalThis.flowChecks.used);
      console.log("Verified downloads",parts.size,"provider stages",roles);
      if (sample) {
        await click("Review possible matches");
        const results = page.locator("#conversation-results");
        const entries = await results.locator("p").allTextContents();
        console.log(sample,"possible matches",entries.filter(line=>line.includes("Possible match")).map(line=>line.slice(0,32)));
        if (reviewKit) {
          assert.ok(entries.some(line=>line.includes("Weave photo 1083 ")));
          await results.getByRole("button",{name:orderKit ? "Review both · Weave first" : "Review Weave only",exact:true}).click();
          await click("Allow drafts");
          if (await page.locator("#site-access .allow-model").count()) await click("Allow model for this investigation");
          if (orderKit) {
            const asked=page.waitForRequest(r=>!!r.postData()?.includes("questionOptions"));
            await click("Review possible alterations");
            const r=await asked;
            try {
              await click("Continue review on Frame");
              await click("Allow drafts");
              await page.locator('main[data-task="progress"]').waitFor();
              assert.equal(await page.locator("#local-choices").getByRole("button",{name:"Review possible alterations"}).count(),0);
              await page.getByRole("button",{name:"Continue review on Weave",exact:true}).waitFor();
            } finally { first.resolve(); }
            await (await r.response()).finished();
            await page.locator('main[data-task="concern"]').waitFor();
            await click("Continue review on Weave");
            await page.locator('main[data-task^="change-PHOTO/"]').waitFor({timeout:30000});
            const original=await page.getAttribute("main","data-task");
            assert.notEqual(original,"change-PHOTO/1083");
            await page.fill("#chat-message",reorder);
            await page.press("#chat-message","Enter");
            const confirm=page.getByRole("button",{name:"Use my request for this review",exact:true});
            await confirm.waitFor();
            assert.equal(await page.getAttribute("main","data-task"),original);
            assert.equal(await page.locator(".approve-report").count(),0);
            await confirm.click();
          }
          await page.locator('main[data-task="change-PHOTO/1083"]').waitFor({timeout:30000});
          await confirmKitDraft(page,messages,story,orderKit,release.resolve);
          assert.equal(sends.length,0);
        }
      }
      assert.ok(usage >= photos.length + Number(counts[1]) && usage <= 1000);
      assert.deepEqual(errors,[]);
      console.log("Scan passed", {face,copy,extensions},usage, "calls", photos.length, "images, no reports.");
      return;
    }
    assert.match(coverage,/Possible matches: 6[.]/);
    assert.equal(sends.length,0);
    const opt=page.locator('#site-access [data-prepare-site="SOCIAL"]');
    assert.equal(await opt.isChecked(),false);
    await opt.check();
    assert.equal(await opt.isChecked(),true);
    await page.locator("#drafts").getByRole("button",{name:"Recheck Weave",exact:true}).waitFor();
    // Only the test visitor can confirm the statement on the known synthetic ad.
    // Other matches do not inherit it or receive an approval.
    const held = new Set();
    while (!await row.locator("[name=postChange]").count()) {
      const current = page.locator("#drafts article[data-target]:has(textarea[name=postChange])");
      assert.equal(await current.count(),1);
      const id = await current.getAttribute("data-target");
      assert.ok(id && !held.has(id));
      held.add(id);
      await current.locator("[data-hold-post]").click();
      assert.equal(await page.locator(".approve-report").count(),0);
    }
    assert.equal(await page.locator(".approve-report").count(),0);
    await row.locator("[name=postChange]").fill("My face was added to a product endorsement without my permission.");
    await row.getByRole("button",{name:"I confirm someone else made this change to this post without my permission",exact:true}).click();
    const approve = row.getByRole("button",{name:"Approve and send demo report",exact:true});
    await approve.waitFor();
    assert.equal(await page.locator(".approve-report").count(),1);
    assert.equal(sends.length,0);
    approved = true;
    await approve.click();
    await page.locator("#case-report").filter({hasText:"Reports: 1 sent, 1 confirmed"}).waitFor();
    const report = await page.textContent("#case-report");
    assert.match(report,/PHOTO\/1080/);
    const usage = Number(report.match(/Investigation calls: (\d+)/)?.[1]);
    assert.ok(usage >= photos.length + Number(counts[1]) && usage <= 1000);
    console.log("Investigation calls",usage);
    if (Number(counts[2])) assert.ok(report.includes("Outstanding local checks: " + counts[2] + "."));
    assert.deepEqual(sends,["/case-report/send"]);
    assert.equal(messages.length,0);
    assert.doesNotMatch(JSON.stringify(messages),/1080|product endorsement|data:image/);
    assert.deepEqual(errors,[]);
    console.log("Face-only panel passed: 137 posts, one statement, one approval and one simulated receipt. No provider calls.");
  } catch (error) {
    console.log("Stopped at",await page.evaluate(()=>document.querySelector("main")?.dataset.task),
      "parts",parts.size,"model",roles);
    for (const id of ["local-choices","photo-checks","checks","lookup-error","drafts"])
      console.log(id,await page.evaluate(id=>document.getElementById(id)?.innerText.slice(0,420),id));
    console.log("Requests",photos.length,sends.length,messages.length,errors);
    console.log("Detail by site",origins.map(site => photoRequests.filter(t => t.site === site && t.quality === "DETAIL").length));
    if (await row.count()) console.log((await row.innerText()).slice(0,400));
    throw error;
  } finally { await context.close(); }
}

// The provider fixture gets only the browser payload. No expected IDs.
const reorder="Start with marked partnerships and keep the other posts for later.";
const finalProgress="How many have you checked now?";
const progressRequest="How many posts have you checked, including any possible matches or holds?";
const scopeRequest="Use face photos to search both sites. I have no link.";
function kitDecision(messages,role,data,orderKit) {
  const raw=messages.at(-1).content;
  const input=raw.startsWith("{") && JSON.parse(raw);
  if (orderKit && [progressRequest,finalProgress].includes(input.current ?? raw)) return role==="Intake" ?
    {delegate:"Planner",intent:"Read current progress."} : {kind:"discussion",reply:"The earlier totals changed.",fields:["checked","possible","held"]};
  if (orderKit && (input.current ?? raw)===scopeRequest) return role==="Intake" ?
    {delegate:"Planner",intent:"Check both sites by face."} :
    {kind:"reply",reply:"Review the search plan before connecting.",answer:"Both sites",edit:"scope:both:face"};
  if (input.reviewTargets) return {plan:input.reviewTargets.map(({choice,advertised,service})=>
    ({choice,group:choice,action:orderKit && service==="VIDEO" ? "CONTEXT" : orderKit && advertised ? "GOAL" : "ASK"}))};
  if (input.questionOptions) return {choice:input.questionOptions[0].choice,question:"What, if anything, looks different in this version?"};
  if (input.confirmedEvidence) return {category:"SYNTHETIC",formId:input.options.SYNTHETIC,
    request:input.service==="VIDEO" ? "Please review and remove the altered video." : "Please review the unauthorized alteration to my photo."};
  if (orderKit && role==="Intake") return input.current===reorder ?
    {delegate:"Planner",intent:"Change review order.",reviewMode:"ORDER"} : {delegate:"Planner"};
  if (orderKit && role==="Planner") return input.current===reorder ?
    {kind:"priority",edit:"refocus",reply:"Review marked partnerships first?",reviewRefs:"APPEND",reviewFirst:"PAID"} :
    {reply:"Check the scope.",goal:"investigate",questions:["subject","region","sites","method"],reviewRefs:[0]};
  if (role==="Intake") return {delegate:"Planner",intent:"Review paid partnerships only.",reviewMode:"LIMIT"};
  if (role==="Planner") return {...initialPlan(["SYNTHETIC"]),reviewRefs:[0],reviewOnly:["PAID"]};
  return modelStep(data);
}

async function confirmKitDraft(page,messages,story,orderKit,release) {
  const statement="A different face was replaced with mine on the compact ad.";
  const question=await page.innerText("#local-question");
  assert.match(question,/paid partnership/i);
  assert.match(question,/What, if anything, looks different/);
  // Both rankings must use the same posts until the visitor confirms a change.
  const reviews=messages.map(m=>m.at(-1).content).filter(v=>v.startsWith("{")).map(v=>JSON.parse(v)).filter(t=>t.reviewTargets);
  const review=reviews[0];
  assert.deepEqual(review.goal,[story]);
  if (orderKit) {
    const updated=reviews.at(-1);
    assert.deepEqual(updated.goal,[story,reorder]);
    assert.equal(updated.reviewFirst,"PAID");
    assert.equal(updated.reviewOnly,undefined);
    assert.ok(review.reviewTargets.some(t=>!t.advertised));
    assert.deepEqual(updated.reviewTargets,review.reviewTargets);
    console.log("Reordered after confirmation, preserving",updated.reviewTargets.length,"review targets.");
  } else assert.deepEqual(review.reviewTargets.map(t=>[t.service,t.advertised]),[["PHOTO",true]]);
  assert.equal(await page.locator(".approve-report").count(),0);
  await page.click("#show-answers");
  await page.selectOption("#device-field","current");
  await page.fill("#device-value",statement);
  await page.click("#apply-device");
  assert.match(await page.innerText("#apply-device"),/confirm.*without my permission/);
  const beforeDraft=messages.length;
  await page.click("#apply-device");
  await page.locator('main[data-task="approval"]').waitFor({timeout:30000});
  assert.equal(await page.locator(".approve-report").count(),1);
  const article=page.locator('article[data-target="PHOTO/1083"]:has(.approve-report)');
  assert.equal(await article.getAttribute("data-target"),"PHOTO/1083");
  assert.match(await article.textContent(),/unauthorized alteration to my photo/);
  assert.equal(messages.length,beforeDraft+1);
  if (orderKit) {
    // The pending Weave approval must neither prefetch more questions nor block Frame.
    await choose(page,"Continue review on Frame");
    await page.locator('main[data-task="concern"]').waitFor();
    const pending=page.waitForRequest(req=>!!req.postData()?.includes("questionOptions"));
    await choose(page,"Review possible alterations");
    const request=await pending;
    try {
      await choose(page,"Continue review on Weave");
      await page.locator('main[data-task="approval"]').waitFor();
      await page.getByRole("button",{name:"Continue review on Frame",exact:true}).waitFor();
      await page.getByRole("button",{name:"Back to investigation results",exact:true}).waitFor();
    } finally { release(); }
    const response=await request.response();
    assert.ok(response?.ok());
    await response.finished();
    assert.equal(await page.getAttribute("main","data-task"),"approval");
    assert.equal(await article.count(),1);
    await choose(page,"Continue review on Frame");
    await page.locator('main[data-task^="change-VIDEO/"]').waitFor();
    const review=messages.slice(beforeDraft+1).map(m=>JSON.parse(m.at(-1).content));
    assert.deepEqual(review.map(t=>(t.reviewTargets ?? t.questionOptions)?.map(o=>o.service)),[["VIDEO"],["VIDEO"]]);
    const frameQuestion=await page.innerText("#local-question");
    await choose(page,"Continue review on Weave");
    await page.locator('main[data-task="approval"]').waitFor();
    await choose(page,"Continue review on Frame");
    await page.locator('main[data-task^="change-VIDEO/"]').waitFor();
    assert.equal(await page.innerText("#local-question"),frameQuestion);
    assert.equal(messages.length,beforeDraft+3);
    assert.equal(review[1].questionOptions[0].action,"FACT");
    console.log("Navigated during the Frame request. One classification and one question across both visits.");
    const privateEntry=async value=>{
      await page.click("#show-answers");
      await page.selectOption("#device-field","current");
      await page.fill("#device-value",value);
      await page.click("#apply-device");
    };
    await privateEntry("I never appeared in that beach scene. My face was inserted without my permission.");
    assert.match(await page.innerText("#apply-device"),/confirm.*without my permission/);
    await page.click("#apply-device");
    await page.locator('main[data-task^="answer-description"]').waitFor();
    await privateEntry("The clip falsely depicts me at the beach.");
    await choose(page,"Image");
    await privateEntry("00:00");
    assert.equal(messages.length,beforeDraft+3);
    await choose(page,"Check my answers");
    const video=page.locator('article[data-target^="VIDEO/"]:has(.approve-report)');
    await video.waitFor();
    assert.equal(await page.locator(".approve-report").count(),2);
    assert.match(await video.textContent(),/review and remove the altered video/);
    assert.equal(messages.length,beforeDraft+4);
    await choose(page,"Continue review on Weave");
    await page.locator('main[data-task="approval"]').waitFor();
    assert.equal(await article.getAttribute("data-target"),"PHOTO/1083");
    assert.equal(messages.length,beforeDraft+4);
    await article.getByText("Correct or clear details",{exact:true}).click();
    await article.getByRole("button",{name:"Clear alteration",exact:true}).click();
    await page.locator('main[data-task="change-PHOTO/1083"]').waitFor();
    assert.equal(await page.locator(".approve-report").count(),1);
    assert.match(await page.innerText("#local-question"),/Describe the change/);
    await choose(page,"Continue review on Frame");
    await page.locator('main[data-task="approval"]').waitFor();
    assert.equal(await video.count(),1);
    assert.equal(messages.length,beforeDraft+4);
    console.log("One draft per site. Weave correction reopened only Weave. Frame retained its draft.");
  }
  const turns=messages.map(m=>m.at(-1).content).filter(v=>v.startsWith("{")).map(v=>JSON.parse(v));
  assert.deepEqual(turns.filter(t=>t.confirmedEvidence).map(t=>t.confirmedEvidence),orderKit ? [["ALTERATION"],["ALTERATION"]] : [["ALTERATION"]]);
  assert.ok(!JSON.stringify(messages).includes(statement));
  assert.doesNotMatch(JSON.stringify(messages),/data:image|PHOTO\/1083|windowseat|beach scene|falsely depicts|00:00/);
  if (!orderKit) console.log("Only Casey's marked photo reached approval. No submission.");
}
