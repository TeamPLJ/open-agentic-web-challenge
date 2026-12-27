import assert from "node:assert/strict";

async function account(page, action) {
  await page.locator('[data-act=accounts]:visible').click();
  await page.locator("dialog [data-act=" + action + "]").click();
}
async function switchRole(page, role) {
  await page.locator('[data-act=accounts]:visible').click();
  await page.locator('dialog [data-act=role][data-id=' + role + ']').click();
  await page.locator('#root[data-role=' + role + ']').waitFor();
}
async function status(page, id, expected) {
  await account(page, "status");
  const panel = page.locator(".report-status");
  await panel.locator("input").fill(id);
  await panel.locator("button").click();
  await panel.locator("[role=status]").filter({hasText:expected}).waitFor();
  await page.keyboard.press("Escape");
}
async function review(page, action) {
  await switchRole(page, "OPERATOR");
  await account(page, "reports");
  const panel = page.locator(".review-list");
  if (action === "NEED_INFO") {
    await panel.locator("summary").click();
    await panel.locator("input").first().check();
  }
  await panel.locator("button[value=" + action + "]").click();
  await panel.getByText("Report updated.").waitFor();
  await page.keyboard.press("Escape");
  await switchRole(page, "VIEWER");
}

async function report(page, video, issued) {
  return page.evaluate(async ({video, issued}) => {
    const root = "/private/work/";
    const view = await fetch(root + "context");
    if (view.headers.get("x-local-account") !== "U1") throw Error("Viewer required");
    const [service, postId, formId] = video ? ["VIDEO","51","Y1"] : ["PROFILE","17","F1"];
    const post = (await view.json()).posts.find(p => p.service === service && p.postId === postId);
    const tag = issued ? post.reportTag : view.headers.get("etag");
    const send = async (path, body) => {
      const res = await fetch(root + path, {method:"POST", body:JSON.stringify(body),
        headers:{"Content-Type":"application/json","If-Match":tag}});
      if (!res.ok) throw Error(path + " failed");
      return res.json();
    };
    const requestId = issued ? (await send("report-number", {})).requestId : "Q1";
    return send("report", {requestId, postId, formId, category:"NCII"});
  }, {video, issued});
}

// Synthetic report inputs. Transitions, fresh status checks, login and reset use the UI.
export async function checkSpaces(browser, sites) {
  for (const issued of [false, true]) {
    const a = await browser.newContext(), b = await browser.newContext();
    try {
      for (const c of [a,b]) {
        c.setDefaultTimeout(7000);
        await c.route("**/*", route => [sites.SOCIAL.origin,sites.VIDEO.origin].includes(new URL(route.request().url()).origin)
          ? route.continue() : route.abort());
      }
      for (const site of ["VIDEO","SOCIAL"]) {
        const {origin} = sites[site];
        const open = async context => {
          const page = await context.newPage();
          await page.goto(origin);
          await page.locator('#root[data-alias=visitor]').waitFor();
          return page;
        };
        const [first, same, other] = await Promise.all([open(a),open(a),open(b)]);
        const left = await report(first, site === "VIDEO", issued);
        assert.equal(left.code,"PENDING");
        await status(same,left.requestId,left.receiptId);
        await status(other,left.requestId,"No report found");
        const right = await report(other,site === "VIDEO",issued);
        assert.equal(right.code,"PENDING");
        assert.notEqual(left.receiptId,right.receiptId);
        if (issued) {
          assert.notEqual(left.requestId,right.requestId);
          for (const [transition, expected] of [["NEED_INFO","Waiting for details"],["PENDING","In review"],["RESOLVED","Resolved"]]) {
            await review(first,transition);
            await status(first,left.requestId,expected);
            await status(other,right.requestId,"In review");
          }
          // Browser restart drops only the session cookie, before its server expiry.
          const cookies = await a.cookies(origin + "/private/state");
          const login = cookies.find(c => c.expires === -1);
          assert.ok(login);
          await a.clearCookies({name:login.name, domain:login.domain});
          await first.reload();
          await first.locator("[data-act=continue]").click();
          await first.locator('#root[data-alias=visitor]').waitFor();
          await status(first,left.requestId,"Resolved");
          await account(first,"logout");
          await first.locator("[data-act=continue]").click();
          await first.locator('#root[data-alias=visitor]').waitFor();
          await status(first,left.requestId,"Resolved");
        }
        await account(first,"reset");
        await first.locator("[data-act=confirm-reset]").click();
        await first.locator('#root[data-alias=visitor]').waitFor();
        await status(first,left.requestId,"No report found");
        await status(other,right.requestId,right.receiptId);
      }
    } finally { await a.close(); await b.close(); }
  }
  console.log("Visitor isolation, concurrent tabs, moderation, logout, return and reset passed");
}
