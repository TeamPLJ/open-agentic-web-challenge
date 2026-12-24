import assert from "node:assert/strict";

// Run in a fresh HTTPS desk tab. Success uses the browser's own CORS implementation,
// the emitted modules and the two actual MCP endpoints. Login, model decisions,
// preview and the final report channel are fixtures. No report leaves the page.
export async function checkFlow(page, sites) {
  const requests = [];
  function observe(request) {
    const { origin, pathname } = new URL(request.url());
    if (request.method() === "OPTIONS" || ![sites.SOCIAL.origin, sites.VIDEO.origin].includes(origin)) return;
    const body = request.postDataJSON();
    requests.push({ origin, phase: body?.method ?? pathname, params: body?.params });
  }
  page.on("request", observe);
  const definition = sites.VIDEO.origin + "/video.network.json";
  try {
    for (const scenario of ["withdraw", "success", "empty", "unresolved", "missing"]) {
      requests.length = 0;
      const fault = !["withdraw", "success"].includes(scenario);
      const replace = async route => {
        const headers = { "Access-Control-Allow-Origin": sites.DESK.origin };
        let json = {};
        if (scenario === "unresolved") {
          const original = await route.fetch();
          json = await original.json();
          json.tools[0].instructions = "${UNRESOLVED}";
        }
        await route.fulfill({ status: scenario === "missing" ? 404 : 200, headers, json });
      };
      if (fault) await page.route(definition, replace);
      let result;
      try {
        result = await page.evaluate(runCase, { sites, scenario });
      } finally {
        if (fault) await page.unroute(definition, replace);
      }
      if (scenario === "withdraw") assert.deepEqual(requests, []);
      else if (fault) {
        assert.deepEqual(requests.map(r => [r.origin, r.phase]), [
          [sites.VIDEO.origin, "/agent-manifest.json"], [sites.VIDEO.origin, "/video.network.json"],
        ], scenario);
      } else {
        assert.equal(result, 1, "one video report reached the in-page test channel");
        for (const [site, service, postId] of [["SOCIAL", "PROFILE", "17"], ["VIDEO", "VIDEO", "51"]]) {
          const calls = requests.filter(r => r.origin === sites[site].origin);
          assert.deepEqual(calls.map(r => r.phase), ["/agent-manifest.json", "/" + site.toLowerCase() + ".network.json",
            "initialize", "notifications/initialized", "tools/list", "tools/call"], site);
          assert.deepEqual(calls.at(-1).params, { name: "get_post_public", arguments: { service, postId } });
        }
      }
    }
  } finally {
    page.off("request", observe);
  }
  console.log("HTTPS desk and both MCP reads passed. Login, model, preview and report delivery used local fixtures.");
}

async function runCase({ sites, scenario }) {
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
    space: 1, tab: "T", expires }), network);
  check("authorize" in desk, "desk intake");
  let proposals = 0;
  const reads = createPublicLookup(desk, { propose: async ({ target }) => {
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
    const book = draftBook(desk, {
      async preview(where) {
        return { ...where, previewRef: "/preview/VIDEO/51/" + where.version,
          account: "U1", session: "S", space: 1, signal: new AbortController().signal };
      },
      async refresh() { return false; },
      issue() { return "QV1"; },
    });
    check(book.allow("VIDEO"), "report permission");
    const item = () => book.review().list.find(row => row.target === "VIDEO/51");
    const ref = item()?.ref;
    check(ref, "video candidate");
    await book.prepare(ref);
    book.edit(ref, "description", "local demo");
    book.edit(ref, "medium", "IMAGE");
    book.edit(ref, "timeRange", "00:12");
    await book.prepare(ref);
    const { draft, answerVersion } = item();
    check(draft, "video draft");
    function read() {
      const active = book.approve(ref, draft, answerVersion);
      if (!active) return;
      const { once, binding, body, signal, grantRecord, expiresAt } = active;
      return { approval: { once, binding, body }, signal, grantRecord, expiresAt };
    }
    check(read()?.approval.binding.origin === video.host, "full origin to host");
    const flow = reportFlow({ remaining: 2, usage: purposeUsage(false, () => true, 1),
      availableMs: () => 6000, resetSignal: () => resetOnAbort(new AbortController().signal) });
    const delivered = [];
    const open = async () => async body => {
      delivered.push(body);
      return { site: "VIDEO", requestId: body.requestId, receiptId: "RV1", code: "PENDING", revision: 1 };
    };
    check((await flow.submit(read, open)).state === "SENT", "D12 to R09");
    check((await flow.submit(read, open)).state === "STOP", "no repeat");
    check(delivered[0]?.postId === "51", "only video 51");
    return delivered.length;
  } finally {
    desk.close();
  }
}
