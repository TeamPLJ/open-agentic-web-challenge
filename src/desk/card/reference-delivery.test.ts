import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import type { Site } from "../../platform/common.ts";
import { Registry } from "../../platform/registry/store.ts";
import { judgeWriteOutcome } from "../../runtime/outcome/judge-write-outcome.ts";
import { purposeUsage } from "../executor/purpose-usage.ts";
import { referenceDelivery, validDirectReply } from "./reference-delivery.ts";

type Sent = Parameters<typeof referenceDelivery>[0];
type Purpose = Sent["body"]["kind"];
const requestId = "8a54e28a-f102-43f9-8434-6423af36d820";
const hash = { site: "SOCIAL", requestId, receiptId: "RH1", code: "RESOLVED", revision: 1 };
const protect = { ...hash, receiptId: "RP1", registration: "Z1", enabled: true };

function sent(purpose: Purpose, response: unknown, site: Site = "SOCIAL",
    target = purpose === "HASH" ? "H1" : "T1", id = requestId): Sent {
  const requestId = id;
  const attempt = { purpose, site, requestId, account: "U1", caseId: "C1", target };
  const body = { kind: purpose, ref: target, requestId };
  const judge = (response: unknown) => judgeWriteOutcome({ site, requestId, attempt, attempted: true, response });
  const reply = judge(validDirectReply(purpose, response) ? response : null);
  const outcome = "state" in reply && reply.state === "INVALID" ? judge(null) : reply;
  return { attempt, body, space: 1, result: {
    state: "response" in outcome || outcome.state === "REJECTED" ? "SENT" : "UNRESOLVED",
    attempted: true, attempt: { ...attempt }, calls: 1, args: { ...body }, remaining: 0, site, requestId, outcome,
  } };
}

function setup(site: Site = "SOCIAL", reads = 6) {
  const usage = purposeUsage(false, () => true, reads);
  const login = { site, origin: "https://" + site.toLowerCase() + ".example", account: "U1",
    session: "S1", space: 1, tab: "tab", expires: Date.now() + 60000 };
  const sessions = new Map([[site, login]]);
  return { login, sessions, usage, changed() {} };
}

test("only exact initial P15 receipts and explicit zero-storage refusals pass before R10", () => {
  for (const purpose of ["HASH", "PROTECT"] as const) {
    const receipt = purpose === "HASH" ? hash : protect;
    assert.ok(validDirectReply(purpose, receipt));
    for (const code of ["INVALID", "IN_PROGRESS", "CONFLICT", "NOT_FOUND"])
      assert.ok(validDirectReply(purpose, { code, stored: 0 }));
    for (const raw of [
      null, [], undefined, true, { reply: receipt, stored: 1 }, { ...receipt, stored: 0 }, { ...receipt, owner: "U2" },
      purpose === "PROTECT" ? hash : protect, { ...receipt, revision: 2 }, { ...receipt, site: "other" },
      { ...receipt, requestId: "RQ_99" }, { ...receipt, receiptId: "" }, { ...receipt, code: "PENDING" },
      { ...receipt, requestId: "bad number" }, { ...protect, enabled: false }, { ...protect, enabled: 1 },
      { ...protect, registration: "Z" }, { ...protect, registration: "z1" }, { ...hash, enabled: true },
      { code: "INVALID" }, { code: "INVALID", stored: "0" }, { code: "INVALID", stored: 1 },
      { code: "INVALID", stored: 0, site: "SOCIAL" }, { code: "INVALID", stored: 0, requestId },
      { code: "NOT_FOUND", stored: 0, receiptId: undefined }, { error: "CHANGED" }, { code: "UNKNOWN", stored: 0 },
      Object.create(receipt), { ...receipt, [Symbol()]: true }, Object.defineProperty({ ...receipt }, "secret", { value: 1 }),
      { ...receipt, get revision() { return 1; } }, { get code() { throw Error(); }, stored: 0 },
    ]) assert.equal(validDirectReply(purpose, raw), false);
  }
  assert.equal(validDirectReply("HASH", { ...hash, site: "VIDEO" }), false);
  assert.ok(validDirectReply("PROTECT", { ...protect, site: "VIDEO" }));
});

