import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { Site } from "../../platform/common.ts";
import { Library, type Session } from "../../platform/fixtures/catalog.ts";
import { Inbox } from "../../platform/inbox/store.ts";
import { checkEligibility, type Eligible } from "../eligibility/check-eligibility.ts";
import { siteOrigin } from "../executor/public-lookup.ts";
import { purposeUsage } from "../executor/purpose-usage.ts";
import type { StatusLogin } from "../restore/status-channel.ts";
import type { Proof, Purpose, Row, Scope } from "./material.ts";
import { referenceFlow, supports, type Choice, type Device, type Draft } from "./reference-flow.ts";
import { resetOnAbort } from "./reset-signal.ts";
import type { WriteResult } from "./send-write.ts";

const hash: Choice = { site: "SOCIAL", purpose: "HASH", reason: "NCII" };
const protect: Choice = { site: "SOCIAL", purpose: "PROTECT", reason: "IMPERSONATION" };
const stopped = { state: "STOP", attempted: false, calls: 0 };

// Only the test device supplies K01/K02 metadata. Its binding comes from the
// selected site row before the desk issues a number or shows an approval.
function proofFor(scope: Scope, row: Row): Proof {
  const { caseId, site, grant, purpose, answerVersion, context: { account, session, tag } } = scope;
  const module = purpose === "HASH" ? "HASH" : "FACE";
  const modelVersion = module + "-test";
  const loader: Proof["loader"] = { module, modelVersion, ready: true };
  const common = {
    binding: { caseId, site, account, session, grant: grant.grant, answerVersion, tag, row },
    result: { ref: row.ref, purpose, released: true }, allowed: true, consented: true,
    loader, modelVersion, revision: 1, expiresAt: row.expiresAt,
  };
  if (purpose === "HASH") return { ...common, source: "COPY", evaluation: { ...loader, copyValidation: true } };
  const recordIds = ["A", "B"];
  return { ...common, source: "SELF", evaluation: { ...loader }, screenConsent: true,
    records: recordIds.map(record_id => ({ record_id, faces: 1, accepted: true, original_destroyed: true })),
    template: { from_records: 2, recordIds } };
}

type Call = { site: Site; purpose: Purpose; body: Draft["body"]; result: ReturnType<Inbox["submitReference"]> };
type Options = {
  remaining?: number;
  availableMs?: () => number;
  types?: Eligible["types"];
  noDevice?: boolean;
  peer?: () => Window | null;
  delay?: () => Promise<void>;
  prepare?: (proof: Proof) => void;
  beforeStore?: (box: Inbox) => void;
  afterStore?: (purpose: Purpose) => "lost" | void;
};

