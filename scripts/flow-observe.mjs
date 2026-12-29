import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Observe the live lookup draw, including draws without a continuation offer.
// The page receives only counters and coverage, never credentials or post data.
export async function observeFlow(page, origin) {
  const path = "/desk/chat/ui/lookup-panel.js";
  const source = readFileSync("dist/local/desk" + path, "utf8");
  const anchor = "const report = reads.progress();";
  assert.equal(source.split(anchor).length, 2, "Expected one lookup render hook");
  const body = source.replace(anchor, anchor + `
    globalThis.flowChecks = {
      busy: running || rerun || report.state === "WAIT", paused: onHold,
      investigated: report.investigated, performed: report.performed.length,
      skipped: report.skipped.length, coverage: structuredClone(report.coverage),
      used: stats.used.remote, remaining: stats.remaining, seconds: stats.used.seconds
    };`);
  await page.route(origin + path, route => {
    const request = route.request();
    if (request.method() !== "GET" || request.url() !== origin + path ||
        request.headers().authorization || request.resourceType() !== "script") return route.fallback();
    return route.fulfill({ contentType: "application/javascript", body });
  });
}

export async function ordinaryView(page) {
  const replies = page.locator('#consultation [role="log"]');
  assert.equal(await replies.count(), 1);
  const text = await replies.evaluate(log => [log.textContent, ...Array.from(log.querySelectorAll("[aria-label],[title]"),
    item => [item.getAttribute("aria-label"), item.title].join(" "))].join("\n"));
  assert.doesNotMatch(text, /Public posts checked:|Local checks (performed|outstanding):|Investigation calls|Remote calls so far:|Active time:|known posts|Face checks still needed:|(?:PROFILE|VIDEO|PHOTO)\/\d+|\b(?:PDQ|SSCD|NCII|SYNTHETIC|IMPERSONATION|UNKNOWN_OUTCOME|PENDING|NO_MATCH|NO_FACE|LIST_ONLY)\b/);
}

export async function settled(page, expected = {}, timeout = 90000) {
  const handle = await page.waitForFunction(want => {
    const checks = globalThis.flowChecks;
    return checks && !checks.busy && Object.entries(want).every(([key, value]) => checks[key] === value) && checks;
  }, expected, { timeout });
  const checks = await handle.jsonValue();
  await handle.dispose();
  await ordinaryView(page);
  return checks;
}
