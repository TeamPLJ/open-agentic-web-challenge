import assert from "node:assert/strict";
import { connectFixture } from "./fixture-connect.mjs";
import { consultationTurn, initialPlan, modelStep, choose as clickChoice, settle, editDevice, jump } from "./consultation-browser.mjs";

// Provider fixtures never inspect test labels or choose whether input is local.
// Every chat message is sent in full after consent. Separate form entries stay local.
export async function checkAgentTurns(context, sites) {
  await checkScopeSources(context, sites);
  await chatFixture(context, sites, false);
}
export async function checkScopeSources(context, sites) {
  await chatFixture(context, sites, true);
}
async function chatFixture(context, sites, scopeOnly) {
  const page=await context.newPage();
  const endpoint="https://model.example/v1/chat/completions";
  const bodies=[], turns=[], outside=[], errors=[];
  let response,delay;
  page.on("pageerror", e=>errors.push(e.message));
  await page.route("**/*",async route=>{
    const req=route.request();
    if (new URL(req.url()).origin===sites.DESK.origin) return route.fallback();
    if (req.url()!==endpoint) {outside.push(req.url()); return route.abort();}
    const headers={"access-control-allow-origin":sites.DESK.origin,"access-control-allow-headers":"authorization,content-type"};
    if (req.method()==="OPTIONS") return route.fulfill({headers,status:204});
    const body=req.postDataJSON();
    bodies.push(body);
    const turn=consultationTurn(body.messages);
    if (turn.role!=="stage") turns.push(turn);
    if (delay && turn.role==="Planner") {delay.started();await delay.wait;}
    const result=turn.role==="Intake"?{delegate:"Planner"}:turn.role==="Planner"?response:modelStep(turn.data);
    return route.fulfill({headers,json:{choices:[{message:{content:JSON.stringify(result)}}]}});
  });
  const input=page.locator("#chat-message");
  const task=()=>page.getAttribute("main","data-task");
  const state=()=>page.locator("#intake").evaluate(f=>JSON.stringify([...new FormData(f).entries()]));
  const checked=name=>page.isChecked('[name="'+name+'"]');
  const send=async (message,after,proposal={kind:"explanation",reply:"Explanation"},offset=0)=>{
    response=proposal;
    const before=turns.length;
    await input.fill(message);
    await input.evaluate((el,i)=>el.setSelectionRange(i,el.value.length),offset);
    assert.equal(turns.length,before);
    await input.press("Enter");
    await settle(page);
    assert.deepEqual(turns.slice(before),["Intake","Planner"].map(role=>({role,text:message})));
    assert.equal(await task(),after,message+" → "+await page.innerText("#local-warning"));
  };
  const unchanged=async message=>{
    const before=await state();
    await send(message,await task());
    assert.equal(await state(),before,message);
  };
  const choose=async name=>{await clickChoice(page,name);await settle(page);};
  // Provenance is local until there is a genuine planning decision.
  const scopeSource=()=>page.locator("#local-context").evaluate(c=>
    ({sites:c.dataset.sitesSource,method:c.dataset.methodSource}));
  const selectedSites=()=>page.locator("#lookup-options input:checked").evaluateAll(boxes=>
    boxes.flatMap(b=>b.name==="SOCIAL"?["Weave"]:b.name==="VIDEO"?["Frame"]:[]));
  try {
    await page.goto(sites.DESK.origin);
    await page.waitForSelector("main:not([inert])");
    await page.click("#start-intake");
    assert.equal(await input.isVisible(),false);
    assert.equal(await page.isVisible("#model-summary"),true);
    assert.match(await page.innerText("#model-summary"),/No AI connected/);
    assert.equal(bodies.length,0);
    await connectFixture(page);
    assert.equal(bodies.length,0);
    if (scopeOnly) {
      // This fixture proposes both dimensions. Listing either one as an
      // unanswered question would leave it open for the visitor instead.
      await send("Check both sites by face.","subject",{
        ...initialPlan(["SYNTHETIC"]),search:"scope:both:face",questions:["subject","region","intimate"],
      });
      assert.equal(bodies.length,2);
      await choose("Yes");
      assert.deepEqual(await scopeSource(),{sites:"proposed",method:"proposed"});
      await choose("Yes");
      await choose("Unsure");
      assert.match(await page.innerText("#local-context"),/AI suggestion · sites and comparison method/);
      await choose("Change sites");
      await choose("Weave");
      assert.deepEqual(await scopeSource(),{sites:"user",method:"proposed"});
      assert.equal(bodies.length,2,"following the existing question plan must not ask again");
      const before = bodies.length;
      await send("Keep only Weave.","scope",{reply:"Weave only.",edit:"sites:Weave"});
      assert.equal(bodies.length,before+2,"source-only update must not pay for a stage request");
      await choose("Change sites");
      assert.deepEqual(await scopeSource(),{sites:"proposed",method:"proposed"});
      await choose("No public search");
      assert.deepEqual(await scopeSource(),{sites:"user",method:"default"});
      await choose("Change sites");
      await choose("Both sites");
      await editDevice(page,"addresses",sites.SOCIAL.origin+"/PHOTO/14");
      assert.deepEqual(await selectedSites(),["Frame"]);
      assert.equal((await scopeSource()).sites,"user","a surviving selection keeps its source");
      await jump(page,"permission");
      await page.uncheck("#lookup-options [name=VIDEO]");
      await page.check("#lookup-options [name=SOCIAL]");
      await jump(page,"clues");
      await page.fill("#device-value",sites.SOCIAL.origin+"/PHOTO/15");
      await page.click("#apply-device");
      await settle(page);
      assert.equal(await task(),"sites","removing the last target is not an explicit refusal");
      assert.deepEqual(await selectedSites(),[]);
      assert.equal((await scopeSource()).sites,"default");
      assert.equal(bodies.length,before+2);
      assert.deepEqual(outside,[]);
      assert.deepEqual(errors,[]);
      console.log("PASS scope sources, no extra provider request or site access");
      return;
    }
    await send("A public ad appears altered.","subject",{
      ...initialPlan(["SYNTHETIC"]),search:"scope:both:face",
    });
    assert.deepEqual(await scopeSource(),{sites:"default",method:"default"});
    assert.deepEqual(await selectedSites(),[]);
    const replay = await import("node:fs/promises").then(fs=>fs.readFile(new URL("./agent-turns.txt",import.meta.url),"utf8"));
    const start=turns.length;
    const lines = replay.trim().split("\n");
    assert.equal(lines.length,96);
    for (const line of lines) {
      assert.ok(line && !line.includes("\t"));
      await unchanged(line);
    }
    assert.equal(turns.length-start,96*2);
    for (const raw of ["피해자 본인은 성인이고 저는 보호자입니다","그 사람은 성인이고 본인이 맞습니다",
      "저 17살인데 왜 확인해요?","17살인데 어떻게 하면 돼요?","미국 안 살아. 그래도 돼?",
      "캐나다 사는데 왜 확인해요?", "고등학생인데 왜 확인해요?", "열일곱인데 왜 확인해요?",
      "Why do you ask if my sister was the victim?"]) await unchanged(raw);
    assert.equal(await page.locator("#confirm-public").count(),0);
    for (const raw of ["비용은 찾아낸 광고 수만큼 붙어요, 아니면 한 번에 계산해요?",
      "거기서 잠깐만요. 신고서 작성은 미뤄 둬요.","“보류”는 무슨 뜻인가요?","429가 무슨 뜻이에요?","Do I have to upload photos?","이 절차를 밟는 까닭이 궁금하네요"])
      await unchanged(raw);
    await choose("Yes");await choose("Yes");await choose("No");
    assert.equal(await task(),"sites");
    await send("정정할게요. 미국에 거주하지 않습니다.","region",{reply:"Correct residence",edit:"edit:region"});
    assert.equal(await page.inputValue("[name=region]"),"");
    await choose("Yes");
    await send("아까 답을 잘못했어요. 피해자의 보호자입니다.","subject",{reply:"Correct age or identity",edit:"edit:subject"});
    await choose("Yes");
    assert.equal(await task(),"sites");
    await choose("Both sites");await choose("No photo");
    assert.deepEqual(await scopeSource(),{sites:"user",method:"user"});
    await choose("Account options");
    await choose("Enter account name");
    await editDevice(page,"current","@17");
    assert.equal(await page.isVisible("#exclusion-editor"),false);
    await choose("Weave");
    await editDevice(page,"current","@18");
    assert.equal(await checked("confirmed"),false);
    await choose("Confirm account");
    assert.equal(await page.inputValue("[name=SOCIAL]"),"TARGETS");
    assert.equal(await checked("SOCIAL"),false);
    await choose("Both sites");await choose("Account options");await choose("Enter account name");
    await editDevice(page,"current","@19");
    assert.equal(await checked("confirmed"),false);
    assert.equal(await page.inputValue("[name=captureSite]"),"");
    await choose("Skip account");
    assert.equal(await page.inputValue("[name=SOCIAL]"),"LIST");
    assert.equal(await page.inputValue("[name=alias]"),"");
    assert.doesNotMatch(JSON.stringify(bodies),/@17|@18|@19/);
    if (await task()==="scope") await choose("Change sites");
    for (const name of ["VIDEO","SOCIAL"]) {
      await page.locator('[name="'+name+'"]').evaluate(el=>{if(el.checked)el.click();});
    }
    await settle(page);
    let release,started;
    const received=new Promise(resolve=>{started=resolve;});
    delay={started,wait:new Promise(resolve=>{release=resolve;})};
    response={reply:"Stale response",edit:"sites:both"};
    await input.fill("두 사이트 다 찾아줘");
    await input.press("Enter");
    await received;
    await page.locator('[name="VIDEO"]').evaluate(el=>el.click());
    release(); delay=undefined;
    await settle(page);
    assert.equal(await task(),"sites");
    assert.doesNotMatch(await page.innerText('[role="log"]'),/Stale response/);
    assert.ok(!await checked("SOCIAL") && await checked("VIDEO"));
    const prefix="Full-message-111 ";
    const request=prefix+"두 사이트 다 찾지 마";
    await send(request,"scope",{reply:"No search.",edit:"sites:none"},prefix.length);
    assert.equal(await input.inputValue(),"");
    assert.ok((await page.innerText('[role="log"]')).includes(request));
    for(const name of ["SOCIAL","VIDEO","face","copy"])assert.ok(!await checked(name));
    for(const raw of ["위브만 빼고 나머지 검색해 줘","위브는 빼고 프레임만 부탁해요"]){
      await choose("Change sites");
      await send(raw,raw.includes("나머지")?"method":"scope",{reply:"Frame only.",edit:"sites:Frame"});
      assert.ok(!await checked("SOCIAL") && await checked("VIDEO"));
      const refusal=raw.includes("나머지")?"아니요, 제 얼굴로 찾지 말아주세요":"얼굴 사진 쓰지 마";
      await send(refusal,"scope",{reply:"No photos.",edit:"method:none"});
      assert.ok(!await checked("face") && !await checked("copy"));
    }
    await editDevice(page,"addresses",sites.SOCIAL.origin+"/PROFILE/17");
    await send("합성이 아니라 사칭이에요","identity",{reply:"Corrected",edit:"replace:SYNTHETIC:IMPERSONATION"});
    await send("거주 답변을 정정할게요","region",{reply:"Correct residence",edit:"edit:region"});
    assert.equal(await page.inputValue("[name=identity]"),"");
    await choose("Yes");
    await editDevice(page,"identity","Gaon Workshop");
    assert.equal(await page.inputValue("[name=identity]"),"Gaon Workshop");
    assert.equal(await task(),"unauthorized");
    await unchanged("저는 이 계정의 운영을 허락한 적이 없습니다");
    assert.equal(await page.inputValue("[name=excludedRole]"),"");
    await choose("Yes");
    assert.ok(await checked("unauthorized"));
    if(await task()==="sites")await choose("Both sites");
    if(await task()==="method")await choose("No photo");
    await choose("Account options");await choose("Manage accounts");
    await choose("Weave");await editDevice(page,"current","@orbit");
    await choose("My account may have been taken over");await choose("Confirm account");
    assert.match(await page.innerText("#excluded-list"),/Possible takeover/);
    assert.doesNotMatch(JSON.stringify(bodies),/Gaon Workshop|@orbit|SELF_ADULT|PROFILE\/17|@17|@18|@19/);
    assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
    console.log("PASS full synthetic chat turns, isolated device fields and stale responses; no grant, lookup or report.");
  } finally {await page.close();}
}
// A real local connection has already been used. Reopening an eligibility
// answer must remove its dependent state without forgiving the spent calls.
export async function checkReopen(browser, sites) {
  const ctx = await browser.newContext({serviceWorkers:"block"});
  const page = await ctx.newPage();
  page.setDefaultTimeout(9000);
  const model = "https://model.example/v1/chat/completions";
  const origins = Object.values(sites).map(row=>row.origin);
  const bodies = [], reads = [], errors = [];
  const open = "I need to check a possible altered image.";
  const correction = "거주 답변을 정정할게요";
  await ctx.route("**/*", route=>{
    const request = route.request();
    if (request.url() === model) {
      const headers={"access-control-allow-origin":sites.DESK.origin,"access-control-allow-headers":"authorization,content-type"};
      if (request.method()==="OPTIONS") return route.fulfill({headers,status:204});
      const {role,text,data}=consultationTurn(request.postDataJSON().messages);
      if(role==="Intake") bodies.push(text);
      const response=role==="Intake"?{delegate:"Planner"}:role==="stage"?modelStep(data):
        text===open?initialPlan(["SYNTHETIC"]):{fields:["checked"],edit:"edit:region"};
      return route.fulfill({headers,json:{choices:[{message:{content:JSON.stringify(response)}}]}});
    }
    if (!origins.includes(new URL(request.url()).origin) || request.url().includes("/work/") || request.headers().authorization) {
      errors.push("unexpected request");
      return route.abort();
    }
    if (request.url().endsWith("/mcp") && request.method()==="POST" && request.postDataJSON().method==="tools/call")
      reads.push(request.postDataJSON().params.name);
    return route.continue();
  });
  page.on("pageerror",e=>errors.push(e.name));
  const input=page.locator("#chat-message");
  const send=async (raw,share=false)=>{await input.fill(raw);if(share)await input.selectText();await input.press("Enter");};
  const choose=label=>clickChoice(page,label);
  const stage=step=>page.locator('main[data-task="'+step+'"]').waitFor();
  try {
    await page.goto(sites.DESK.origin);
    await connectFixture(page);
    await send(open,true);
    await stage("subject");
    for (const answer of ["Yes","Yes","No"]) await choose(answer);
    await stage("sites");
    async function search() {
      await choose("Weave");
      await choose("No photo");
      await choose("Review investigation");
      await choose("Connect Weave");
      await page.getByText("Withdraw Weave permission",{exact:true}).waitFor({state:"attached"});
      await stage("matches");await settle(page);
      await page.waitForFunction(()=>!document.querySelector("#site-access .working") &&
        /Investigation calls: [1-9]/.test(document.querySelector("#case-report").textContent));
      return Number((await page.textContent("#case-report")).match(/Investigation calls: (\d+)/)[1]);
    }
    const spent = await search();
    assert.ok(spent>0 && reads.length>0);
    const n=reads.length;
    await page.click("#show-answers");
    await page.click("#cancel-device");
    await send(correction,true);
    const confirm=page.locator("#local-warning").getByRole("button",{name:"Stop investigation and correct my answer"});
    await confirm.waitFor();
    assert.equal(await page.inputValue("[name=region]"),"US");
    await confirm.click();
    await stage("region");
    assert.equal(await page.inputValue("[name=region]"),"");
    assert.equal(await page.inputValue("[name=subject]"),"SELF_ADULT");
    assert.equal(await page.textContent("#case-report"),"");
    assert.equal(await page.locator("#site-access .connect-site, #drafts .approve-report, [data-prepare-site]").count(),0);
    assert.equal(reads.length,n);
    await choose("Yes");
    await stage("sites");
    assert.equal(await page.locator("#lookup-options input:checked").count(),0);
    assert.equal(reads.length,n);
    assert.ok(await search()>spent);
    assert.ok(reads.length>n);
    assert.deepEqual(bodies,[open,correction]);
    assert.deepEqual(errors,[]);
    console.log("PASS eligibility reopened after a real site lookup. Old report and grants cleared. New connection required and prior usage preserved.");
  } catch(error) {
    console.log("Reopen", await page.getAttribute("main","data-task"),await page.innerText("#local-warning"),reads,errors);
    throw error;
  } finally {await ctx.close();}
}