function setup(t: TestContext, options: Options = {}) {
  const types = options.types ?? ["NCII", "SYNTHETIC", "IMPERSONATION"];
  const eligible = checkEligibility({ caseId: "C6", type: types[0], types, intimate: null,
    subject: "SELF_ADULT", region: "US" });
  assert.ok("types" in eligible);
  const original = structuredClone(eligible);
  const sessions = new Map<Site, StatusLogin>();
  const viewers: Record<Site, Session> = { SOCIAL: { identity: "VIEWER", epoch: 1 }, VIDEO: { identity: "VIEWER", epoch: 1 } };
  const inbox = { SOCIAL: new Inbox(new Library("SOCIAL")), VIDEO: new Inbox(new Library("VIDEO")) };
  for (const site of ["SOCIAL", "VIDEO"] as const) {
    sessions.set(site, { site, origin: siteOrigin(site), account: "U1", tab: "tab-" + site,
      session: "login-" + site, space: 1, expires: Date.now() + 900_000 });
  }
  const proofs = new Map<string, Proof>();
  const scopes: Scope[] = [];
  const device: Device = {
    async prepare(scope, row) {
      scopes.push(scope);
      const proof = proofFor(scope, row);
      options.prepare?.(proof);
      if (options.delay) await options.delay();
      proofs.set(scope.grant.grant, proof);
    },
    current: grant => proofs.get(grant),
    destroy: grant => { proofs.delete(grant); },
  };
  let reset = new AbortController();
  /** A RESET as the app sees it: the connection in use ends and the next one has its own signal (#109). */
  function reconnect() {
    reset.abort();
    reset = new AbortController();
  }
  const usage = purposeUsage(false, () => true, 0);
  const calls: Call[] = [];
  let issued = 0;
  const flow = referenceFlow(eligible, {
    sessions, peer: options.peer, device: options.noDevice ? undefined : device,
    remaining: options.remaining ?? 8, usage,
    availableMs: options.availableMs ?? (() => 900_000), resetSignal: () => resetOnAbort(reset.signal),
    number: () => "Q" + ++issued,
    async open(login, site, purpose) {
      const box = inbox[site], viewer = viewers[site];
      const context = box.referenceContext(viewer, purpose);
      if (!context) return;
      const { tag, view } = context;
      return {
        context: { ...view, tag, session: login.session },
        close() {},
        async send(body) {
          const edition = box.referenceEdition(viewer, purpose, tag);
          if (edition === null) throw Error("unrecognized site tag");
          options.beforeStore?.(box);
          const result = box.submitReference(viewer, purpose, body, edition);
          calls.push({ site, purpose, body: structuredClone(body), result });
          if (options.afterStore?.(purpose) === "lost") return null;
          return "reply" in result ? result.reply : result;
        },
      };
    },
  });
  t.after(() => {
    flow.close();
    for (const box of Object.values(inbox)) {
      assert.equal(box.size, 0);
      box.dispose();
    }
    assert.deepEqual(eligible, original);
    assert.equal(proofs.size, 0);
  });

  async function prepare(choice: Choice) {
    const draft = await flow[choice.purpose].prepare(choice, true);
    assert.ok(draft);
    return draft;
  }
  function counts(numbers: number, ...expected: Purpose[]) {
    assert.equal(issued, numbers);
    const { entries } = usage.report();
    assert.equal(entries.filter(e => e.stage === "number").length, numbers);
    assert.deepEqual(entries.filter(e => e.stage === "submission").map(e => e.purpose).sort(), [...expected].sort());
    assert.deepEqual(calls.map(c => c.purpose).sort(), [...expected].sort());
    assert.deepEqual(flow.attempts().map(e => e.body), calls.map(c => c.body));
  }
  function accepted(draft: Draft, result: WriteResult) {
    const { kind, ref, requestId } = draft.body;
    const call = calls.find(c => c.body.requestId === requestId);
    assert.ok(call && "reply" in call.result);
    assert.equal(call.site, draft.binding.site);
    assert.equal(call.purpose, kind);
    assert.deepEqual(call.body, { kind, ref, requestId });
    assert.equal(call.result.stored, 1);
    const { reply } = call.result;
    const receipt = { site: call.site, requestId, receiptId: reply.receiptId, code: "RESOLVED", revision: 1 };
    assert.match(reply.receiptId, /^R[A-Za-z0-9_-]+$/);
    if (kind === "PROTECT") {
      assert.ok("registration" in reply);
      assert.match(reply.registration, /^Z[A-Z0-9]{1,32}$/);
      assert.deepEqual(reply, { ...receipt, registration: reply.registration, enabled: true });
    } else assert.deepEqual(reply, receipt);
    assert.equal(result.state, "SENT");
    assert.equal(result.calls, 1);
    assert.deepEqual(result.outcome, { response: reply });
    assert.deepEqual(result.attempt, { site: call.site, caseId: "C6", account: "U1", purpose: kind, target: ref, requestId });
    assert.deepEqual(flow.attempts().find(e => e.attempt.requestId === requestId)?.result, result);
  }
  return { flow, sessions, inbox, reset, reconnect, proofs, scopes, prepare, counts, accepted, calls, usage };
}

const rows: [Choice, string][] = [
  [hash, "H1"], [{ ...hash, reason: "SYNTHETIC" }, "H2"],
  [{ ...protect, reason: "SYNTHETIC" }, "T1"], [protect, "T2"],
  [{ site: "VIDEO", purpose: "PROTECT", reason: "SYNTHETIC" }, "T1"],
];
for (const [choice, ref] of rows) {
  const { site, reason, purpose } = choice;
  test(`${site} ${purpose} ${ref} without lookup or reports sends only the selected reference`, async t => {
    const { flow, prepare, scopes, counts, accepted, usage } = setup(t);
    assert.equal(supports(choice), true);
    const draft = await prepare(choice);
    counts(1);
    assert.equal(scopes.length, 1);
    const { grant, answerVersion } = scopes[0];
    assert.deepEqual(grant.purposes, [purpose]);
    assert.deepEqual(grant.sites, [site]);
    assert.deepEqual(grant.requestIds, []);
    assert.deepEqual(draft.binding, { caseId: "C6", account: "U1", site, reason, purpose,
      origin: new URL(siteOrigin(site)).host, session: "login-" + site, grant: grant.grant,
      target: ref, version: 1, answerVersion, action: purpose === "HASH" ? "submit_hash" : "protect" });
    assert.deepEqual(draft.body, { kind: purpose, ref, requestId: "Q1" });
    accepted(draft, await flow[purpose].approve(structuredClone(draft)));
    counts(1, purpose);
    assert.ok(usage.report().entries.every(e => e.purpose === purpose && e.site === site));
  });
}

