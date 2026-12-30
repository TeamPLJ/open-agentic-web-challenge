import assert from "node:assert/strict";

// Run in a fresh HTTPS desk tab. Success uses the browser's own CORS implementation,
// the emitted modules and both MCP endpoints. Only the local demo site receives
// a report. The test supplies the model answers. Real site windows bind both visitor sessions.
export async function checkFlow(page, sites) {
  const requests = [];
  function observe(request) {
    const { origin, pathname } = new URL(request.url());
    if (request.method() === "OPTIONS" || ![sites.SOCIAL.origin, sites.VIDEO.origin].includes(origin)) return;
    if (pathname.startsWith("/case-report/")) return;
    const body = request.postDataJSON();
    requests.push({ origin, phase: body?.method ?? pathname, params: body?.params });
  }
  page.on("request", observe);
  const definition = sites.VIDEO.origin + "/video.network.json";
  // Reuse the browser response. Node does not inherit Chromium's local host mappings.
  let original, receipt;
  function capture(response) {
    if (response.url() === definition && !original) original = response;
  }
  page.on("response", capture);
  try {
    for (const scenario of ["withdraw", "success", "empty", "unresolved", "missing", "html", "cors"]) {
      requests.length = 0;
      const fault = !["withdraw", "success"].includes(scenario);
      const replace = async route => {
        const headers = { "Access-Control-Allow-Origin": sites.DESK.origin };
        if (scenario === "html") return route.fulfill({headers, contentType:"text/html", body:"<html></html>"});
        if (scenario === "cors") return route.fulfill({headers:{"Access-Control-Allow-Origin":sites.SOCIAL.origin},json:await original.json()});
        let json = {};
        if (scenario === "unresolved") {
          json = await original.json();
          json.tools[0].instructions = "${UNRESOLVED}";
        }
        await route.fulfill({ status: scenario === "missing" ? 404 : 200, headers, json });
      };
      if (fault) await page.route(definition, replace);
      let frame, weave, links;
      try {
        if (scenario === "success") {
          links = await createLinks(page);
          weave = await openSite(page, links, "SOCIAL");
          frame = await openSite(page, links, "VIDEO");
        }
        await page.evaluate(runCase, { sites, scenario, links });
        if (frame) receipt = await frame.verify();
      } finally {
        if (frame) await frame.tab.close();
        if (weave) await weave.tab.close();
        if (links) {
          assert.ok(await page.evaluate(l => l.sessions.has("VIDEO") && l.sessions.has("SOCIAL"), links));
          await page.evaluate(l => l.reset(), links);
          assert.ok(await page.evaluate(l => !l.sessions.has("VIDEO") && !l.sessions.has("SOCIAL"), links));
          await links.dispose();
        }
        if (fault) await page.unroute(definition, replace);
      }
      if (scenario === "withdraw") assert.deepEqual(requests, []);
      else if (fault) {
        assert.deepEqual(requests.map(r => [r.origin, r.phase]), [
          [sites.VIDEO.origin, "/agent-manifest.json"], [sites.VIDEO.origin, "/video.network.json"],
        ], scenario);
      } else {
        for (const [site, service, postId] of [["SOCIAL", "PROFILE", "17"], ["VIDEO", "VIDEO", "51"]]) {
          const calls = requests.filter(r => r.origin === sites[site].origin);
          assert.deepEqual(calls.map(r => r.phase), ["/agent-manifest.json", "/" + site.toLowerCase() + ".network.json",
            "initialize", "notifications/initialized", "tools/list", "tools/call"], site);
          assert.deepEqual(calls.at(-1).params, { name: "get_post_public", arguments: { service, postId },
            ...(service !== "PROFILE" && {_meta:{"teamplj/publicContext":true}}) });
        }
      }
    }
  } finally {
    page.off("response", capture);
    page.off("request", observe);
  }
  console.log("HTTPS reads and one Frame demo report passed. Both windows connected. Only model answers supplied by the test.");
  return receipt;
}

