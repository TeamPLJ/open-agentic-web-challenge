import assert from "node:assert/strict";
import { test } from "node:test";
import type { Entry } from "../../card/entry.ts";
import { reportReply } from "../../card/report-delivery.ts";
import { siteOrigin } from "../../executor/public-lookup.ts";
import { purposeUsage } from "../../executor/purpose-usage.ts";
import { followupText, reportRows } from "./status-panel.ts";

const pair = { site: "VIDEO", requestId: "QV1" } as const;
const receipt: Entry = { ...pair, revision: 1, code: "PENDING", receiptId: "RV1" };
const body = { requestId: "QV1", postId: "51", category: "NCII", formId: "Y1" };
const attempt = { caseId: "C6", account: "U1", ...pair, target: "VIDEO/51", purpose: "REPORT" };

test("status guidance follows the verified decision without implying removal or a new submission", () => {
  assert.match(followupText(pair, receipt)!, /No new submission/);
  const decision = (code: Entry["code"]) => followupText(pair, { ...receipt, revision: 2, code });
  assert.match(decision("RESOLVED")!, /verify whether it is still public/);
  assert.match(decision("NO_ACTION")!, /took no action/);
  assert.match(decision("DECLINED")!, /No reason was supplied/);
  assert.equal(followupText(pair, { ...receipt, receiptId: undefined }), undefined);
  assert.equal(followupText(pair, { ...receipt, requestId: "QV2" }), undefined);
});

test("a newly requested field is only named for the original target, restored files have no answers", () => {
  const reply = { ...receipt, revision: 2, code: "NEED_INFO", service: "VIDEO", postId: "51", missing: ["timeRange"] };
  const { entry } = reportReply(pair, { entry: receipt }, reply, body)!;
  assert.match(followupText(pair, entry, "VIDEO/51")!, /scene time for VIDEO\/51/);
  assert.match(followupText(pair, entry)!, /VIDEO\/51.*no answers/);
  assert.equal(followupText(pair, entry, "VIDEO/52"), undefined);
});

test("save preview counts inaccessible numbers without disclosing them or offering a stale download", t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "document", original);
    else Reflect.deleteProperty(globalThis, "document");
  });
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    createElement: () => ({ isConnected: true, textContent: "" }),
  } });
  const login = { site: pair.site, account: "U1", session: "s", origin: siteOrigin(pair.site),
    tab: "t", space: 1, expires: Date.now() + 60000 };
  const sessions = new Map([[pair.site, login]]);
  let changed = 0;
  const rows = reportRows({ sessions, restored: false, usage: purposeUsage(false, () => true, 2),
    changed: () => { changed++; } });
  const hiddenId = "QV2";
  const items: HTMLElement[] = [];
  const area = { append: (...nodes: HTMLElement[]) => items.push(...nodes) } as unknown as HTMLElement;
  const draw = () => {
    items.length = 0;
    rows.save(area, [{ attempt, body, space: 1 },
      { attempt: { ...attempt, requestId: hiddenId }, body: { ...body, requestId: hiddenId }, space: 2 }]);
    return items.map(item => item.textContent).join(" ");
  };
  const preview = draw();
  assert.match(preview, /Not included · 1/);
  assert.match(preview, /Report numbers in this file · 1/);
  assert.ok(!preview.includes(hiddenId));
  const save = items.find(item => item.onclick)!;
  sessions.clear();
  save.onclick!.call(save, {} as PointerEvent);
  assert.equal(changed, 1);
  assert.match(draw(), /Not included · 2/);
  assert.ok(!items.some(item => item.onclick));
  assert.ok(!draw().includes(pair.requestId));
});