test("both declined, unsupported site and crossed purposes never start device preparation", async t => {
  const { flow, scopes, counts, usage } = setup(t);
  assert.equal(await flow.HASH.prepare(hash, false), undefined);
  assert.equal(await flow.PROTECT.prepare(protect, false), undefined);
  assert.equal(await flow.HASH.prepare({ ...hash, site: "VIDEO" }, true), undefined);
  assert.equal(await flow.PROTECT.prepare({ ...protect, site: "VIDEO" }, true), undefined);
  assert.equal(await flow.PROTECT.prepare(hash, true), undefined);
  assert.deepEqual(scopes, []);
  assert.deepEqual(usage.report().entries, []);
  counts(0);
});

test("a supported reason missing from D02 cannot issue a number", async t => {
  const { flow, counts, scopes } = setup(t, { types: ["NCII"] });
  assert.equal(await flow.PROTECT.prepare(protect, true), undefined);
  assert.deepEqual(scopes, []);
  counts(0);
});

test("no device cannot turn the demo catalog into a proof", async t => {
  const { flow, counts } = setup(t, { noDevice: true });
  assert.equal(await flow.HASH.prepare(hash, true), undefined);
  assert.equal(await flow.PROTECT.prepare(protect, true), undefined);
  counts(0);
});

for (const [selected, other] of [[hash, protect], [protect, hash]] as const) {
  for (const mode of ["decline", "failed preparation", "unapproved"] as const) {
    test(`${other.purpose} ${mode} leaves ${selected.purpose} independently approvable`, async t => {
      const { flow, prepare, counts, accepted, scopes } = setup(t, {
        prepare(proof) {
          if (mode === "failed preparation" && proof.result.purpose === other.purpose) proof.evaluation.ready = false;
        },
      });
      const draft = await prepare(selected);
      const held = await flow[other.purpose].prepare(other, mode !== "decline");
      assert.equal(!!held, mode === "unapproved");
      assert.equal(scopes.length, mode === "decline" ? 1 : 2);
      accepted(draft, await flow[selected.purpose].approve(draft));
      counts(held ? 2 : 1, selected.purpose);
    });
  }
}

test("two distinct grants and approvals, concurrent clicks and later repeats debit once per purpose", async t => {
  const { flow, prepare, counts, accepted } = setup(t);
  const [h, p] = await Promise.all([prepare(hash), prepare(protect)]);
  assert.notEqual(h.binding.grant, p.binding.grant);
  assert.notEqual(h.body.requestId, p.body.requestId);
  counts(2);
  const [first, second, duplicateH, duplicateP] = await Promise.all([
    flow.HASH.approve(h), flow.PROTECT.approve(p), flow.HASH.approve(h), flow.PROTECT.approve(p),
  ]);
  accepted(h, first);
  accepted(p, second);
  assert.deepEqual(duplicateH, stopped);
  assert.deepEqual(duplicateP, stopped);
  assert.deepEqual(await flow.HASH.approve(h), stopped);
  assert.deepEqual(await flow.PROTECT.approve(p), stopped);
  counts(2, "HASH", "PROTECT");
});