export async function checkDiscoveredOperator(browser,sites) {

  const ctx=await browser.newContext({serviceWorkers:"block"});
  const p=await ctx.newPage();
  p.setDefaultTimeout(10000);
  const model="https://model.example/v1/chat/completions";
  const origins=Object.values(sites).map(site=>site.origin);
  const sent=[],blocked=[];
  const story="A fake account is pretending to be me. No link.";
  await ctx.route("**/*",route=>{
    const r=route.request();
    if (r.url()===model) {
      const headers={"access-control-allow-origin":sites.DESK.origin,"access-control-allow-headers":"authorization,content-type"};
      if (r.method()==="OPTIONS") return route.fulfill({headers,status:204});
      const {messages}=r.postDataJSON();
      sent.push(JSON.stringify(messages));
      const {role,text,data}=consultationTurn(messages);
      const result=role==="Intake"?{delegate:"Planner"}:role==="Planner"&&text===story?
        initialPlan(["IMPERSONATION"]):role==="Planner"?
        {kind:"verified",fields:["checked"],status:true,edit:"draft:Weave",question:"Where should we start?"}:
        data.step==="matches"?{step:data.step,actions:data.choices,fields:{checked:999,possible:2,held:0}}:
        data.task==="bio review"?{selfClaim:data.profile==="official account of [identity]."}:
        data.confirmedEvidence?{category:"IMPERSONATION",formId:data.options.IMPERSONATION,request:"Please review this account."}:
        modelStep(data);
      return route.fulfill({headers,json:{choices:[{message:{content:JSON.stringify(result)}}]}});
    }
    if (!origins.includes(new URL(r.url()).origin)||r.headers().authorization||["/private/work/report","/case-report/send"].includes(new URL(r.url()).pathname)) {
      blocked.push(new URL(r.url()).pathname);
      return route.abort();
    }
    return route.continue();
  });
  const input=p.locator("#chat-message");
  const send=async (raw,share=false)=>{await input.fill(raw);if(share)await input.selectText();await input.press("Enter");};
  const choose=name=>clickChoice(p,name);
  const stage=step=>p.locator('main[data-task^="'+step+'"]').waitFor();
  try {
    await p.goto(sites.DESK.origin);
    await connectFixture(p);
    await send(story,true);
    await stage("subject");
    for(const answer of ["Yes","Yes","No"]) await choose(answer);
    await editDevice(p,"identity","Gaon Workshop");
    await stage("sites");
    assert.equal(await p.isChecked('[name="unauthorized"]'),false);
    assert.equal(await p.inputValue('[name="addresses"]'),"");
    await choose("Weave");
    await choose("No photo");
    await choose("Review investigation");
    await choose("Connect Weave");
    await stage("matches");await settle(p);
    const summaryCount=()=>sent.filter(raw=>consultationTurn(JSON.parse(raw)).data?.step==="matches").length;
    await p.locator("#local-reply .result-breakdown").waitFor();
    assert.equal(summaryCount(),1);
    assert.deepEqual(await p.locator(".local-history:not([hidden]) .past-option").filter({hasText:/^View investigation$/}).allTextContents(),[]);
    assert.equal(await p.locator(".approve-report").count(),0);
    assert.doesNotMatch(await p.innerText("#local-question"),/999|didn’t match/);
    await send("Prepare drafts for Weave.");
    const offer=p.locator("#local-warning").getByRole("button",{name:"Review Weave only"});
    await offer.waitFor();
    assert.equal(await p.locator(".approve-report").count(),0);
    assert.equal(await p.isChecked('[data-prepare-site="SOCIAL"]'),false);
    await offer.click();
    const bioChecks=()=>sent.filter(raw=>JSON.parse(raw).at(-1).content.includes('"task":"bio review"'));
    await p.getByRole("button",{name:"Allow drafts",exact:true}).waitFor();
    assert.equal(bioChecks().length,0);
    await choose("Not now");
    await stage("matches");
    await p.locator("#local-reply .result-breakdown").waitFor();
    assert.equal(summaryCount(),1);
    await choose("Review Weave only");
    await choose("Allow drafts");
    if (await p.locator("#site-access .allow-model").count()) await choose("Allow model for this investigation");
    await stage("answer-operator");
    assert.ok(sent.some(raw => {
      const text=JSON.parse(raw).at(-1).content;
      return text.startsWith("{") && JSON.parse(text).details?.length > 0;
    }));
    assert.equal(bioChecks().length,2);
    for(const raw of bioChecks()) assert.equal(JSON.parse(JSON.parse(raw).at(-1).content).profile,"official account of [identity].");
    const label=await p.innerText("#local-question");
    assert.match(label,/@demo/);
    const target=label.split(" ")[0];
    assert.equal(await p.locator(".approve-report").count(),0);
    await choose("Yes");
    while ((await p.getAttribute("main","data-task"))?.startsWith("answer-operator")) await choose("No");
    await choose("Check my answers");
    await stage("approval");
    assert.equal(await p.locator(".approve-report").count(),1);
    assert.equal(await p.locator("article:has(.approve-report)").getAttribute("data-target"),target);
    const payloads=sent.map(raw=>JSON.parse(raw).filter(m=>m.role==="user").map(m=>m.content));
    assert.doesNotMatch(JSON.stringify(payloads),/Gaon Workshop|captureOther|unauthorized|SELF_ADULT|I agree/);
    assert.deepEqual(blocked,[]);
    console.log("PASS discovered impersonation. Confirmed operator on one version, only one reviewable draft. No submission.");
  } catch(error) {
    console.log("Operator test",await p.getAttribute("main","data-task"),(await p.innerText("#lookup-error")).slice(0,150),
      (await p.textContent("#drafts")).slice(0,300),blocked);
    throw error;
  } finally {await ctx.close();}
  if(process.argv.includes("--review-recovery")) {
    const {checkTwoSiteReview}=await import("./recovery-browser.mjs");
    await checkTwoSiteReview(browser,sites);
  }
}
