import assert from "node:assert/strict";
import { join } from "node:path";

// Only the external conversation is simulated. The search has no URL,
// account clue, copy input, canned match, or preselected post.
export async function checkFaceSearch(browser, sites) {
  const context = await browser.newContext({serviceWorkers:"block"});
  const origins = Object.values(sites).map(row => row.origin);
  const endpoint = "https://api.openai.com/v1/chat/completions";
  const tickets = [], errors = [], sends = [], photos = [], messages = [];
  context.on("page", page => page.on("pageerror", error => errors.push(error.name)));
  await context.route("**/*", route => {
    const req = route.request(), url = new URL(req.url());
    if (origins.includes(url.origin)) {
      if (req.method() === "POST" && /work\/(report|hash|protect)$/.test(url.pathname)) sends.push(url.pathname);
      if (url.pathname === "/compare/ticket" && req.method() === "POST") {
        const {service, postId, quality} = req.postDataJSON();
        tickets.push({site:url.origin,id:service + "/" + postId,quality});
        if (tickets.length % 40 === 0) console.log("Tickets requested",tickets.length);
      }
      if (url.pathname === "/compare/image" && req.method() === "POST") photos.push(url.origin);
      return route.continue();
    }
    if (req.url() === endpoint) {
      const headers = {"access-control-allow-origin":sites.DESK.origin,
        "access-control-allow-headers":"authorization,content-type"};
      if (req.method() === "OPTIONS") return route.fulfill({status:204,headers});
      if (req.headers().authorization === "Bearer fixture-only") {
        messages.push(req.postDataJSON().messages);
        const content = JSON.stringify({reply:"Check both sites with your own photos.",suggestions:["SYNTHETIC"]});
        return route.fulfill({headers,json:{choices:[{message:{role:"assistant",content}}]}});
      }
    }
    errors.push("Unexpected destination");
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const click = name => page.getByRole("button",{name,exact:true}).click();
  const row = page.locator('article[data-target="PHOTO/1080"]');
  try {
    await page.goto(sites.DESK.origin);
    await click("New case");
    await page.selectOption("#provider-choice",{label:"OpenAI · GPT-6 Luna"});
    await page.fill("#model-key","fixture-only");
    await page.click('[data-agent-check="key-save"]');
    await page.fill("#chat-message","My face was pasted into a fake ad. I have no link.");
    await page.click('[data-agent-check="send"]');
    await page.waitForSelector("#suggested");
    for (const [field,value] of Object.entries({subject:"SELF_ADULT",region:"US",intimate:"no"}))
      await page.selectOption("[name="+field+"]",value);
    assert.equal(await page.inputValue("[name=addresses]"),"");
    for (const field of ["SOCIAL","VIDEO","face"]) await page.check("[name="+field+"]");
    assert.equal(await page.isChecked("[name=copy]"), false);
    await click("Review investigation");
    for (const site of ["Weave","Frame"]) {
      await click("Connect " + site);
      await page.getByText("Withdraw "+site+" permission",{exact:true}).waitFor();
    }
    await page.check('[data-prepare-site="SOCIAL"]');
    assert.equal(photos.length,0);
    await page.setInputFiles("#face-photos",[1,2,3].map(i => join(process.env.PLJ_LOCAL_RILEY,"face-"+i+".jpg")));
    await click("I consent to face comparison on connected sites");
    await page.waitForFunction(() =>
      document.querySelector("#drafts [name=postChange]") && !document.querySelector("#site-access .working") ||
      /limited requests|Remote calls so far/.test(document.querySelector("#checks").innerText +
        document.querySelector("#lookup-error").innerText),null,{timeout:210000});
    const checks = await page.innerText("#checks");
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
    assert.equal(Number(counts[1])+Number(counts[2]),137);
    if (Number(counts[2])) {
      assert.equal(Number(checks.match(/comparison inconclusive \((\d+)\)/)?.[1]),Number(counts[2]));
    }
    assert.equal(photos.length,tickets.length);
    assert.ok(tickets.some(t => t.id === "PHOTO/1080" && t.quality === "SMALL"));
    assert.equal(await page.locator("#copy-photo").count(),0);
    for (const [site,count] of [[sites.SOCIAL.origin,103],[sites.VIDEO.origin,34]]) {
      const primary = tickets.filter(t => t.site === site && t.quality === "SMALL");
      const detail = tickets.filter(t => t.site === site && t.quality === "DETAIL");
      assert.equal(primary.length,count);
      assert.equal(new Set(primary.map(t => t.id)).size,count);
      assert.equal(new Set(detail.map(t => t.id)).size,detail.length);
      assert.ok(detail.every(t => primary.some(item => item.id === t.id)));
      console.log(site,count,"posts,",detail.length,"detail checks");
    }
    await row.locator("[name=postChange]").waitFor({timeout:30000});
    assert.equal(await page.locator(".approve-report").count(),0);
    await row.locator("[name=postChange]").fill("My face was added to a product endorsement without my permission.");
    await row.getByRole("button",{name:"Check this post"}).click();
    const approve = row.getByRole("button",{name:"Approve and send demo report",exact:true});
    await approve.waitFor();
    assert.equal(await page.locator(".approve-report").count(),1);
    assert.equal(sends.length,0);
    await approve.click();
    await page.locator("#case-report").filter({hasText:"Reports: 1 sent, 1 confirmed"}).waitFor();
    const report = await page.innerText("#case-report");
    assert.match(report,/PHOTO\/1080/);
    const usage = Number(report.match(/Investigation calls: (\d+)/)?.[1]);
    assert.ok(usage >= photos.length * 2 && usage <= 1000);
    console.log("Investigation calls",usage);
    if (Number(counts[2])) assert.ok(report.includes("Outstanding local checks: " + counts[2] + "."));
    assert.equal(sends.length,1);
    assert.equal(messages.length,1);
    assert.doesNotMatch(JSON.stringify(messages),/1080|product endorsement|data:image/);
    assert.deepEqual(errors,[]);
    console.log("Face-only search passed: 137 posts, one statement, one approval and one simulated receipt. Conversation simulated.");
  } catch (error) {
    for (const id of ["photo-checks","checks","lookup-error","drafts"]) console.log(id,(await page.innerText("#"+id)).slice(0,420));
    console.log("Requests",photos.length,sends.length,messages.length,errors);
    console.log("Detail by site",origins.map(site => tickets.filter(t => t.site === site && t.quality === "DETAIL").length));
    if (await row.count()) console.log((await row.innerText()).slice(0,400));
    throw error;
  } finally { await context.close(); }
}