export function createLinks(page) {
  return page.evaluateHandle(async () =>
    (await import("/desk/executor/demo-connections.js")).createDemoConnections());
}
export async function openSite(page, links, site, purpose = "lookup", photo = false) {
  const popup = page.waitForEvent("popup");
  await page.evaluate(({ links, site, purpose, photo }) => links.open(site, purpose, photo),
    { links, site, purpose, photo });
  const tab = await popup;
  await tab.locator('#root[data-page="connect"][data-role="VIEWER"]').waitFor();
  assert.equal(await tab.opener(), page);
  const origin = new URL(tab.url()).origin;
  await page.waitForFunction(({links, site}) => links.state(site) === "connected", {links, site});
  assert.equal(await page.evaluate(({links,site}) => links.sessions.get(site).origin, {links,site}), origin);
  const posts = [], replies = [];
  page.on("request", request => {
    if (request.method() === "POST" && request.url().startsWith(origin+"/case-report/")) posts.push(request);
  });
  page.on("response", response => {
    if (response.request().method() === "POST" && response.url().startsWith(origin+"/case-report/")) replies.push(response);
  });
  return {
    tab,
    async verify() {
      const work = origin + "/case-report/";
      assert.deepEqual(posts.map(request => request.url()), ["preview","preview","number","ready","send"].map(p=>work+p));
      assert.deepEqual(replies.map(response => response.status()), [200, 200, 200, 200, 200]);
      assert.deepEqual(posts[0].postDataJSON(), posts[1].postDataJSON());
      const ticket = await replies[2].json();
      assert.deepEqual(posts[2].postDataJSON(), posts[1].postDataJSON());
      assert.deepEqual(posts[3].postDataJSON(),{requestId:ticket.requestId});
      const body = posts[4].postDataJSON();
      assert.deepEqual(Object.keys(body).sort(), ["category", "formId", "postId", "requestId"]);
      assert.equal(body.postId, "51");
      const receipt = await replies[4].json();
      assert.ok(ticket.requestId && ticket.requestId === body.requestId && receipt.requestId === ticket.requestId);
      assert.ok(receipt.site === "VIDEO" && receipt.receiptId && receipt.code === "PENDING");
      return receipt;
    },
  };
}