for (const choice of [hash, protect]) {
  const { purpose } = choice;
  test(`${purpose} HOLD with released=true cannot issue a number`, async t => {
    const { flow, counts, scopes } = setup(t, {
      prepare(proof) { Object.assign(proof.result, { state: "HOLD" }); },
    });
    assert.equal(await flow[purpose].prepare(choice, true), undefined);
    assert.equal(scopes.length, 1);
    counts(0);
  });

  test(`${purpose} missing original, changed revision or consent withdrawn during final refresh`, async t => {
    const { flow, prepare, counts, proofs } = setup(t);
    const slot = flow[purpose];
    const missing = await prepare(choice);
    assert.ok(proofs.delete(missing.binding.grant));
    assert.deepEqual(await slot.approve(missing), stopped);
    const replaced = await prepare(choice);
    proofs.get(replaced.binding.grant)!.revision++;
    assert.deepEqual(await slot.approve(replaced), stopped);
    const current = await prepare(choice);
    const pending = slot.approve(current);
    proofs.get(current.binding.grant)!.consented = false;
    assert.deepEqual(await pending, stopped);
    counts(3);
  });

  test(`${purpose} changing the reason in both the approval and device row cannot rebind the original`, async t => {
    const { flow, prepare, counts, proofs } = setup(t);
    const draft = await prepare(choice);
    const proof = proofs.get(draft.binding.grant)!;
    proof.binding.row.reason = draft.binding.reason = "SYNTHETIC";
    assert.deepEqual(await flow[purpose].approve(draft), stopped);
    counts(1);
  });

  test(`${purpose} a changed approval is consumed without sending, even if the original returns`, async t => {
    const { flow, prepare, counts } = setup(t);
    const slot = flow[purpose];
    const changes: ((d: Draft) => void)[] = [
      d => d.binding.reason = "SYNTHETIC", d => d.binding.account = "U2",
      d => d.binding.site = "VIDEO", d => d.binding.answerVersion++, d => d.binding.version++,
      d => d.body.requestId = "Q999", d => d.body.ref = purpose === "HASH" ? "H2" : "T1",
      d => Object.assign(d.body, { caseId: "C6" }),
    ];
    for (const change of changes) {
      const original = await prepare(choice);
      const altered = structuredClone(original);
      change(altered);
      assert.deepEqual(await slot.approve(altered), stopped, String(change));
      assert.deepEqual(await slot.approve(original), stopped);
    }
    counts(changes.length);
  });
}

test("approval must match the visible body even when its JSON representation differs", async t => {
  const { flow, prepare, counts, calls } = setup(t);
  const original = await prepare(protect);
  const altered = structuredClone(original);
  Object.assign(altered.body, { ref: "T1", toJSON: () => original.body });
  const result = await flow.PROTECT.approve(altered);
  assert.deepEqual(calls.map(c => ({ body: c.body, stored: c.result.stored })), []);
  counts(1);
  assert.deepEqual(result, stopped);
});

test("replacement during device preparation stops before number issuance", async t => {
  let changed = false;
  const { flow, inbox, counts } = setup(t, {
    prepare() { changed = inbox.SOCIAL.replaceReference("U1", "PROTECT", "T2", 1, "IMPERSONATION", "T3"); },
  });
  assert.equal(await flow.PROTECT.prepare(protect, true), undefined);
  assert.ok(changed);
  counts(0);
});

test("a case deadline caps the device even if a background tab delays its expiry timer", async t => {
  let now = Date.parse("2026-12-24T00:00:00Z");
  t.mock.method(Date, "now", () => now);
  const { flow, prepare, counts } = setup(t, { availableMs: () => 8000 });
  const draft = await prepare(protect);
  assert.equal(draft.expiresAt, now + 8000);
  now += 8000;
  assert.deepEqual(await flow.PROTECT.approve(draft), stopped);
  counts(1);
});

test("the device deadline during preparation and the site deadline at approval are exclusive", async t => {
  let now = Date.parse("2026-12-24T00:00:00Z");
  t.mock.method(Date, "now", () => now);
  const { flow, prepare, counts } = setup(t, {
    prepare(proof) {
      if (proof.result.purpose === "HASH") proof.expiresAt = new Date(now).toISOString();
      else proof.expiresAt = new Date(now + 800_000).toISOString();
    },
  });
  assert.equal(await flow.HASH.prepare(hash, true), undefined);
  counts(0);
  const draft = await prepare(protect);
  assert.equal(draft.expiresAt, now + 600_000);
  now = draft.expiresAt;
  assert.deepEqual(await flow.PROTECT.approve(draft), stopped);
  counts(1);
});

test("site replacement invalidates the old tag before reserve and the new row needs a new approval", async t => {
  const { flow, prepare, inbox, counts, accepted } = setup(t);
  const old = await prepare(hash);
  assert.equal(inbox.SOCIAL.replaceReference("U1", "HASH", "H1", 1, "NCII", "H3"), true);
  assert.deepEqual(await flow.HASH.approve(old), stopped);
  counts(1);
  const next = await prepare(hash);
  assert.equal(next.body.ref, "H3");
  assert.ok(next.binding.version > old.binding.version);
  assert.ok(next.binding.answerVersion > old.binding.answerVersion);
  accepted(next, await flow.HASH.approve(next));
  counts(2, "HASH");
});

