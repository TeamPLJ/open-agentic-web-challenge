import assert from "node:assert/strict";

// Only the model endpoint is substituted. No credentials or real case materials.
export async function checkConsultation(context, sites) {
  const page = await context.newPage();
  const base = "https://model.example/v1";
  const endpoint = base + "/chat/completions";
  const address = sites.SOCIAL.origin + "/PHOTO/14";
  const message = "My photo was changed and my name was used. " + address;
  const attempts = [];
  const outside = [];
  const observe = req => {
    const url = new URL(req.url());
    if (url.origin !== sites.DESK.origin && req.url() !== endpoint) outside.push(url.origin);
  };
  page.on("request", observe);
  try {
    await page.route(endpoint, route => {
      const request = route.request();
      const headers = { "access-control-allow-origin": sites.DESK.origin,
        "access-control-allow-headers": "authorization,content-type" };
      if (request.method() === "OPTIONS") return route.fulfill({ headers, status:204 });
      const { messages } = request.postDataJSON();
      if (messages.at(-1).content === "Retry this question" && !attempts.some(x => x.includes("Retry this question"))) {
        attempts.push(["Retry this question"]);
        return route.fulfill({ headers, status: 429, body: "" });
      }
      attempts.push(messages.filter(item => item.role === "user").map(item => item.content));
      const content = JSON.stringify({ reply: "Check the suggested details below.",
        suggestions: ["SYNTHETIC", "IMPERSONATION"] });
      return route.fulfill({ headers, json: { choices: [{ message: { content } }] } });
    });
    await page.goto(sites.DESK.origin);
    await page.waitForSelector("main:not([inert])",{state:"attached"});
    const fit = async () => {
      for (const width of [320, 390, 684, 768, 1200, 1440]) {
        await page.setViewportSize({width, height:840});
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true,
          "Overflow at " + width);
      }
    };
    assert.equal(await page.getByText(/public chat/i).count(), 0);
    const story = page.locator('[data-agent-check="input"]');
    assert.equal(await story.isVisible(), false);
    await fit();
    await page.click("#show-guide");
    await fit();
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement.id),"show-guide");
    await page.click("#show-guide");
    await page.click("#guide-action");
    await page.fill("#model-provider", base);
    await page.fill("#model-name", "fixture");
    await page.fill('[data-agent-check="key"]', "local-test-key");
    await page.click('[data-agent-check="key-save"]');
    await story.waitFor();
    assert.equal(attempts.length, 0);
    await story.fill(message);
    await page.click('[data-agent-check="send"]');
    await page.locator("#suggested").waitFor();
    await fit();
    assert.deepEqual(attempts, [[message]]);
    assert.equal(await page.inputValue("[name=addresses]"),address);
    assert.equal(await page.locator('[name="reason"]:checked').count(),2);
    assert.equal(await page.locator('#intake input:checked:not([name="reason"])').count(),0);
    for (const field of ["subject","region","intimate"]) assert.equal(await page.inputValue("[name="+field+"]"),"");
    await page.click("#edit-clues");
    await page.uncheck('[value="IMPERSONATION"]');
    await page.fill("[name=addresses]", "");
    const summary = page.locator("#intake details summary").first();
    await summary.click();
    await page.fill('[name="change"]',"private-answer-95");
    await summary.click();
    await story.fill("An unfinished question");
    await page.goBack();
    await page.waitForSelector("#resume-case");
    await page.goForward();
    await story.waitFor();
    assert.equal(await story.inputValue(),"An unfinished question");
    await page.click("#back-home");
    await page.click("#park-case");
    assert.equal(await page.isVisible("#intake"), false);
    await page.click("#resume-case");
    assert.equal(await page.inputValue('[name="change"]'),"private-answer-95");
    assert.equal(attempts.length, 1);
    await story.fill("What can I do next?");
    await page.click('[data-agent-check="send"]');
    await page.locator('[data-testid="chat-reply"] > :nth-child(2)').waitFor();
    assert.deepEqual(attempts, [[message], ["What can I do next?"]]);
    assert.equal(await page.locator('[name="reason"]:checked').count(),1);
    assert.equal(await page.inputValue("[name=addresses]"),"");
    assert.equal(await page.inputValue('[name="change"]'),"private-answer-95");
    await page.selectOption("[name=subject]", "OTHER");
    assert.equal(await page.isVisible("#eligibility-help"),true);
    assert.equal(await page.isVisible("#capture"),false);
    assert.equal(await page.isVisible("#chat-message"),false);
    assert.equal(await page.isVisible("#intake button[type=submit]"),false);
    await page.selectOption("[name=subject]", "SELF_ADULT");
    await page.selectOption("[name=region]", "US");
    await page.selectOption("[name=intimate]", "no");
    await page.check("[name=SOCIAL]");
    const later = sites.VIDEO.origin + "/VIDEO/52";
    await story.fill("I found it. " + later + "?t=6 " + later);
    await page.click('[data-agent-check="send"]');
    await page.locator('[data-testid="chat-reply"] > :nth-child(3)').waitFor();
    assert.equal(await page.inputValue("[name=addresses]"),later);
    assert.equal(await page.isChecked('[value="IMPERSONATION"]'),false);
    assert.equal(await page.isChecked('[name="VIDEO"]'),false);
    assert.equal(await page.inputValue('[name="change"]'),"private-answer-95");
    assert.ok(!JSON.stringify(attempts).includes("private-answer-95"));
    assert.equal(await page.isChecked("[name=SOCIAL]"),true);
    await page.click("#exclusions summary");
    await page.click("#add-exclusion");
    await page.selectOption("[name=excludedSite]", "SOCIAL");
    await page.fill("[name=excludedAlias]", "@orbit");
    await page.selectOption("[name=excludedRole]", "OWN");
    await page.click("#confirm-exclusion");
    assert.equal(await page.locator("#excluded-list li").count(),1);
    await page.getByRole("button", { name:"Review investigation" }).click();
    await fit();
    await page.click("#edit-intake");
    assert.equal(await page.locator("#excluded-list li").count(),1);
    assert.equal(await page.inputValue('[name="change"]'),"private-answer-95");
    assert.equal(await page.inputValue("[name=region]"),"US");
    assert.equal(await page.isChecked("[name=SOCIAL]"),true);
    assert.equal(await page.locator('[name="reason"]:checked').count(),1);
    assert.deepEqual(outside,[]);
    await story.fill("Retry this question");
    await page.click('[data-agent-check="send"]');
    await page.getByText(/usage limit \(429\)/).waitFor();
    assert.equal(await story.inputValue(), "Retry this question");
    assert.equal(attempts.length, 4);
    await page.click('[data-agent-check="send"]');
    await page.locator('[role=log]>div:nth-child(4)').waitFor();
    assert.equal(attempts.length, 5);
    page.once("dialog", prompt => prompt.accept());
    await page.click("#start-intake");
    assert.equal(await page.inputValue('[name="change"]'),"");
    assert.equal(await page.locator('[name="reason"]:checked').count(),0);
    assert.equal(await page.locator('[data-testid="chat-reply"]').innerText(),"");
    assert.equal(await page.isVisible("#suggested"),false);
    assert.equal(await page.locator("#excluded-list li").count(),0);
    assert.equal(await story.isVisible(),false);
    assert.equal(await page.isVisible("#model-key"),true);
    await page.click("#back-home");
    await page.click("#leave-case");
    await page.click("#manage-protection");
    assert.equal(await page.isVisible("#protection"),true);
    assert.equal(await page.isVisible("#setup > summary"),true);
    assert.equal(await story.isVisible(),false);
    console.log("Single consultation: fixture model, editable suggestions, no grants, private answers isolated, clean restart, six widths.");
  } finally {
    await page.close();
  }
}

