import assert from "node:assert/strict";

// Exercise the shipped entry point. Intercept the provider only. The three
// HTTPS origins, login windows, MCP reads and receipt channels are real.
export async function checkByok(context, sites, clip) {
  const page = await context.newPage();
  const provider = "https://model.example/v1";
  let key = "fixture-key-B11";
  const privateText = "private-canary-629";
  const calls = [], reads = [], windows = [], leaks = [];
  const reports = [], numbers = [];
  const endpoint = provider + "/chat/completions";
  const observe = request => {
    if (request.url() === endpoint) return;
    if (request.url() === sites.VIDEO.origin + "/private/work/report") reports.push(request.postDataJSON());
    if (request.url() === sites.VIDEO.origin + "/private/work/report-number") numbers.push(request.method());
    if (request.headers().authorization || (request.postData() ?? "").includes(key) || request.url().includes(key))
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
    const { messages, model, tools } = request.postDataJSON();
    const raw = JSON.stringify(messages);
    if (request.headers().authorization !== "Bearer " + key || request.headers().cookie ||
        request.headers().referer || model !== "fixture" || [privateText, key, "NCII", "caseId"].some(x => raw.includes(x)))
      leaks.push("model boundary");
    const input = messages.at(-1).content;
    if (input === "Which sites can I check?") {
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
      return handler.fulfill({ headers, json:{choices:[{ message:{content:"Choose `New case` [Weave and Frame]."} }] } });
    }
    const data = input.startsWith("{") ? JSON.parse(input) : {};
    calls.push(data);
    const reply = data.choices ? data.choices[0] : data.allowedRead ? data.allowedRead :
      data.status === "MATCH" ? { delegate: "Normalizer" } :
      calls.length === 1 ? { delegate: "Planner" } : { reply: "Start a new case." };
    const content = data.choices || data.allowedRead ? "```json\n" + JSON.stringify(reply) + "\n```" : JSON.stringify(reply);
    return handler.fulfill({ headers, json: { choices: [{ message: { content } }] } });
  };
  await page.route(endpoint, route);
  try {
    await page.goto(sites.DESK.origin);
    await click("New case");
    await page.fill("#model-provider", provider);
    await page.fill("#model-name", "fixture");
    await page.fill('[data-agent-check="key"]', key);
    await page.click('[data-agent-check="key-save"]');
    await page.getByText("Key held in this tab.", { exact: true }).waitFor();
    assert.equal(calls.length, 0);
    await page.fill('[data-testid="chat-input"]', "How do I start?");
    await page.click('[data-testid="chat-run"]');
    await page.locator('[data-testid="chat-reply"]').getByText("Start a new case.").waitFor();
    assert.equal(calls.length, 2);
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
    await click("Review investigation");
    for (const site of clip ? ["Frame"] : ["Weave", "Frame"]) {
      const popup = page.waitForEvent("popup");
      await click("Connect " + site);
      windows.push(await popup);
      await page.getByText("Withdraw " + site + " permission", { exact: true }).waitFor();
      const optIn = page.locator('[data-prepare-site="' + (site === "Weave" ? "SOCIAL" : "VIDEO") + '"]');
      assert.equal(await optIn.isChecked(), false);
      await optIn.check();
      assert.equal(await optIn.isChecked(), true);
    }
    assert.equal(calls.length, 2);
    assert.deepEqual(reads, []);
    await click("Allow model for this investigation");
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
      assert.deepEqual(leaks,[]);
      const viewer = windows[0];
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
    assert.ok(calls.some(c => c.history?.some(h => h.status === "MATCH")));
    assert.equal(calls.filter(c => c.choices).length, 2);
    assert.equal(calls.filter(c => c.allowedRead).length, 3);
    assert.ok(calls.every(c => !c.status));
    const area = page.locator("#drafts");
    const field = (id, name) => area.locator("form label").filter({ hasText: "VIDEO/" + id + " — " })
      .locator('[name="' + name + '"]');
    const approve = target => area.locator('article[data-target="' + target + '"]')
      .getByRole("button", { name: "Approve and send demo report", exact: true });
    const verify = total => page.locator("#case-report").filter({
      hasText: "Reports: " + total + " sent, " + total + " confirmed, 0 rejected, 0 unknown" }).waitFor();
    assert.equal(await page.locator('[data-prepare-site="SOCIAL"]').isChecked(), true);
    await area.getByText(/Form F1 · NCII/).first().waitFor();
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
    key = "fixture-key-replacement";
    await page.locator("#setup:not([open]) > summary").click();
    await page.fill("#model-key", key);
    await page.click('[data-agent-check="key-save"]');
    await verify(2);
    await click("Allow this provider and continue");
    assert.equal(calls.length, before);
    const completed = page.waitForEvent("popup");
    await click("Reconnect Weave");
    windows.push(await completed);
    await page.getByText("Withdraw Weave permission", { exact: true }).waitFor();
    assert.equal(calls.length, before);
    assert.equal(reads.length, 3);
    const popup = page.waitForEvent("popup");
    await click("Reconnect Frame");
    windows.push(await popup);
    await page.getByText("Withdraw Frame permission", { exact: true }).waitFor();
    assert.equal(calls.length, before);
    assert.equal(await page.locator('[data-prepare-site="VIDEO"]').isChecked(), false);
    await click("Allow model for this investigation");
    await page.getByRole("button", { name: "Allow Frame preparation", exact: true }).waitFor();
    assert.deepEqual(reads.slice(3), [{ service: "VIDEO", postId: "52" }]);
    // One remaining target. Only its authorized read needs a provider call.
    assert.equal(calls.length, before + 1);
    assert.ok(calls[before].allowedRead);
    assert.equal(calls[before].history, undefined);
    assert.doesNotMatch(JSON.stringify(calls[before]), /PROFILE|receipt|\b51\b/);
    await click("Allow Frame preparation");
    await field("52", "medium").selectOption("IMAGE");
    await field("52", "description").fill(privateText);
    await field("52", "timeRange").fill("00:35");
    await click("Check my answers");
    await approve("VIDEO/52").click();
    await verify(3);
    await page.fill('[data-testid="chat-input"]', "Which sites can I check?");
    await page.click('[data-testid="chat-run"]');
    await page.locator('[data-testid="chat-reply"]').getByText("Choose `New case` [Weave and Frame].").waitFor();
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
