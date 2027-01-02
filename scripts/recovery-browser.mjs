import assert from "node:assert/strict";
import {connectFixture} from "./fixture-connect.mjs";
import {consultationTurn, initialPlan, modelStep, choose, editDevice, settle} from "./consultation-browser.mjs";

// Only replace the model provider and the local comparison core. Keep both
// site grants, image photoRequests, user choices and the live report controls.
const core=`
import {Device} from "../desk/investigation/device.js";
import {faceAdapter} from "../desk/investigation/face-adapter.js";
export function approvedDevice(){
  let records=0; const expiresAt=Date.now()+90000;
  const core={
    approved:()=>({ready:true,faceValidation:true,installed:"v1",modelVersion:"v1"}),
    async loadModel(){},
    async createCase(){return {case_id:"0123456789abcdef",ttl_sec:120}},
    async intake(){return {accepted:true,faces:1,original_destroyed:true,record_id:String(++records)}},
    async makeRecord(){},
    faceStatus:()=>({case_id:"0123456789abcdef",from_records:2,expires_in:90,expiresAt}),
    async compareFaces(){return {verdict:"MATCH",basis:"face",performed:["face"],crossChecked:true}},
    destroy(){}
  };
  return new Device({FACE_PAST:faceAdapter(core,async(permit,load)=>{
    const part=2**20;
    permit.progress("DOWNLOAD",0,part*4,{received:part,pending:true});
    await new Promise(resolve=>window.addEventListener("test-next-part",resolve,{once:true}));
    permit.progress("DOWNLOAD",part,part*4,{received:part*2,pending:true});
    await new Promise(resolve=>window.addEventListener("test-finish-download",resolve,{once:true}));
    permit.progress("MODELS",part*4,part*4);
    for(const name of ["det","auraface","sface"])await load(name,new ArrayBuffer(1));
  })});
}`;
export async function checkTwoSiteReview(browser,sites) {
  const ctx=await browser.newContext({serviceWorkers:"block"});
  const p=await ctx.newPage();
  p.setDefaultTimeout(5000);
  const origins=Object.values(sites).map(s=>s.origin);
  const blocked=[],errors=[],photoRequests=new Set();
  let summaries=0;
  const fixedRequests=[];
  const confirmRegion=Promise.withResolvers();
  const duringDownload=Promise.withResolvers();
  const waitQuestion="Can I leave this tab open?";
  const waitAnswer="You can keep this tab open.";
  const review="Prepare both sets of drafts, starting with Weave.";
  const frameOnly="Review just the second service, please.";
  const frameCounts="How much was checked on Frame?";
  const earlier="Review videos before photos.";
  const revise="Change only the order. Start with photos. No drafts yet.";
  let savedCriteria;
  const first="Are you an adult in these pictures?";
  p.on("pageerror",e=>errors.push(e.message));
  await ctx.route("**/*",async route=>{
    const r=route.request(),url=new URL(r.url());
    if(r.url()==="https://model.example/v1/chat/completions"){
      const headers={"access-control-allow-origin":sites.DESK.origin,"access-control-allow-headers":"authorization,content-type"};
      if(r.method()==="OPTIONS")return route.fulfill({headers,status:204});
      const {role,data,text}=consultationTurn(r.postDataJSON().messages);
      if (role==="Intake" && text===frameOnly) {
        savedCriteria=JSON.parse(r.postDataJSON().messages.at(-1).content).activeReview;
      }
      if (role==="Planner" && text==="yes") await confirmRegion.promise;
      if (role==="Planner" && text===waitQuestion) await duringDownload.promise;
      const plan=initialPlan(["SYNTHETIC"]);
      plan.reply="We can start here. First, "+first.toLowerCase()+" Comparison is optional.";
      plan.prompt.reply=first;
      if (role==="stage" && ["subject","region","intimate","sites","method","scope","connect","photos"].includes(data.step)) {
        fixedRequests.push(data.step);
        return route.fulfill({headers,json:{choices:[{message:{content:"Should I look on an unsupported site?"}}]}});
      }
      const answer=role==="Intake"?(text===revise?
        {delegate:"Planner",intent:"Review order correction only.",reviewMode:"ORDER"}:{delegate:"Planner"}):role==="Planner"?
        text===earlier ? {fields:[],reviewRefs:[0]} :
        text===revise ? {reviewSites:["Weave"],reviewRefs:[1,0]} :
        text===waitQuestion ? {kind:"discussion",reply:waitAnswer} :
        text===frameOnly ? {reviewSites:["Frame"],reviewRefs:[0]} :
        text===frameCounts ? {kind:"discussion",reply:"Here are 800 results.",site:"Frame",fields:["checked","possible","held"]} :
        text===review ? {reviewSites:["Weave","Frame"],reviewRefs:[0],kind:"discussion",
          fields:["possible"],reply:"Review all 900 posts."} :
        text==="yes" ? {reply:"Please confirm.",answer:"Yes"} : plan :
        data.step==="matches"?(summaries++,{question:"region",actions:["Yes","No"]}):modelStep(data);
      return route.fulfill({headers,json:{choices:[{message:{content:JSON.stringify(answer)}}]}});
    }
    if(!origins.includes(url.origin)||r.headers().authorization||["/private/work/report","/case-report/send"].includes(url.pathname)){
      blocked.push(url.pathname);return route.abort();
    }
    if(url.origin===sites.DESK.origin&&url.pathname==="/match/cores.js")
      return route.fulfill({contentType:"text/javascript",body:core});
    if(url.pathname==="/compare/fetch"&&r.method()==="POST")photoRequests.add(url.origin);
    return route.continue();
  });
  const click=name=>choose(p,name);
  try{
    await p.goto(sites.DESK.origin);
    await connectFixture(p);
    await p.fill("#chat-message","Someone changed my photos.");
    await p.press("#chat-message","Enter");
    await p.locator('main[data-task="subject"] #local-choices button').first().waitFor();
    const conversation=p.locator("#consultation");
    assert.match(await conversation.innerText(),/We can start here\. Comparison is optional\./);
    assert.doesNotMatch(await conversation.innerText(),/in these pictures/i);
    assert.match(await p.innerText("#local-question"),/18 or older and reporting for yourself/);
    await click("Yes");
    await settle(p);
    const region=await p.innerText("#local-question");
    await p.fill("#chat-message","yes");
    await p.press("#chat-message","Enter");
    await p.locator(".reply-wait").waitFor();
    const pending=p.locator('[role=log] .local-history:visible').filter({hasText:region});
    assert.equal(await pending.count(),1);
    assert.equal(await pending.locator(".past-option:visible").count(),0);
    confirmRegion.resolve();
    const confirm=p.locator("#local-warning button").filter({hasText:/^Confirm ·/});
    await confirm.waitFor();
    assert.equal(await pending.count(),1);
    assert.equal(await pending.locator(".past-option:visible").count(),0);
    assert.equal(await p.inputValue('[name="region"]'),"");
    await p.getByRole("button",{name:"Change answer",exact:true}).click();
    assert.equal(await pending.count(),0);
    assert.equal(await p.innerText("#local-question"),region);
    assert.equal(await p.locator("#local-choices button:visible").count(),2);
    await p.fill("#chat-message","yes");
    await p.press("#chat-message","Enter");
    await confirm.waitFor();
    assert.equal(await p.inputValue('[name="region"]'),"");
    await confirm.click();
    await click("Unsure");
    assert.equal(await pending.count(),1);
    assert.equal(await pending.locator(".past-option.chosen:visible").count(),1);
    await editDevice(p,"addresses",sites.SOCIAL.origin+"/PHOTO/14\n"+sites.VIDEO.origin+"/VIDEO/51");
    for(const answer of ["Both sites","Face photos","Account options","Back to investigation"])await click(answer);
    await settle(p);
    assert.deepEqual(fixedRequests,[]);
    for(const answer of ["Review investigation","Connect Weave"])await click(answer);
    await p.locator("#local-choices").getByText(/connect the other site or continue with Weave only/).waitFor();
    await click("Connect Frame");
    await p.locator("#local-choices").getByText("Skip face comparison",{exact:true}).waitFor();
    assert.deepEqual(fixedRequests,[]);
    assert.doesNotMatch(await conversation.innerText(),/unsupported site|Retry question|didn’t match/);
    await p.setInputFiles("#face-photos",[1,2].map(i=>({name:i+".jpg",mimeType:"image/jpeg",buffer:Buffer.from([i])})));
    await click("I consent to face comparison on connected sites");
    const transfer=p.locator("#local-question");
    await transfer.filter({hasText:"1 MiB received over the network"}).waitFor();
    assert.match(await transfer.innerText(),/Weave until .*Frame until/);
    await p.fill("#chat-message",waitQuestion);
    await p.press("#chat-message","Enter");
    await p.locator(".reply-wait").waitFor();
    const cancel=p.locator("#local-choices").getByRole("button",{name:"Cancel face check"});
    await cancel.focus();
    const downloadTurn=await p.getAttribute("#local-reply","data-question");
    await p.evaluate(()=>window.dispatchEvent(new Event("test-next-part")));
    await transfer.filter({hasText:"2 MiB received over the network"}).waitFor();
    assert.match(await transfer.innerText(),/1 of 4 MiB verified/);
    assert.equal(await cancel.evaluate(b=>b===document.activeElement),true);
    assert.equal(await p.getAttribute("#local-reply","data-question"),downloadTurn);
    duringDownload.resolve();
    await conversation.getByText(waitAnswer,{exact:true}).waitFor();
    await p.evaluate(()=>window.dispatchEvent(new Event("test-finish-download")));
    await p.locator("#local-choices [data-stage-retry]").waitFor({timeout:15000});
    assert.deepEqual(photoRequests,new Set([sites.SOCIAL.origin,sites.VIDEO.origin]));
    assert.equal(summaries,1);
    await click("Review possible matches");
    const results=p.locator("#conversation-results");
    const rows=await results.innerText();
    assert.match(rows,/Weave photo .* — Possible match/);
    assert.match(rows,/Frame video .* — Possible match/);
    await results.getByRole("button",{name:"Review both · Weave first",exact:true}).click();
    await click("Not now");
    await click("Continue review on Frame");
    await click("Not now");
    await click("Continue review on Weave");
    await p.locator('main[data-task="prepare-SOCIAL"]').waitFor();
    await click("Back to investigation results");
    await p.fill("#chat-message",earlier);
    await p.press("#chat-message","Enter");
    await conversation.getByText(/Review priority updated/).waitFor();
    await p.fill("#chat-message",revise);
    await p.press("#chat-message","Enter");
    const justSave=p.locator("#local-warning").getByRole("button",{name:"Save review criteria only",exact:true});
    await justSave.click();
    await settle(p);
    assert.equal(await p.getAttribute("main","data-task"),"matches");
    assert.equal(await p.locator("[data-prepare-site]:checked,.approve-report,article[data-request]").count(),0);
    await p.fill("#chat-message",frameOnly);
    await p.press("#chat-message","Enter");
    const proposedReview=p.locator("#local-warning");
    await proposedReview.getByRole("button",{name:"Review Frame only",exact:true}).waitFor();
    assert.deepEqual(savedCriteria,[{id:1,original:earlier},{id:2,original:revise}]);
    console.log("PASS review criteria saved without choosing a site or preparing a draft.");
    assert.deepEqual(await proposedReview.locator("button").allTextContents(),["Review Frame only","Not now"]);
    await p.fill("#chat-message",frameCounts);
    await p.press("#chat-message","Enter");
    await conversation.getByText(/^Frame — Checked: \d+ · Possible matches: \d+ · On hold: \d+\./).first().waitFor();
    assert.doesNotMatch(await conversation.innerText(),/Here are 800/);
    assert.match(await p.innerText("#local-question"),/Both sites — /);
    assert.equal(await proposedReview.locator("button").count(),0);
    assert.equal(await p.locator("[data-prepare-site]:checked").count(),0);
    await p.fill("#chat-message",review);
    await p.press("#chat-message","Enter");
    const offer=p.locator("#local-warning").getByRole("button",{name:"Review both · Weave first",exact:true});
    await offer.waitFor();
    assert.doesNotMatch(await p.innerText("body"),/Review all 900 posts/);
    assert.equal(await p.locator("[data-prepare-site]:checked").count(),0);
    await offer.click();
    await p.locator('main[data-task="prepare-SOCIAL"]').waitFor();
    await click("Continue review on Frame");
    await p.locator('main[data-task="prepare-VIDEO"]').waitFor();
    assert.equal(await p.locator("[data-prepare-site]:checked,.approve-report,article[data-request]").count(),0);
    assert.equal(summaries,1);
    assert.deepEqual(blocked,[]);
    assert.deepEqual(errors,[]);
    assert.deepEqual(fixedRequests,[]);
    console.log("PASS typed confirmation, zero redundant stage calls, scope return, download focus and chat, both photo grants, failed AI summary, review and switch back. No draft or submission.");
  }catch(e){
    console.log("Review",await p.getAttribute("main","data-task"),await p.innerText("#local-question"),await p.innerText("#local-choices"),blocked,errors,photoRequests);
    throw e;
  }finally{confirmRegion.resolve();duringDownload.resolve();await ctx.close();}
}