test("P15 → R10 → D13 binds the five demo rows and never treats a replay as current protection", async () => {
  for (const [site, kind, ref] of [
    ["SOCIAL", "HASH", "H1"], ["SOCIAL", "HASH", "H2"], ["SOCIAL", "PROTECT", "T1"],
    ["SOCIAL", "PROTECT", "T2"], ["VIDEO", "PROTECT", "T1"],
  ] as const) {
    const registry = new Registry(site);
    const body = { kind, ref, requestId };
    const initial = registry.submit("U1", body);
    assert.ok("reply" in initial);
    const reply = initial.reply;
    if ("registration" in reply) {
      registry.submit("U1", { kind: "CANCEL", ref: reply.registration, requestId: "cancel" });
      assert.deepEqual(registry.status("U1", requestId), { ...reply, enabled: false });
      assert.deepEqual(registry.submit("U1", body), { reply, stored: 0 });
    }
    const source = sent(kind, reply, site, ref);
    const options = setup(site);
    const delivery = referenceDelivery(source, options);
    const v = delivery.view();
    assert.deepEqual(v.entry, { site, requestId, code: "RESOLVED", receiptId: reply.receiptId, revision: 1 });
    assert.match(v.message, /Demo receipt/);
    assert.doesNotMatch(v.message, /removal|deleted/i);
    if (kind === "HASH") assert.match(v.message, /Fingerprint processed/);
    assert.equal(v.canCheck, false);
    assert.equal(await delivery.check(), false);
    assert.deepEqual(options.usage.report().entries, []);
    if ("registration" in reply) {
      assert.deepEqual(v.protection, { requestId, registration: reply.registration, receiptId: reply.receiptId, enabledAtReceipt: true });
      assert.match(v.message, /unverified/);
      v.protection!.registration = "changed";
      assert.equal(delivery.view().protection?.registration, reply.registration);
    } else assert.equal(v.protection, undefined);
    options.login.account = "U2";
    assert.equal(delivery.view().entry, undefined);
    assert.equal(delivery.view().protection, undefined);
  }
});

test("direct rejections close only their attempt, while 412 and mismatched replies stay unknown", async () => {
  for (const kind of ["HASH", "PROTECT"] as const) {
    for (const code of ["NOT_FOUND", "CONFLICT", "INVALID", "IN_PROGRESS"]) {
      const delivery = referenceDelivery(sent(kind, { code, stored: 0 }), setup());
      assert.deepEqual(delivery.view().entry, { site: "SOCIAL", requestId, code: "REJECTED", rejectCode: code, revision: 0 });
      assert.equal(await delivery.check(), false);
    }
    for (const response of [null, { error: "CHANGED" }, { ...protect, site: "VIDEO" },
      { ...(kind === "HASH" ? hash : protect), requestId: "other" }, kind === "HASH" ? protect : hash]) {
      const v = referenceDelivery(sent(kind, response), setup()).view();
      assert.equal(v.entry?.code, "UNKNOWN_OUTCOME");
      assert.match(v.message, /Do not resend/);
      assert.equal(v.protection, undefined);
    }
  }
});

test("a corrupted ledger cannot provide a receipt or a lookup target", async () => {
  const options = setup();
  for (const damage of [
    (s: Sent) => { s.attempt.target = "T2"; }, (s: Sent) => { s.attempt.account = "U2"; },
    (s: Sent) => { s.attempt.caseId = "C2"; }, (s: Sent) => { s.body.requestId = "other"; },
    (s: Sent) => { s.result!.attempt.purpose = "HASH"; }, (s: Sent) => { s.result!.site = "VIDEO"; },
    (s: Sent) => { s.result!.args = { ...s.body, ref: "T2" }; },
    (s: Sent) => { s.result!.state = "UNRESOLVED"; }, (s: Sent) => { s.result!.outcome = sent("HASH", hash).result!.outcome; },
    (s: Sent) => { Object.assign(s.body, { raw: "private" }); },
  ]) {
    const source = sent("PROTECT", protect);
    damage(source);
    const delivery = referenceDelivery(source, options);
    assert.equal(delivery.view().entry, undefined);
    assert.equal(delivery.view().protection, undefined);
    assert.equal(await delivery.check(), false);
  }
  assert.deepEqual(options.usage.report().entries, []);
});