async function runCase({ sites, scenario, links }) {
  const peer = links?.reportPeer("VIDEO");
  function check(ok, stage) {
    if (!ok) throw Error("Local flow failed at " + scenario + " / " + stage);
  }
  const { loadDeskNetwork } = await import("/desk/executor/desk-network.js");
  const { startInvestigation } = await import("/desk/investigation/investigation.js");
  const { createPublicLookup } = await import("/desk/executor/public-lookup.js");
  const { checkAddress } = await import("/desk/address/check-address.js");
  const network = await loadDeskNetwork(location.origin);
  check(network.delegate("Intake", "Planner") && !network.delegate("Planner", "SOCIAL"), "internal roles");
  const video = sites.VIDEO;
  check(checkAddress(video.origin + "/PROFILE/17").state === "INVALID", "wrong service");
  const owner = { caseId: "C6", person: "P1" };
  const expires = Date.now() + 60_000;
  const desk = startInvestigation({
    ...owner, type: "NCII", types: ["NCII"], intimate: true, subject: "SELF_ADULT", region: "US",
    addresses: [sites.SOCIAL.origin + "/PROFILE/17", video.origin + "/VIDEO/51"],
    statement: { id: "E", revision: 1, material: "shared", targets: ["VIDEO/51"],
      ageAtCreation: "ADULT", denied: true, private: true },
  }, site => ({ ...owner, site, origin: sites[site].origin, account: "U1", session: "S",
    tab: "T", expires, ...(links ? links.sessions.get(site) : { space: 1 }) }), network);
  check("authorize" in desk, "desk intake");
  let proposals = 0;
  const reads = createPublicLookup(desk, { demoView: links?.demoView, propose: async ({ target }) => {
    proposals++;
    return { action: "get_post_public", args: target };
  } });
  const consent = { lookup: true, scope: "TARGETS" };
  function issue(site) {
    const item = reads.view().clues.find(clue => clue.site === site);
    check(item, "approved clue");
    return reads.request({ site, type: "NCII", clue: item.clue, clueRef: item.clueRef });
  }
  try {
    check(!reads.view().clues.length, "no access before consent");
    check(!reads.approve("VIDEO", video.origin, { ...consent, lookup: false }), "denial");
    for (const origin of [video.host, "https://" + video.host, video.origin.replace("https:", "http:"), sites.SOCIAL.origin]) {
      check(!reads.approve("VIDEO", origin, consent), "wrong authority");
    }
    check(reads.report().used.remote === 0, "no contact before approval");
    if (scenario === "success") {
      check(reads.approve("SOCIAL", sites.SOCIAL.origin, consent), "Weave approval");
      check((await reads.run(issue("SOCIAL"))).state === "MATCH", "profile 17");
    }
    check(reads.approve("VIDEO", video.origin, consent), "Frame approval");
    const ticket = issue("VIDEO");
    if (scenario === "withdraw") reads.withdraw("VIDEO");
    const result = await reads.run(ticket);
    if (scenario !== "success") {
      check(result.state !== "MATCH" && proposals === 0, "refusal before proposal");
      return 0;
    }
    check(result.state === "MATCH" && proposals === 2, "video 51");
    const { draftBook } = await import("/desk/drafting/book.js");
    const { reportFlow } = await import("/desk/write/report-flow.js");
    const { resetOnAbort } = await import("/desk/write/reset-signal.js");
    const { purposeUsage } = await import("/desk/executor/purpose-usage.js");
    const { readPreview } = await import("/desk/drafting/preview.js");
    const { reportChannel } = await import("/desk/drafting/report-channel.js");
    const siteWindow = links.reportPeer;
    const channel = reportChannel(siteWindow);
    const usage = purposeUsage(false, site => site === "VIDEO", 1);
    const flow = reportFlow({ remaining: 2, usage, availableMs: () => 10_000,
      resetSignal: () => resetOnAbort(new AbortController().signal) });
    const book = draftBook(desk, {
      occupied: flow.occupied,
      preview: (where, signal) => reads.reportContext(where.site, signal,
        (stop, life) => readPreview(siteWindow, where, stop, life)),
      refresh: reads.refreshVideo,
      number(view, signal) {
        const action = { site: view.site, purpose: "REPORT", requestId: "", expires,
          valid: () => !signal.aborted && !view.signal.aborted && !peer.closed };
        if (!usage.prepare(action, "session")) return;
        return channel.number(view, signal, () => usage.prepare(action, "number"), 7000);
      },
    });
    check(book.allow("VIDEO"), "report permission");
    const item = () => book.review().list.find(row => row.target === "VIDEO/51");
    const ref = item()?.ref;
    check(ref, "video candidate");
    await book.prepare(ref, true);
    book.edit(ref, "description", "local demo");
    book.edit(ref, "medium", "IMAGE");
    book.edit(ref, "timeRange", "00:12");
    await book.prepare(ref, true);
    const { draft, answerVersion } = item();
    check(draft, "video draft");
    function read() {
      const active = book.approve(ref, draft, answerVersion);
      if (!active) return;
      const { once, binding, body, signal, grantRecord, expiresAt, preview } = active;
      if (!preview.peer || preview.peer.closed || preview.peer !== siteWindow("VIDEO")) return;
      return { approval: { once, binding, body }, signal, grantRecord, expiresAt, preview, space: preview.space };
    }
    check(read()?.approval.binding.origin === video.host, "full origin to host");
    const open = async signal => {
      const current = read();
      return current && channel.open(current.preview, draft.requestId, signal);
    };
    const sent = await flow.submit(read, open);
    check(sent.state === "SENT", "D12 to R09 " + sent.state);
    check((await flow.submit(read, open)).state === "STOP", "no repeat");
    check(flow.attempts().length === 1, "one demo report");
  } finally {
    desk.close();
  }
}
