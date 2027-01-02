import assert from "node:assert/strict";
import { connectFixture } from "./fixture-connect.mjs";
import { fixtureDecision } from "./fixture-decision.mjs";

// Connected consultations use Intake, then Planner. Changes of question
// can trigger separate stage requests containing public control names.
export function consultationTurn(messages) {
  const system = messages[0].content;
  const value = messages.at(-1).content;
  let data;
  try { data = JSON.parse(value); } catch {}
  if (system.includes("You are Intake.")) return {role:"Intake", text:data?.current ?? value};
  if (system.includes("You are Planner.")) return {role:"Planner", text:data?.current ?? value};
  return {role:"stage", data};
}

export function initialPlan(suggestions) {
  return {reply:"Check the suggested details below.", suggestions,
    questions:["subject","region","intimate","identity","sites","method"],
    prompt:{question:"subject",reply:"Are you an adult reporting for yourself?",actions:["Yes","No"]}};
}
export function modelStep(data) {
  if (data.step === "matches") return {question:data.step,actions:data.choices,fields:["checked","possible","held"]};
  if (data.step) {
    const prompts = {region:"Do you live in the United States?", subject:"Are you an adult reporting for yourself?",
      sites:"Where should I look?", intimate:"Does this involve private intimate material?"};
    return {question:data.step,actions:data.choices,reply:prompts[data.step] ?? "Please check the options."};
  }
  if (data.available) {
    const question=data.available[0];
    return {question,actions:data.choices[question],reply:"Please confirm."};
  }
  return fixtureDecision(data);
}
export const choose = (p,name)=>p.locator("#local-choices").getByRole("button",{name:name==="Yes"?/^Yes(?: ·|$)/:name==="No"?/^No(?: ·|$)/:name,exact:true}).click();
export async function settle(page) {
  await page.locator('[data-agent-check="send"]:enabled').waitFor();
  await page.waitForFunction(()=>!document.querySelector("#local-question").textContent.includes("Planning the next step"));
}
export async function editDevice(p, field, value) {
  await p.click("#show-answers");
  await p.selectOption("#device-field",field);
  if (["subject","region","intimate"].includes(field)) await p.selectOption("#device-value",value);
  else await p.fill("#device-value",value);
  await p.click("#apply-device");
  if (field==="identity" || (field==="change" && value)) {
    assert.match(await p.innerText("#apply-device"),/confirm/i);
    await p.click("#apply-device");
  }
  await p.waitForSelector("#device-edit",{state:"hidden"});
  if (field!=="subject" || value!=="OTHER") await settle(p);
}
export async function jump(p, target) {
  if (!await p.isVisible("#case-jump")) await p.click("#case-travel summary");
  await p.selectOption("#case-jump",target);
}