// Exercise statusChannel with local fixture definitions and an in-memory site port only.
function channel(t: TestContext, answer: () => unknown, reads = 6) {
  const options = setup("SOCIAL", reads);
  const requests: unknown[] = [];
  const openings: unknown[] = [];
  const fetches: string[] = [];
  const network = JSON.parse(readFileSync(new URL("../../platform/social-agent/social.network.json", import.meta.url), "utf8"));
  const origin = options.login.origin;
  network.tools[0].tools[0].url = origin + "/mcp";
  t.mock.method(globalThis, "fetch", async (url: string) => {
    fetches.push(url);
    const reply = (file: unknown) => Object.defineProperty(Response.json(file), "url", { value: url });
    if (url === origin + "/agent-manifest.json")
      return reply({ networks: [{ name: "SOCIAL", front_man: "SocialAgent", hocon: "social.network.json" }] });
    if (url === origin + "/social.network.json") return reply(network);
    throw Error("unexpected address");
  });
  const target = {
    closed: false,
    postMessage(message: { id: string }, destination: string, [port]: MessagePort[]) {
      const { id, ...fields } = message;
      openings.push({ destination, ...fields });
      port.onmessage = ({ data }) => {
        if (data === "close") return port.close();
        const { id: sentId, ...args } = data;
        requests.push(sentId === id ? args : "mismatch");
        port.postMessage({ id, type: "status", value: answer() });
      };
      port.postMessage({ id, type: "ready" });
    },
  };
  return { ...options, target, requests, openings, fetches, peer: () => target as unknown as Window };
}

test("only a manual check opens STATUS, sends one pinned number and spends once despite double clicks", async t => {
  const responses = [protect, hash];
  const options = channel(t, () => responses.shift());
  const source = sent("HASH", null);
  const delivery = referenceDelivery(source, options);
  source.attempt.requestId = "other";
  delivery.view().entry!.requestId = "changed";
  assert.ok(delivery.view().canCheck);
  assert.deepEqual(options.fetches, []);
  assert.deepEqual(options.usage.report().entries, []);
  const first = delivery.check();
  assert.ok(delivery.view().busy);
  assert.equal(await delivery.check(), false);
  assert.equal(await first, false); // wrong purpose
  assert.deepEqual(options.requests, [{ requestId }]);
  assert.deepEqual(options.openings, [{ destination: options.login.origin, type: "report-status", site: "SOCIAL",
    account: "U1", session: "S1", restored: false }]);
  assert.deepEqual(options.usage.report().entries.map(e => e.stage), ["session", "manifest", "definition", "status"]);
  assert.equal(delivery.view().entry?.code, "UNKNOWN_OUTCOME");
  assert.equal(delivery.view().failed, true);
  assert.ok(await delivery.check());
  assert.equal(delivery.view().failed, false);
  assert.deepEqual(delivery.view().entry, hash);
  assert.match(delivery.view().message, /Demo receipt/);
  assert.equal(await delivery.check(), false);
  assert.equal(delivery.view().protection, undefined);

  assert.deepEqual(options.requests, [{ requestId }, { requestId }]);
  assert.equal(options.usage.report().statusReads, 4);
  assert.ok(options.usage.report().entries.every(e => e.purpose === "STATUS"));
});