test("restoring the first reason after replacement never restores its approval", async t => {
  const { flow, prepare, counts } = setup(t);
  const first = await prepare(protect);
  await prepare({ ...protect, reason: "SYNTHETIC" });
  const restored = await prepare(protect);
  assert.equal(restored.body.ref, first.body.ref);
  assert.ok(restored.binding.version > first.binding.version);
  assert.ok(restored.binding.answerVersion > first.binding.answerVersion);
  assert.deepEqual(await flow.PROTECT.approve(first), stopped);
  counts(3);
});

test("withdrawal before reserve discards only that original, even with approval in flight", async t => {
  const { flow, prepare, counts, proofs, accepted } = setup(t);
  const h = await prepare(hash), p = await prepare(protect);
  const pending = flow.HASH.approve(h);
  flow.HASH.withdraw();
  assert.equal(proofs.has(h.binding.grant), false);
  assert.deepEqual(await pending, stopped);
  assert.deepEqual(await flow.HASH.approve(h), stopped);
  accepted(p, await flow.PROTECT.approve(p));
  counts(2, "PROTECT");
});

test("login change while awaiting the final context prevents reservation", async t => {
  const { flow, sessions, prepare, counts } = setup(t);
  const draft = await prepare(protect);
  const pending = flow.PROTECT.approve(draft);
  sessions.get("SOCIAL")!.session = "new-login";
  assert.deepEqual(await pending, stopped);
  counts(1);
});

test("connection RESET before reserve retires both approvals and destroys both proofs", async t => {
  const { flow, prepare, reset, proofs, counts } = setup(t);
  const h = await prepare(hash), p = await prepare(protect);
  const pending = flow.PROTECT.approve(p);
  reset.abort();
  assert.deepEqual(await pending, stopped);
  assert.deepEqual(await flow.HASH.approve(h), stopped);
  assert.equal(proofs.size, 0);
  counts(2);
});

for (const choice of [hash, protect]) {
  const { purpose } = choice;
  for (const when of ["a later click", "in flight"] as const) {
    test(`${purpose} approval from before a RESET is never sent on the new connection: ${when}`, async t => {
      const { flow, prepare, reconnect, counts, accepted } = setup(t);
      const draft = await prepare(choice);
      let result: WriteResult;
      if (when === "in flight") {
        const pending = flow[purpose].approve(draft);
        reconnect();
        result = await pending;
      } else {
        reconnect();
        await new Promise<void>(resolve => setImmediate(resolve));
        result = await flow[purpose].approve(draft);
      }
      assert.deepEqual(result, stopped);
      counts(1);
      // A new approval over the new connection goes through once.
      const next = await prepare(choice);
      accepted(next, await flow[purpose].approve(next));
      counts(2, purpose);
    });
  }
}

test("site edition changed after reserve returns the explicit zero-storage refusal", async t => {
  let changed = false;
  const { flow, prepare, counts, calls } = setup(t, {
    beforeStore(box) { changed = box.replaceReference("U1", "HASH", "H1", 1, "NCII", "H3"); },
  });
  const draft = await prepare(hash);
  const result = await flow.HASH.approve(draft);
  assert.ok(changed);
  counts(1, "HASH");
  assert.deepEqual(calls[0].result, { code: "INVALID", stored: 0 });
  assert.equal(result.state, "SENT");
  assert.equal(result.calls, 1);
  assert.deepEqual(result.outcome, { state: "REJECTED", code: "INVALID", write: false,
    requests: [{ site: "SOCIAL", requestId: draft.body.requestId }] });
});

for (const [choice, other, interruption] of [
  [hash, protect, "lost reply"], [protect, hash, "lost reply"], [protect, hash, "RESET"],
] as const) {
  const { purpose } = choice;
  test(`${purpose} ${interruption} after Inbox storage keeps the original number and blocks duplicates`, async t => {
    const { flow, prepare, counts, calls, accepted } = setup(t, {
      afterStore(kind) {
        if (kind !== purpose) return;
        if (interruption === "lost reply") return "lost";
        flow.reset();
      },
    });
    const draft = await prepare(choice);
    const result = await flow[purpose].approve(draft);
    counts(1, purpose);
    assert.equal(calls[0].result.stored, 1);
    assert.equal(result.state, "UNRESOLVED");
    assert.equal(result.calls, 1);
    assert.deepEqual(result.outcome, { state: "UNKNOWN_OUTCOME", write: false, attempt: result.attempt,
      requests: [{ site: "SOCIAL", requestId: draft.body.requestId }] });
    assert.deepEqual(await flow[purpose].approve(draft), stopped);
    assert.equal(flow[purpose].alreadySent(choice, "U1"), true);
    assert.equal(flow[purpose].alreadySent(choice, "U2"), false);
    assert.equal(await flow[purpose].prepare(choice, true), undefined);
    counts(1, purpose);
    const independent = await prepare(other);
    accepted(independent, await flow[other.purpose].approve(independent));
    counts(2, "PROTECT", "HASH");
    assert.deepEqual(flow.attempts()[0].result, result);
  });
}