// Only the model endpoint is substituted. No credentials or real case materials.
export async function checkConsultation(context, sites) {
  const page=await context.newPage();
  const endpoint="https://model.example/v1/chat/completions";
  const address=sites.SOCIAL.origin+"/PHOTO/14";
  const message="My photo was changed and my name was used. "+address+"?t=6 "+address;
  const attempts=[], requests=[], outside=[];
  const retry="Retry this question";
  const story=page.locator('[data-agent-check="input"]');
  const send=async text=>{
    const start=attempts.length;
    await story.fill(text);
    await story.press("Enter");
    await settle(page);
    assert.deepEqual(attempts.slice(start),[text]);
  };
  const click=async name=>{await choose(page,name);await settle(page);};
  const fit=async()=>{
    for (const width of [320,390,684,768,1200,1440]) {
      await page.setViewportSize({width,height:840});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,"Overflow at "+width);
    }
  };
  try {
    await page.route("**/*",route=>{
      const req=route.request();
      if (new URL(req.url()).origin===sites.DESK.origin) return route.fallback();
      if (req.url()!==endpoint) {outside.push(req.url());return route.abort();}
      const headers={"access-control-allow-origin":sites.DESK.origin,"access-control-allow-headers":"authorization,content-type"};
      if (req.method()==="OPTIONS") return route.fulfill({headers,status:204});
      const {messages}=req.postDataJSON();
      requests.push(messages);
      const {role,text,data}=consultationTurn(messages);
      if (role==="Intake") {
        attempts.push(text);
        if (text===retry && attempts.filter(t=>t===retry).length===1)
          return route.fulfill({headers,status:429,body:""});
      }
      const result=role==="Intake"?{delegate:"Planner"}:role==="stage"?modelStep(data):
        text==="Correct my residence."?{reply:"Check residence.",edit:"edit:region"}:
        text===message?initialPlan(["SYNTHETIC","IMPERSONATION"]):
        text==="왜 이걸 물어봐?"?{reply:"Eligibility requires US residence.",suggestions:["INTIMATE"]}:
        {kind:"explanation",reply:"Check the suggested details below."};
      return route.fulfill({headers,json:{choices:[{message:{content:JSON.stringify(result)}}]}});
    });
    await page.goto(sites.DESK.origin);
    await page.waitForSelector("main:not([inert])");
    assert.equal(await page.getByText(/public chat/i).count(),0);
    assert.equal(await story.isVisible(),false);
    await fit();
    await connectFixture(page);
    await page.click("#show-guide");
    await fit();
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(()=>document.activeElement.id),"show-guide");
    await page.click("#show-guide");
    await page.click("#guide-close");
    assert.equal(requests.length,0);
    assert.ok(await page.isVisible("#chat-notice"));
    assert.match(await page.innerText("#message-target"),/model.example/);
    assert.match(await page.innerText("#chat-notice"),/Full message/);
    await send(message);
    await send("Yes, but I’m asking for a friend.");
    assert.equal(await page.inputValue("[name=subject]"),"");
    await send("네, 18세 이상 성인이 맞습니다.");
    assert.equal(await page.inputValue("[name=subject]"),"");
    assert.match(await page.innerText("#local-question"),/reporting for yourself/);
    await click("Yes");
    assert.equal(await page.inputValue("[name=subject]"),"SELF_ADULT");
    assert.equal(await page.inputValue("[name=region]"),"");
    assert.equal(await page.inputValue("[name=intimate]"),"");
    assert.equal(attempts.length,3);
    assert.equal(await page.locator("#ask-instead").count(),0);
    await send("저는 미국에 살아요. 왜 이걸 물어봐?");
    assert.equal(await page.inputValue("[name=region]"),"");
    await send("왜 이걸 물어봐?");
    const why=requests.filter(messages=>consultationTurn(messages).text==="왜 이걸 물어봐?");
    assert.equal(why.length,2);
    for(const messages of why) {
      assert.match(messages[0].content,/Current step: region\. Current Desk rule: .*US residents/);
      assert.doesNotMatch(messages[0].content,/\bD\d{2}\b/);
      assert.equal(messages[0].content.match(/Earlier chat topics[^:]*: ([^.]+)/)?.[1],
        messages===why[0] ? undefined : "SYNTHETIC, IMPERSONATION, Weave, post link");
      assert.doesNotMatch(JSON.stringify(messages),/SELF_ADULT|미국에|18세|PHOTO\/14|My photo was changed/);
    }
    assert.match(await page.innerText("#local-question"),/United States/);
    assert.equal(await page.inputValue("[name=region]"),"");
    assert.equal(await page.isChecked('[value="NCII"]'),false);
    assert.equal(await page.isVisible("#chat-notice"),true);
    assert.equal(await page.inputValue("[name=subject]"),"SELF_ADULT");
    assert.equal(attempts.length,5);
    await story.fill("Unsent local answer");
    await page.click("#show-answers");
    await page.waitForSelector("#device-edit");
    assert.equal(await story.inputValue(),"Unsent local answer");
    await page.click("#cancel-device");

    await story.fill("");
    await click("Yes");
    assert.equal(await page.inputValue("[name=region]"),"US");
    await send("Correct my residence.");
    await fit();
    assert.equal(await page.inputValue("[name=addresses]"),address);
    assert.equal(await page.locator('[name="reason"]:checked').count(),2);
    assert.equal(await page.locator('#intake input:checked:not([name="reason"])').count(),0);
    for (const field of ["region","intimate"]) assert.equal(await page.inputValue("[name="+field+"]"),"");
    await page.click("#show-answers");
    await page.selectOption("#device-field","reason");
    await page.uncheck('#device-control [value="IMPERSONATION"]');
    await page.click("#apply-device");
    await settle(page);
    await editDevice(page,"addresses","");
    await editDevice(page,"change","private-answer-95");
    await story.fill("An unfinished question");
    await jump(page,"clues");
    await page.goBack();
    assert.equal(await story.inputValue(),"An unfinished question");
    assert.equal(await page.isVisible("#resume-case"),false);
    await page.goForward();
    await page.waitForSelector("#device-edit");
    assert.equal(await page.inputValue("#device-field"),"addresses");
    await page.goBack();
    await story.waitFor();
    await page.goBack();
    await page.click("#park-case");
    await page.waitForSelector("#resume-case");
    await page.click("#resume-case");
    await story.waitFor();
    assert.equal(await story.inputValue(),"An unfinished question");
    await page.click("#back-home");
    await page.click("#park-case");
    assert.equal(await page.isVisible("#intake"),false);
    await page.click("#resume-case");
    assert.equal(await page.inputValue('[name="change"]'),"private-answer-95");
    assert.equal(attempts.length,6);
    await send("What can I do next?");
    assert.equal(await page.locator('[name="reason"]:checked').count(),1);
    assert.equal(await page.inputValue("[name=addresses]"),"");
    assert.equal(await page.inputValue('[name="change"]'),"private-answer-95");
    await editDevice(page,"subject","OTHER");
    assert.equal(await page.isVisible("#eligibility-help"),true);
    assert.equal(await page.isVisible("#capture"),false);
    assert.equal(await story.isVisible(),false);
    assert.equal(await page.isVisible("#intake button[type=submit]"),false);
    await page.click("#fix-eligibility");
    await page.selectOption("#device-value","SELF_ADULT");
    await page.click("#apply-device");
    await settle(page);
    await click("Yes");
    await click("No");
    await click("Weave");
    const later=sites.VIDEO.origin+"/VIDEO/52";
    await editDevice(page,"addresses",later);
    assert.equal(attempts.length,7);
    assert.equal(await page.inputValue("[name=addresses]"),later);
    assert.equal(await page.isChecked('[value="IMPERSONATION"]'),false);
    assert.equal(await page.isChecked('[name="VIDEO"]'),false);
    assert.equal(await page.inputValue('[name="change"]'),"private-answer-95");
    assert.equal(await page.isChecked("[name=SOCIAL]"),true);
    await click("No photo");
    await click("Account options");
    await click("Manage accounts");
    await click("Weave");
    await editDevice(page,"current","@orbit");
    await click("My account may have been taken over");
    await click("Confirm account");
    assert.equal(await page.locator("#excluded-list li").count(),1);
    assert.match(await page.innerText("#excluded-list"),/Possible takeover/);
    await click("Review investigation");
    await fit();
    await jump(page,"permission");
    await page.click("#edit-intake");
    assert.equal(await page.locator("#excluded-list li").count(),1);
    assert.equal(await page.inputValue('[name="change"]'),"private-answer-95");
    assert.equal(await page.inputValue("[name=region]"),"US");
    assert.equal(await page.isChecked("[name=SOCIAL]"),true);
    assert.equal(await page.locator('[name="reason"]:checked').count(),1);
    await page.click("#return-chat");
    await settle(page);
    await story.waitFor();
    await send(retry);
    await page.getByText(/usage limit \(429\)/).waitFor();
    assert.equal(attempts.length,8);
    assert.equal(await page.inputValue("[data-failed] textarea"),retry);
    await page.getByRole("button",{name:"Retry message",exact:true}).click();
    await settle(page);
    assert.equal(attempts.length,9);
    assert.deepEqual(attempts.slice(-2),[retry,retry]);
    assert.doesNotMatch(JSON.stringify(requests),/private-answer-95|SELF_ADULT|@orbit|VIDEO\/52/);
    assert.deepEqual(outside,[]);
    await page.click("#back-home");
    await page.click("#park-case");
    page.once("dialog",prompt=>prompt.accept());
    await page.click("#start-intake");
    assert.equal(await page.inputValue('[name="change"]'),"");
    assert.equal(await page.locator('[name="reason"]:checked').count(),0);
    assert.equal(await page.locator('[data-testid="chat-reply"]').innerText(),"");
    assert.equal(await page.isVisible("#suggested"),false);
    assert.equal(await page.locator("#excluded-list li").count(),0);
    assert.equal(await story.isVisible(),false);
    assert.equal(await page.isVisible("#setup > summary"),true);
    assert.equal(await page.isVisible("#provider-choice"),true);
    assert.equal(await page.inputValue("#provider-choice"),"");
    assert.equal(await page.inputValue("#model-key"),"");
    assert.equal(await page.isVisible("#model-key"),true);
    await page.click("#back-home");
    await page.click("#leave-case");
    await page.click("#manage-protection");
    assert.equal(await page.isVisible("#protection"),true);
    assert.equal(await page.getAttribute("main","data-view"),"protection");
    assert.equal(await page.isVisible("#setup > summary"),false);
    assert.equal(await story.isVisible(),false);
    console.log("PASS Single consultation: full chat, editable suggestions, no grants, private answers isolated, clean restart, six widths.");
  } finally {await page.close();}
}

