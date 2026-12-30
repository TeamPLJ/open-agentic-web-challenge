import { panelFixture, openPanel, reviewPanel } from "./fixture-connect.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

// Supply a panel proposal and simulate the provider. The three
// HTTPS origins, login windows, MCP reads and receipt channels are real.
export async function checkByok(context, sites, clip) {
  const page = await context.newPage();
  const provider = "https://model.example/v1";
  const keys = ["fixture-key-B11", "fixture-key-replacement"];
  let key = keys[0];
  const privateText = "private-canary-629";
  const calls = [], reads = [], windows = [], leaks = [];
  const reports = [], numbers = [], drafts = [];
  const question = "Which sites can I check?";
  const followUp = "For another investigation, " + question;
  const guide = "Weave and Frame are available.";
  let optionsRead = 0;
  let wholeMessages = 0;
  let requests = 0;
  const endpoint = provider + "/chat/completions";
  const observe = request => {
    if (request.url() === endpoint) return;
    if (request.method() === "POST" && request.url() === sites.VIDEO.origin + "/case-report/send")
      reports.push(request.postDataJSON());
    if (request.method() === "POST" && request.url() === sites.VIDEO.origin + "/case-report/number")
      numbers.push(request.method());
    if (request.headers().authorization || [privateText,...keys].some(value =>
        (request.postData() ?? "").includes(value) || request.url().includes(value)) ||
        request.url().startsWith(sites.VIDEO.origin + "/private/work/report"))
      leaks.push(new URL(request.url()).pathname);
    if (request.url().endsWith("/mcp") && request.method() === "POST") {
      const body = request.postDataJSON();
      if (body.method === "tools/call") reads.push(body.params.arguments);
    }
  };
  context.on("request", observe);
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const route = async handler => {
    const request = handler.request();
    const headers = { "access-control-allow-origin": sites.DESK.origin,
      "access-control-allow-headers": "authorization,content-type" };
    if (request.method() === "OPTIONS") return handler.fulfill({ status: 204, headers });
    requests++;
    const { messages, model, tools } = request.postDataJSON();
    const raw = JSON.stringify(messages);
    const input = messages.at(-1).content;
    const data = input.startsWith("{") ? JSON.parse(input) : {};
    if (request.headers().authorization !== "Bearer " + key || request.headers().cookie ||
        request.headers().referer || model !== "fixture" || [privateText, ...keys, "caseId"].some(x => raw.includes(x)))
      leaks.push("model boundary");
    assert.equal(messages[0].role,"system");
    // NCII occurs in static system instructions. Only the approved drafter
    // may receive this category as input, never the underlying answers.
    if (!data.options && JSON.stringify(messages.slice(1)).includes("NCII")) leaks.push("unexpected category");
    const respond = value => handler.fulfill({headers,json:{choices:[{message:{content:JSON.stringify(value)}}]}});
    if (input === followUp || data.current === followUp) {
      assert.equal(tools,undefined);
      assert.doesNotMatch(input,/PROFILE\/17|VIDEO\/5|receipt|history/);
      wholeMessages++;
      return respond(messages[0].content.includes("You are Intake.") ? {delegate:"Planner"} : {kind:"explanation",reply:guide});
    }
    if (input === question && !tools) return respond({kind:"explanation",reply:guide});
    if (input === question) {
      assert.deepEqual(tools.map(t => t.function.name), ["get_desk_options"]);
      return handler.fulfill({ headers, json: { choices: [{ message: { content:null, tool_calls:[
        {id:"opts:1.0", type:"function", function:{name:"get_desk_options", arguments:""}}
      ] } }] } });
    }
    if (messages.at(-1).role === "tool") {
      assert.equal(tools, undefined);
      assert.equal(messages.at(-1).tool_call_id, "opts:1.0");
      assert.equal(messages.at(-2).tool_calls[0].function.arguments, "{}");
      assert.deepEqual(JSON.parse(input).supported.map(site => site.name), ["Weave", "Frame"]);
      assert.doesNotMatch(input, /PROFILE\/17|VIDEO\/5|receipt|history/);
      optionsRead++;
      return respond({delegate:"Planner"});
    }
    if (data.step || data.available) {
      const question = data.step ?? data.available[0];
      const actions = data.step ? data.choices : data.choices[question];
      const update = question === "matches" ? {question,actions,fields:["checked","possible","held"]} :
        {question, actions, reply:"Please confirm."};
      return respond(update);
    }

    if (data.options) {
      assert.ok(["PROFILE","VIDEO"].includes(data.service));
      assert.deepEqual(data,{service:data.service,options:{NCII:data.service==="PROFILE"?"F1":"Y1"},
        confirmedEvidence:["PRIVATE_MATERIAL","SHARING_DENIED"]});
      drafts.push(data.service);
      return respond({category:"NCII",formId:data.options.NCII,request:"Please review this post."});
    }
    calls.push(data);
    // Simulated provider only. The desk must supply observations, never
    // a ready-made partner tool response, permission or private evidence.
    assert.equal(data.allowedRead, undefined);
    let reply;
    if (data.choices) {
      const item = data.choices.find(c => c.clue === "URL" && c.delegate === sites.SOCIAL.origin + "/SOCIAL") ??
        data.choices.find(c => c.clue === "URL" && c.delegate === sites.VIDEO.origin + "/VIDEO");
      reply = item ? { delegate:item.delegate, clue:item.clue, clueRef:item.clueRef } : { reply:"hold" };
    } else if (data.target) {
      assert.deepEqual(Object.keys(data).sort(), ["instructions", "target"]);
      reply = data.instructions.includes("get_post_public") && typeof data.target.postId === "string"
        ? { action:"get_post_public", args:{ service:data.target.service, postId:data.target.postId } } : null;
    } else if (data.status) {
      reply = data.status === "MATCH" && data.count > 0 && data.history.every(row => row.status === "MATCH")
        ? { delegate:"Normalizer" } : { reply:"hold" };
    } else reply = calls.length === 1 ? { delegate: "Planner" } : { reply: "Start a new case." };
    const content = data.choices || data.target ? "```json\n" + JSON.stringify(reply) + "\n```" : JSON.stringify(reply);
    return handler.fulfill({ headers, json: { choices: [{ message: { content } }] } });
  };
  const access = page.locator("#site-access");
  async function connect(site, reconnect = false) {
    const name = (reconnect ? "Reconnect " : "Connect ") + site;
    const [popup] = await Promise.all([page.waitForEvent("popup"),
      access.getByRole("button",{name,exact:true}).click()]);
    windows.push(popup);
    await access.getByText("Withdraw " + site + " permission",{exact:true}).waitFor();
  }
  async function allowDrafts(site) {
    const optIn = access.locator('[data-prepare-site="' + site + '"]');
    assert.equal(await optIn.isChecked(), false);
    // The conversation mirrors this site-specific control. Use the panel's
    // original click handler without granting any other site's permission.
    await optIn.evaluate(control => control.click());
    assert.equal(await optIn.isChecked(), true);
  }
  await page.route(sites.DESK.origin + "/desk/chat/ui/main.js", route =>
    route.fulfill({contentType:"application/javascript",
      body:panelFixture(readFileSync("dist/local/desk/desk/chat/ui/main.js","utf8"),{keepThread:true})}));
  await page.route(endpoint, route);
  try {
    await page.goto(sites.DESK.origin);
    await page.waitForSelector("main:not([inert])");
    if (await page.isVisible("#start-intake")) await page.click("#start-intake");
    await page.selectOption("#provider-choice", "custom");
    await page.fill("#model-provider", provider);
    await page.fill("#model-name", "fixture");
    await page.fill('[data-agent-check="key"]', key);
    assert.equal(await page.isChecked("#provider-consent"),false);
    await page.check("#provider-consent");
    await page.click('[data-agent-check="key-save"]');
    await page.waitForSelector("#chat-message");
    assert.ok((await page.locator("#setup").textContent()).includes("Connected to " + endpoint + " · fixture."));
    assert.equal(await page.locator("#key-status").textContent(),"Key held in this tab.");
    assert.equal(requests, 0);
    await page.fill('[data-testid="chat-input"]', "How do I start?");
    await page.locator("#chat-message").selectText();
    await page.click('[data-testid="chat-run"]');
    await page.locator('[data-testid="chat-reply"]').getByText("Start a new case.").waitFor();
    assert.equal(calls.length, 2);
    const composer = page.locator("#chat-message");
    await composer.fill(question);
    await page.click('[data-testid="chat-run"]');
    await page.locator('[data-testid="chat-reply"]').getByText(guide).waitFor();
    assert.equal(optionsRead,1);
    await openPanel(page, ["NCII"]);
    await page.click("#edit-clues");
    await page.selectOption("[name=subject]", "SELF_ADULT");
    await page.selectOption("[name=region]", "US");
    await page.check("[name=reason][value=NCII]");
    await page.selectOption("[name=intimate]", "yes");
    await page.fill("[name=addresses]", clip ? sites.VIDEO.origin + "/VIDEO/" + clip.postId : [sites.SOCIAL.origin + "/PROFILE/17",
      sites.VIDEO.origin + "/VIDEO/51?t=12", sites.VIDEO.origin + "/VIDEO/52"].join("\n"));
    await page.locator("#intake details").first().evaluate(el => { el.open = true; });
    await page.selectOption("[name=creationStatement]", "ADULT");
    await page.check("[name=denial]");
    for (const site of clip ? ["VIDEO"] : ["SOCIAL", "VIDEO"]) await page.check("#lookup-options [name=" + site + "]");
    await reviewPanel(page);
    assert.equal(calls.length, 2);
    assert.deepEqual(reads, []);
    for (const site of clip ? ["Frame"] : ["Weave", "Frame"]) {
      await connect(site);
      // Each connection starts just its own reads. The second site has no
      // authority to contribute a clue during the first site's search.
      await page.locator("#checks").getByText("Public posts checked: "+(clip || site === "Weave" ? 1 : 3)+".").first().waitFor();
      assert.ok(!drafts.includes(site === "Weave" ? "PROFILE" : "VIDEO"));
      await allowDrafts(site === "Weave" ? "SOCIAL" : "VIDEO");
    }

    if (clip) {
      const area = page.locator("#drafts");
      const target = "VIDEO/" + clip.postId;
      const input = name => area.locator("form label").filter({ hasText:target + " — " }).locator('[name="' + name + '"]');
      const send = area.locator('article[data-target="' + target + '"]').getByRole("button",
        {name:"Approve and send demo report",exact:true});
      await input("medium").selectOption("IMAGE");
      await input("description").fill(privateText);
      await input("timeRange").fill("00:" + clip.duration);
      await click("Check my answers");
      await area.locator('form [name="timeRange"][aria-invalid=true]').waitFor();
      assert.equal(numbers.length + reports.length + await send.count(),0);
      await input("timeRange").fill("00:08");
      await click("Check my answers");
      await send.waitFor();
      assert.equal(numbers.length,1);
      assert.equal(reports.length,0);
      await send.click();
      await page.locator("#case-report").filter({hasText:"Reports: 1 sent, 1 confirmed"}).waitFor();
      assert.deepEqual(reports.map(r=>[r.postId,r.formId]),[[clip.postId,"Y1"]]);
      assert.deepEqual(Object.keys(reports[0]).sort(),["category","formId","postId","requestId"]);
      assert.deepEqual(reads,[{service:"VIDEO",postId:clip.postId}]);
      assert.deepEqual(calls.slice(2).map(c => c.choices?.length ?? c.target ?? c.status), [1, reads[0], "MATCH"]);
      assert.equal(calls.at(-1).count, 1);
      assert.deepEqual(leaks,[]);
      const viewer = await context.newPage();
      windows.push(viewer);
      await viewer.goto(sites.VIDEO.origin + "/");
      await viewer.locator("[data-act=accounts]:visible").first().click();
      await viewer.locator("dialog [data-act=role][data-id=OPERATOR]").click();
      await viewer.locator("#root[data-role=OPERATOR]").waitFor();
      const queue = await viewer.evaluate(async () => (await (await fetch("/private/work/queue")).json()).queue);
      assert.deepEqual(queue.map(row => row.postId),[clip.postId]);
      console.log("PASS newly published",target,"exclusive end rejected, 00:08 approved once, Y1 receipt and queue.");
      return;
    }
    await page.locator("#checks").getByText(/Public posts checked: 3/).first().waitFor();
    assert.deepEqual(reads, [{ service: "PROFILE", postId: "17" },
      { service: "VIDEO", postId: "51" }, { service: "VIDEO", postId: "52" }]);

    assert.deepEqual(calls.filter(c => c.choices).map(c => [c.choices.length, c.history.map(h => h.status)]),
      [[1, []], [2, ["MATCH"]], [1, ["MATCH", "MATCH"]]]);
    assert.deepEqual(calls.filter(c => c.target).map(c => c.target), reads);
    assert.deepEqual(calls.filter(c => c.status), [{ status:"MATCH", count:1, history:[{site:"SOCIAL",status:"MATCH",count:1}] },
      { status:"MATCH", count:3,
      history:["SOCIAL", "VIDEO", "VIDEO"].map(site => ({ site, status:"MATCH", count:1 })) }]);
    const area = page.locator("#drafts");
    const field = (id, name) => area.locator("form label").filter({ hasText: "VIDEO/" + id + " — " })
      .locator('[name="' + name + '"]');
    const approve = target => area.locator('article[data-target="' + target + '"]')
      .getByRole("button", { name: "Approve and send demo report", exact: true });
    const verify = total => page.locator("#case-report").filter({
      hasText: "Reports: " + total + " sent, " + total + " confirmed, 0 rejected, 0 unknown" }).waitFor();
    assert.equal(await page.locator('[data-prepare-site="SOCIAL"]').isChecked(), true);
    await approve("PROFILE/17").waitFor();
    assert.match(await area.locator('article[data-target="PROFILE/17"]').innerText(), /Form ID\s+F1\s+Category\s+NCII/);
    assert.equal(await page.locator('[data-prepare-site="VIDEO"]').isChecked(), true);
    for (const id of ["51", "52"]) {
      await field(id, "medium").selectOption("IMAGE");
      await field(id, "description").fill(privateText);
    }
    await field("51", "timeRange").fill("00:12");
    await click("Check my answers");
    await approve("VIDEO/51").waitFor();
    assert.equal(await approve("VIDEO/52").count(), 0);
    await approve("PROFILE/17").click();
    await verify(1);
    await approve("VIDEO/51").click();
    await verify(2);
    assert.equal(await approve("VIDEO/52").count(), 0);
    // Change the key in the same case. Previous attempts remain authoritative.
    const before = calls.length;
    const prepared = drafts.length;
    key = keys[1];
    await page.locator("#setup:not([open]) > summary").click();
    await page.click("#change-provider");
    await page.fill("#model-key", key);
    assert.equal(await page.isChecked("#provider-consent"),false);
    await page.check("#provider-consent");
    await page.click('[data-agent-check="key-save"]');
    await page.waitForSelector("#chat-message");
    await verify(2);

    assert.equal(calls.length, before);
    await connect("Weave", true);
    assert.equal(calls.length, before);
    assert.equal(reads.length, 3);
    await connect("Frame", true);
    await page.locator("#checks").getByText(/Public posts checked: 1/).first().waitFor();
    assert.deepEqual(reads.slice(3), [{ service: "VIDEO", postId: "52" }]);
    // The replacement gets a fresh plan and one post, then its own result.
    const resumed = calls.slice(before);
    assert.deepEqual(resumed.map(c => c.choices?.length ?? c.target ?? c.status), [1, reads[3], "MATCH"]);
    assert.deepEqual(resumed[0].history, []);
    assert.deepEqual(resumed[2].history, [{ site:"VIDEO", status:"MATCH", count:1 }]);
    assert.doesNotMatch(JSON.stringify(resumed), /PROFILE|receipt|"postId":"51"/);
    assert.equal(drafts.length, prepared);
    await allowDrafts("VIDEO");
    await field("52", "medium").selectOption("IMAGE");
    await field("52", "description").fill(privateText);
    await field("52", "timeRange").fill("00:35");
    await click("Check my answers");
    await approve("VIDEO/52").click();
    await verify(3);
    assert.deepEqual(reports.map(report => report.postId), ["51","52"]);
    // Explicit send shares the whole composer, even if just the last question
    // is selected. The separate private form canary must never be shared.
    await composer.fill(followUp);
    await composer.evaluate((el, length) => el.setSelectionRange(el.value.length - length, el.value.length), question.length);
    await page.click('[data-testid="chat-run"]');
    await page.locator('[data-testid="chat-reply"]').getByText(guide).nth(1).waitFor();
    assert.equal(await composer.inputValue(),"");
    assert.equal(wholeMessages,2);
    await verify(3);
    await click("Withdraw Weave permission");
    await verify(2);
    const partial = await page.locator("#case-report").innerText();
    assert.match(partial, /Only currently verified sites/);
    assert.doesNotMatch(partial, /PROFILE\/17/);
    await area.getByRole("button", { name: "Save case file", exact: true }).waitFor();
    assert.deepEqual(leaks, []);
    assert.equal(reads.length, 4);
    console.log("BYOK fixture passed: published Intake and Planner, MCP 17/51/52, actual responses, 2 then 3 receipts.");
  } catch (error) {
    // Only fixed test assertions. Never log request bodies or key settings.
    console.error("BYOK fixture failed at model call", calls.length, "public read", reads.length);
    throw error;
  } finally {
    context.off("request", observe);
    for (const tab of windows) await tab.close();
    await page.close();
  }
}
