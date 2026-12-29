import assert from "node:assert/strict";
import { join } from "node:path";

// Only the external conversation is simulated. The face-only search has no URL,
// account clue, copy input, canned match, or preselected post.
export async function checkFaceSearch(browser, sites, combined = false) {
  const scan = process.argv.includes("--scan");
  const copy = scan ? process.argv.includes("--both") || !process.argv.includes("--faces") : combined;
  const face = !scan || process.argv.includes("--faces") || process.argv.includes("--both");
  combined = copy && face;
  let extensions = 0;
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
    if (scan) {
      await page.click("#private-entry");
      await page.check("[value=SYNTHETIC]");
    } else {
      await page.selectOption("#provider-choice",{label:"OpenAI · GPT-6 Luna"});
      await page.fill("#model-key","fixture-only");
      await page.click('[data-agent-check="key-save"]');
      await page.fill("#chat-message","My face was pasted into a fake ad. I have no link.");
      await page.click('[data-agent-check="send"]');
      await page.waitForSelector("#suggested");
    }
    for (const [field,value] of Object.entries({subject:"SELF_ADULT",region:"US",intimate:"no"}))
      await page.selectOption("[name="+field+"]",value);
    assert.equal(await page.inputValue("[name=addresses]"),"");
    for (const field of ["SOCIAL","VIDEO"]) await page.check("[name="+field+"]");
    assert.equal(await page.isChecked("[name=copy]"), false);
    if (face) await page.check("[name=face]");
    if (copy) await page.check("[name=copy]");
    await click("Review investigation");
    for (const site of ["Weave","Frame"]) {
      await click("Connect " + site);
      await page.getByText("Withdraw "+site+" permission",{exact:true}).waitFor();
    }
    if (!scan) await page.check('[data-prepare-site="SOCIAL"]');
    assert.equal(photos.length,0);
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
        const more = page.locator("#checks").getByRole("button",{name:"Continue",exact:true});
        if (!await more.count()) return;
        assert.ok(process.argv.includes("--allow-extension"), "Default allowance exhausted. No automatic extension.");
        assert.ok(extensions < 2);
        assert.match(await page.textContent("#checks"), /Continue allows up to 60 more seconds of execution/);
        await more.click();
        extensions++;
        console.log("Approved time extension",extensions);
      }
    }
    if (copy) {
      await page.setInputFiles("#copy-photo",join(process.env.PLJ_LOCAL_RILEY,"original.jpg"));
      await click("Allow copy comparison");
      await finish("copy");
      assert.equal(new Set(tickets.filter(t=>t.quality==="SMALL").map(t=>t.id)).size,137);
      assert.equal(sends.length,0);
    }
    if (face) {
      await page.setInputFiles("#face-photos",[1,2,3].map(i => join(process.env.PLJ_LOCAL_RILEY,"face-"+i+".jpg")));
      await click("I consent to face comparison on connected sites");
      await finish(combined ? "both" : "face");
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
    assert.equal(photos.length,tickets.length);
    assert.ok(tickets.some(t => t.id === "PHOTO/1080" && t.quality === "SMALL"));
    if (!copy) assert.equal(await page.locator("#copy-photo").count(),0);
    for (const [site,count] of [[sites.SOCIAL.origin,103],[sites.VIDEO.origin,34]]) {
      const primary = tickets.filter(t => t.site === site && t.quality === "SMALL");
      const detail = tickets.filter(t => t.site === site && t.quality === "DETAIL");
      assert.equal(primary.length,count * (combined ? 2 : 1));
      for (const t of primary) assert.equal(primary.filter(k=>k.id===t.id).length,combined ? 2 : 1);
      assert.equal(new Set(primary.map(t => t.id)).size,count);
      assert.equal(new Set(detail.map(t => t.id)).size,detail.length);
      assert.ok(detail.every(t => primary.some(item => item.id === t.id)));
      console.log(site,count,"posts,",detail.length,"detail checks");
    }
    if (combined || scan) {
      assert.equal(sends.length,0);
      assert.equal(messages.length,scan ? 0 : 1);
      assert.doesNotMatch(JSON.stringify(messages),/1080|product endorsement|data:image/);
      const usage = Number((await page.textContent("#case-report")).match(/Investigation calls: (\d+)/)?.[1]);
      assert.ok(usage >= photos.length * 2 && usage <= 1000);
      assert.deepEqual(errors,[]);
      console.log("Scan passed", {face,copy,extensions},usage, "calls", photos.length, "images, no reports.");
      return;
    }
    assert.match(coverage,/Possible matches: 6[.]/);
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
    const report = await page.textContent("#case-report");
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