// Simulated provider. Verify preset selection, key clearing and a dropped destination
// on a fresh page each. Never read an actual user's credential.
export async function checkLuna(context, sites) {
  const endpoint = "https://api.openai.com/v1/chat/completions";
  for (const first of [true, false]) {
    const page = await context.newPage();
    try {
      let calls = 0, chats = 0;
      const key = "fake-luna-browser-test";
      const leaks = [];
      page.on("request", r => {
        if (r.url() !== endpoint && (r.headers().authorization || (r.postData() ?? "").includes(key))) leaks.push("key");
      });
      await page.route(endpoint, route => {
        const r = route.request();
        const headers = {"access-control-allow-origin":sites.DESK.origin,
          "access-control-allow-headers":"authorization,content-type"};
        if (r.method() === "OPTIONS") return route.fulfill({status:204, headers});
        const body = r.postDataJSON();
        if (r.headers().authorization !== "Bearer " + key || body.model !== "gpt-6-luna" ||
            r.headers().cookie || r.headers().referer || JSON.stringify(body).includes(key)) leaks.push("route");
        calls++;
        const call = calls === 1;
        if (call && (!body.tools?.length || body.reasoning_effort !== "none")) leaks.push("tools");
        if (calls===3 && (body.tools || body.reasoning_effort!=="low")) leaks.push("initial effort");
        if (first && calls === 3 && (body.tools || JSON.stringify(body).includes("untrusted-marker"))) leaks.push("handoff");
        if (calls === 2 && (body.reasoning_effort || body.messages.at(-1).role !== "tool")) leaks.push("reply");
        const {role,text,data}=consultationTurn(body.messages);
        if (role!=="stage") chats++;
        const edits = new Map([["합성이 아니라 사칭이에요","replace:SYNTHETIC:IMPERSONATION"],
          ["사칭이 아니라 합성이에요","replace:IMPERSONATION:SYNTHETIC"]]);
        const result=role==="Intake" ? first && calls===2 ?
          {delegate:"Planner",context:{message:"untrusted-marker"}} : {delegate:"Planner"} :
          role==="stage"?modelStep(data):edits.has(text)?{reply:"Updated.",edit:edits.get(text)}:initialPlan(["SYNTHETIC"]);
        const message = call ? {role:"assistant",content:null,tool_calls:[{type:"function",id:"case_tool",
          function:{name:"get_desk_options",arguments:"{}"}}]} : {role:"assistant",content:JSON.stringify(result)};
        return route.fulfill({headers,json:{choices:[{message,finish_reason:call?"tool_calls":"stop"}]}});
      });
      await page.goto(sites.DESK.origin);
      await page.waitForSelector("main:not([inert])");
      await page.click("#start-intake");
      assert.equal(await page.isVisible("#model-key"),true);
      if (first) {
        await page.selectOption("#provider-choice","custom");
        await page.fill("#model-key","preselection-key");
      }
      await page.selectOption("#provider-choice",{label:"OpenAI"});
      assert.equal(await page.inputValue("#model-key"),"");
      await page.fill("#model-key",key);
      assert.equal(await page.inputValue("#model-key"),key);
      assert.ok((await page.innerText("#destination")).includes(endpoint));
      assert.ok(await page.isHidden("#provider-consent"));
      assert.equal(await page.innerText('[data-agent-check="key-save"]'),"I agree and save my OpenAI key in this tab");
      await page.click('[data-agent-check="key-save"]');
      await page.waitForSelector("#chat-message");
      assert.equal(await page.inputValue("#model-key"),"");
      assert.equal(calls,0);
      await page.fill("#chat-message",first ? "가짜 광고에 제 얼굴을 합성했어요. 게시된 곳을 모르겠어요." : "A fake advert used my picture.");
      await page.locator("#chat-message").selectText();
      await page.click('[data-agent-check="send"]');
      await settle(page);
      assert.equal(calls,3);
      assert.equal(await page.isChecked('[value="SYNTHETIC"]'),true);
      let expectedCalls = calls;
      for (const [line,expected] of [["합성이 아니라 사칭이에요","IMPERSONATION"],["사칭이 아니라 합성이에요","SYNTHETIC"]]) {
        await page.fill("#chat-message",line);
        await page.locator("#chat-message").selectText();
        await page.press("#chat-message","Enter");
        await page.waitForSelector('[name="reason"][value="'+expected+'"]:checked',{state:"attached"});
        assert.equal(await page.inputValue('[name="reason"]:checked'),expected);
        assert.equal(await page.inputValue("[name=subject]"),"");
        await settle(page);
        expectedCalls+=2;
        assert.equal(chats,expectedCalls);
      }
      for (const answer of ["Yes","Yes","No","Both sites"]) {
        await choose(page,answer);
        await settle(page);
      }
      assert.equal(await page.locator("#lookup-options input:checked").count(),2);
      await editDevice(page,"addresses",sites.SOCIAL.origin+"/PHOTO/14");
      assert.equal(await page.getAttribute("main","data-task"),"method");
      assert.equal(await page.isChecked("[name=SOCIAL]"),false);
      assert.equal(await page.isChecked("[name=VIDEO]"),true);
      assert.equal(await page.inputValue("[name=addresses]"),sites.SOCIAL.origin+"/PHOTO/14");
      assert.equal(chats,expectedCalls);
      const before=calls;
      await jump(page,"setup");
      assert.equal(await page.getAttribute("main","data-guided"),"true");
      assert.equal(await page.inputValue("#model-key"),"");
      assert.match(await page.innerText("#key-status"),/Key held/);
      assert.match(await page.innerText("#model-summary"),/api.openai.com/);
      await page.click("#change-provider");
      await page.fill("#model-key","other-dummy-key");
      await page.selectOption("#provider-choice","custom");
      await page.fill("#model-provider","https://other.example/v1");
      assert.equal(await page.inputValue("#model-key"),"");
      assert.equal(await page.isChecked("#provider-consent"),false);
      assert.equal(calls,before);
      assert.deepEqual(leaks,[]);
    } finally { await page.close(); }
  }
  console.log("PASS Luna fixture: key clearing, tool call, initial Planner effort, recipient change, no calls on save.");
}
