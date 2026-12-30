import assert from "node:assert/strict";
import test from "node:test";
import { createReadLedger, localLimits } from "../../executor/read-ledger.ts";
import { showAllowance, siteResume } from "./allowance-controls.ts";

test("only connected, explicit clicks can extend a depleted purpose or release an expired site", t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const old = Object.getOwnPropertyDescriptor(globalThis, "document");
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "document", old);
    else Reflect.deleteProperty(globalThis, "document");
  });
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    createElement: () => ({ isConnected: true, textContent: "" }),
  } });
  const items: HTMLElement[] = [];
  const area = { append: (...nodes: HTMLElement[]) => items.push(...nodes) } as unknown as HTMLElement;
  const ledger = createReadLedger(localLimits(), 12);
  let spent = 11;
  const balance = ledger.purposes.submissions(12, () => spent);
  let draws = 0;
  const draw = () => { draws++; };
  const show = () => showAllowance(area, "Report submissions", balance, draw, () => ledger.allows("VIDEO"));
  show();
  assert.equal(items.filter(i => i.onclick).length, 0);
  spent++;
  show();
  const extend = items.at(-1)!;
  assert.match(extend.textContent!, /Allow 12 more report submissions/);
  ledger.limit("VIDEO",now + 15_000);
  extend.onclick!.call(extend, {} as PointerEvent);
  assert.equal(balance.remaining(), 0);
  siteResume(area, ledger.sites, "VIDEO", draw);
  const resume = items.at(-1)!;
  resume.onclick!.call(resume, {} as PointerEvent);
  now = ledger.sites.hold("VIDEO")!.until;
  assert.equal(ledger.allows("VIDEO"), false);
  resume.onclick!.call(resume, {} as PointerEvent);
  assert.equal(ledger.allows("VIDEO"), true);
  assert.equal(balance.remaining(), 0);
  show();
  const fresh = items.at(-1)!;
  fresh.onclick!.call(fresh, {} as PointerEvent);
  fresh.onclick!.call(fresh, {} as PointerEvent);
  assert.equal(balance.remaining(), 12);
  assert.equal(ledger.report().used.remote, 0);
  assert.deepEqual(ledger.purposes.report().entries, []);
  assert.ok(draws > 0);
  ledger.limit("SOCIAL");
  siteResume(area, ledger.sites, "SOCIAL", draw);
  assert.match(items.at(-2)!.textContent!, /No reset time/);
  assert.equal(ledger.allows("SOCIAL"), false);
  const manual = items.at(-1)!;
  manual.onclick!.call(manual, {} as PointerEvent);
  assert.equal(ledger.allows("SOCIAL"), true);
  assert.equal(ledger.report().used.remote,0);
});