test("a replacement window cannot inherit a consent even if its viewer login matches", async t => {
  let peer = { closed: false } as Window;
  const { flow, prepare, counts } = setup(t, { peer: () => peer });
  const draft = await prepare(hash);
  peer = { closed: false } as Window;
  assert.deepEqual(await flow.HASH.approve(draft), stopped);
  counts(1);
});

test("withdrawal releases a pending check and destroys a late adapter result", async t => {
  let enter!: () => void, finish!: () => void;
  const entered = new Promise<void>(resolve => enter = resolve);
  const late = new Promise<void>(resolve => finish = resolve);
  const { flow, counts, proofs } = setup(t, { delay() { enter(); return late; } });
  const pending = flow.PROTECT.prepare(protect, true);
  await entered;
  flow.PROTECT.withdraw();
  assert.equal(await pending, undefined);
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(proofs.size, 0);
  counts(0);
});

test("same HASH and PROTECT choices, independent application modules A → B → absent", async t => {
  const a = setup(t);
  const b = setup(t, { prepare(proof) {
    // Module B declines this material after processing it.
    proof.allowed = false;
  } });
  const absent = setup(t, { noDevice: true });
  const h = await a.prepare(hash), p = await a.prepare(protect);
  assert.notEqual(h.binding.grant, p.binding.grant);
  assert.equal(a.proofs.size, 2);
  a.counts(2);
  a.accepted(h, await a.flow.HASH.approve(h));
  assert.equal(a.proofs.has(h.binding.grant), false);
  assert.equal(a.proofs.has(p.binding.grant), true);
  a.counts(2, "HASH");
  a.accepted(p, await a.flow.PROTECT.approve(p));
  assert.equal(a.proofs.size, 0);
  a.counts(2, "HASH", "PROTECT");
  for (const other of [b, absent]) {
    for (const [choice, stale] of [[hash, h], [protect, p]] as const) {
      const slot = other.flow[choice.purpose];
      assert.equal(await slot.prepare(choice, true), undefined);
      assert.deepEqual(await slot.approve(stale), stopped);
      assert.equal(other.proofs.size, 0);
    }
    other.counts(0);
  }
  assert.deepEqual(b.scopes.map(s => [s.site, s.purpose, s.reason]),
    a.scopes.map(s => [s.site, s.purpose, s.reason]));
  assert.equal(absent.scopes.length, 0);
});

for (const choice of [hash, protect]) {
  for (const expiry of ["invalid", "expired", "at approval"]) {
    test(choice.purpose + " rejects an " + expiry + " device deadline and disposes the proof", async t => {
      let now = Date.parse("2026-12-24T00:00:00Z");
      t.mock.method(Date, "now", () => now);
      const { flow, counts, proofs } = setup(t, { prepare(proof) {
        proof.expiresAt = expiry === "invalid" ? "invalid" : new Date(now + (expiry === "expired" ? -1 : 1000)).toISOString();
      } });
      const target = flow[choice.purpose];
      const draft = await target.prepare(choice, true);
      if (expiry === "at approval") {
        assert.ok(draft);
        assert.equal(draft.expiresAt, now + 1000);
        now = draft.expiresAt;
        assert.deepEqual(await target.approve(draft), stopped);
        counts(1);
      } else {
        assert.equal(draft, undefined);
        counts(0);
      }
      assert.equal(proofs.size, 0);
    });
  }
}

test("fingerprint and protection share the case allowance, with separate approvals after extension", async t => {
  const { flow, prepare, counts } = setup(t, { remaining: 1 });
  const first = await prepare(hash);
  assert.equal((await flow.HASH.approve(first)).state, "SENT");
  assert.equal(await flow.PROTECT.prepare(protect, true), undefined);
  const offer = flow.allowance.extension()!;
  assert.ok(offer.approve());
  assert.equal(offer.approve(), false);
  counts(1, "HASH");
  assert.equal((await flow.PROTECT.approve(await prepare(protect))).state, "SENT");
  counts(2, "HASH", "PROTECT");
  assert.equal(flow.allowance.extension()?.used, 2);
  assert.equal(offer.approve(), false);
});