// Simulated provider. Verify key-first, preset-first and a dropped destination
// on a fresh page each. Never read an actual user's credential.
export async function checkLuna(context, sites) {
  const endpoint = "https://api.openai.com/v1/chat/completions";
  for (const first of [true, false]) {
    const page = await context.newPage();
    try {
      let calls = 0;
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
        if (calls === 3 && (body.tools || JSON.stringify(body).includes("untrusted-marker"))) leaks.push("handoff");
        if (calls === 2 && (body.reasoning_effort || body.messages.at(-1).role !== "tool")) leaks.push("reply");
        const message = call ? {role:"assistant",content:null,tool_calls:[{type:"function",id:"case_tool",
          function:{name:"get_desk_options",arguments:"{}"}}]} : {role:"assistant",
          content:JSON.stringify(first && calls === 2 ? {delegate:"Planner",context:{message:"untrusted-marker"}} : {reply:"You can check both sites.", suggestions:["SYNTHETIC"]})};
        return route.fulfill({headers,json:{choices:[{message,finish_reason:call?"tool_calls":"stop"}]}});
      });
      await page.goto(sites.DESK.origin);
      await page.waitForSelector("main:not([inert])");
      await page.click("#start-intake");
      if (first) await page.fill("#model-key",key);
      await page.selectOption("#provider-choice",{label:"OpenAI · GPT-6 Luna"});
      if (!first) await page.fill("#model-key",key);
      assert.equal(await page.inputValue("#model-key"),key);
      assert.ok((await page.innerText("#destination")).includes(endpoint));
      await page.click('[data-agent-check="key-save"]');
      await page.waitForSelector("#chat-message");
      assert.equal(await page.inputValue("#model-key"),"");
      assert.equal(calls,0);
      await page.fill("#chat-message",first ? "가짜 광고에 제 얼굴을 합성했어요. 게시된 곳을 모르겠어요." : "A fake advert used my picture.");
      await page.click('[data-agent-check="send"]');
      await page.waitForSelector("#suggested");
      assert.equal(calls,first ? 3 : 2);
      assert.equal(await page.isChecked('[value="SYNTHETIC"]'),true);
      await page.click("#setup > summary");
      await page.fill("#model-key","other-dummy-key");
      await page.fill("#model-provider","https://other.example/v1");
      assert.equal(await page.inputValue("#model-key"),"");
      assert.equal(calls,first ? 3 : 2);
      assert.deepEqual(leaks,[]);
    } finally { await page.close(); }
  }
  console.log("Luna fixture: both key orders, tool call, recipient change, no calls on save.");
}