test("P10 after a lost PROTECT response never populates enabledAtReceipt or current coverage", async t => {
  const registry = new Registry("SOCIAL");
  const ids = ["QP1", "QP2"];
  const options = channel(t, () => registry.status("U1", ids.shift()!));
  for (const [ref, id, enabled] of [["T1", "QP1", false], ["T2", "QP2", true]] as const) {
    const saved = registry.submit("U1", { kind: "PROTECT", ref, requestId: id });
    assert.ok("reply" in saved && "registration" in saved.reply);
    const { registration, receiptId } = saved.reply;
    if (!enabled) registry.submit("U1", { kind: "CANCEL", ref: registration, requestId: "QC1" });
    assert.deepEqual(registry.status("U1", id), { ...saved.reply, enabled });
    assert.deepEqual(registry.status("U2", id), { code: "NOT_FOUND" });
    const protection = referenceDelivery(sent("PROTECT", null, "SOCIAL", ref, id), options);
    assert.ok(await protection.check());
    const v = protection.view();
    assert.deepEqual(v.protection, { requestId: id, receiptId, registration });
    assert.deepEqual(v.entry, { ...hash, requestId: id, receiptId });
    assert.match(v.message, /Demo receipt/);
    assert.match(v.message, /unverified/);
    assert.equal(v.canCheck, false);
  }
  assert.deepEqual(options.requests, [{ requestId: "QP1" }, { requestId: "QP2" }]);
});

test("a lost response and two NOT_FOUND replies preserve the hold and consume only the single manual recheck", async t => {
  const options = channel(t, () => ({ code: "NOT_FOUND" }));
  const delivery = referenceDelivery(sent("PROTECT", null), options);
  assert.ok(await delivery.check());
  assert.ok(delivery.view().canCheck);
  assert.match(delivery.view().message, /Do not resend/);
  options.login.account = "U2";
  assert.equal(await delivery.check(), false);
  options.login.account = "U1";
  options.login.session = "S2";
  assert.ok(await delivery.check());
  assert.equal(delivery.view().canCheck, false);
  assert.equal(await delivery.check(), false);
  assert.equal(delivery.view().entry?.code, "UNKNOWN_OUTCOME");
  assert.deepEqual(options.requests, [{ requestId }, { requestId }]);
  assert.ok(options.usage.statusState("SOCIAL", requestId).rechecked);
});

test("missing space, stale login, detached site or depleted quota cannot open a lookup", async t => {
  const options = channel(t, () => hash);
  const good = { ...options.login };
  for (const change of [{ account: "U2" }, { site: "VIDEO" }, { origin: "https://video.example" },
    { space: 2 }, { expires: Date.now() }, { tab: "" }, { session: "" }]) {
    Object.assign(options.login, good, change);
    const delivery = referenceDelivery(sent("HASH", null), options);
    assert.equal(delivery.view().canCheck, false);
    assert.equal(await delivery.check(), false);
  }
  Object.assign(options.login, good);
  assert.equal(await referenceDelivery({ ...sent("HASH", null), space: undefined }, options).check(), false);
  for (const usage of [purposeUsage(false, () => true, 0), purposeUsage(true, () => true, 1)])
    assert.equal(await referenceDelivery(sent("HASH", null), { ...options, usage }).check(), false);
  options.target.closed = true;
  assert.equal(await referenceDelivery(sent("HASH", null), options).check(), false);
  assert.deepEqual(options.fetches, []);
  assert.deepEqual(options.usage.report().entries, []);
});

test("stop or a session, tab or account switch during dispatch discards late replies without refund", async t => {
  let interrupt: () => void;
  const options = channel(t, () => { interrupt(); return protect; });
  const good = { ...options.login };
  for (const change of [undefined, { account: "U2" }, { session: "S2" }, { tab: "new" }, { space: 2 }]) {
    const delivery = referenceDelivery(sent("PROTECT", null), options);
    interrupt = change ? () => Object.assign(options.login, change) : delivery.stop;
    assert.equal(await delivery.check(), false);
    Object.assign(options.login, good);
    assert.equal(delivery.view().busy, false);
    assert.equal(delivery.view().entry?.code, "UNKNOWN_OUTCOME");
    assert.equal(delivery.view().protection, undefined);
    assert.match(delivery.view().message, /Do not resend/);
  }
  assert.equal(options.usage.report().statusReads, 1);
  assert.equal(options.requests.length, 5);
});
