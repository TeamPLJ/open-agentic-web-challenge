import assert from "node:assert/strict";
import { test } from "node:test";
import { materialBook, selectRow, type Proof, type Purpose, type Scope } from "./material.ts";

const start = Date.parse("2026-12-24T00:00:00Z");
const at = (ms: number) => new Date(start + ms).toISOString();

function scopeFor(purpose: Purpose, reason = purpose === "HASH" ? "NCII" : "IMPERSONATION",
  site: Scope["site"] = "SOCIAL"): Scope {
  const pairs = purpose === "HASH" ? [["H1", "NCII"], ["H2", "SYNTHETIC"]]
    : site === "VIDEO" ? [["T1", "SYNTHETIC"]] : [["T1", "SYNTHETIC"], ["T2", "IMPERSONATION"]];
  const rows = pairs.map(([ref, reason]) => ({ ref, reason, version: 7, expiresAt: at(600_000) }));
  const owner = { account: "U1", session: "S1" };
  return {
    caseId: "C1", site, purpose, reason, answerVersion: 1,
    grant: { ...owner, caseId: "C1", sites: [site], purposes: [purpose], active: true,
      grant: "G-" + purpose, requestIds: [] },
    context: { ...owner, site, purpose, rows, tag: '"edition-1"' },
  };
}

// Synthetic K responses stay in the test. The binding is captured before K runs.
function proofFor(scope: Scope): Proof {
  const row = selectRow(scope);
  assert.ok(row);
  const { caseId, site, purpose, answerVersion, grant, context: { account, session, tag } } = scope;
  const module = purpose === "HASH" ? "HASH" : "FACE";
  const modelVersion = module + "-test-1";
  const loader: Proof["loader"] = { module, ready: true, modelVersion };
  const base = {
    binding: { caseId, site, account, session, grant: grant.grant, answerVersion, tag, row },
    result: { ref: row.ref, purpose, released: true }, allowed: true, consented: true,
    modelVersion, loader, revision: 1, expiresAt: at(900_000),
  };
  if (purpose === "HASH") return { ...base, source: "COPY", evaluation: { ...loader, copyValidation: true } };
  const recordIds = ["R1", "R2"];
  return { ...base, source: "SELF", screenConsent: true, evaluation: { ...loader },
    records: recordIds.map(record_id => ({ record_id, faces: 1, accepted: true, original_destroyed: true })),
    template: { from_records: recordIds.length, recordIds } };
}

test("five site rows issue only the R09 original, with a fresh check time and independent tab version", t => {
  let now = start;
  t.mock.method(Date, "now", () => now);
  for (const [scope, ref] of [
    [scopeFor("HASH"), "H1"], [scopeFor("HASH", "SYNTHETIC"), "H2"],
    [scopeFor("PROTECT", "SYNTHETIC"), "T1"], [scopeFor("PROTECT"), "T2"],
    [scopeFor("PROTECT", "SYNTHETIC", "VIDEO"), "T1"],
  ] as const) {
    now = start;
    const book = materialBook(), proof = proofFor(scope);
    const { caseId, site, reason, purpose } = scope;
    const expected = { caseId, site, reason, purpose, account: "U1", ref, version: 1, expiresAt: at(600_000) };
    assert.equal(book.read(scope, proof), undefined);
    const issued = book.issue(scope, proof);
    assert.deepEqual(issued, expected);
    issued.reason = "changed";
    now += 100;
    const read = book.read(structuredClone(scope), structuredClone(proof));
    assert.deepEqual(read, { material: expected, checkedAt: at(100) });
    read.material.version = 42;
    assert.deepEqual(book.read(scope, proof)?.material, expected);
    assert.equal(materialBook().read(scope, proof), undefined);
  }
});

test("selection requires one unambiguous permitted row and an active owner-bound submission grant", t => {
  t.mock.method(Date, "now", () => start);
  assert.equal(selectRow(scopeFor("HASH", "NCII", "VIDEO")), undefined);
  assert.equal(selectRow(scopeFor("PROTECT", "IMPERSONATION", "VIDEO")), undefined);
  const invalid: ((s: Scope) => void)[] = [
    s => s.context.rows.splice(1), s => s.context.rows.push({ ...s.context.rows[1], ref: "T3" }),
    s => s.context.rows[0].ref = "T2", s => s.context.rows[1].ref = "P1",
    s => s.context.rows[1].version = 1.5, s => s.context.rows[1].version = 0,
    s => s.context.rows[1].expiresAt = "", s => s.context.rows[1].expiresAt = "2027-02-30T00:00:00Z",
    s => s.context.rows[1].expiresAt = "2027-01-01T00:00:00", s => s.context.rows[1].expiresAt = at(0),
    s => s.context.site = "VIDEO", s => s.context.purpose = "HASH", s => s.context.tag = "",
    s => s.context.account = s.grant.account = "U2", s => s.context.session = "S2",
    s => delete s.grant.session, s => delete s.grant.account, s => s.grant.account = "U2",
    s => s.grant.caseId = "C2", s => s.grant.sites = ["VIDEO"], s => s.grant.active = false,
    s => s.grant.purposes.push("STATUS"), s => s.grant.purposes = ["FACE_PAST"],
    s => s.grant.requestIds.push("Q1"), s => s.grant.expiresAt = at(0),
    s => s.grant.expiresAt = "invalid", s => s.answerVersion = 0,
  ];
  for (const change of invalid) {
    const scope = scopeFor("PROTECT"), proof = proofFor(scope);
    change(scope);
    assert.equal(selectRow(scope), undefined, String(change));
    assert.equal(materialBook().issue(scope, proof), undefined, String(change));
  }
});

test("a pending K result cannot follow a new row, reason, tag, session, case, site, grant or answer", t => {
  t.mock.method(Date, "now", () => start);
  const changes: ((s: Scope) => void)[] = [
    s => s.context.rows[1].version++, s => s.context.rows[1].expiresAt = at(700_000),
    s => s.context.rows[1].ref = "T3", s => s.context.tag = '"edition-2"',
    s => s.context.session = s.grant.session = "S2", s => s.caseId = s.grant.caseId = "C2",
    s => s.grant.grant = "G2", s => s.answerVersion++,
    s => { s.reason = s.context.rows[1].reason = "SYNTHETIC"; s.context.rows.shift(); },
  ];
  for (const change of changes) {
    const book = materialBook(), scope = scopeFor("PROTECT"), proof = proofFor(scope);
    assert.ok(book.issue(scope, proof));
    change(scope);
    assert.equal(materialBook().issue(scope, proof), undefined, String(change));
    // Even a fresh successful result cannot modify an already issued original.
    assert.equal(book.read(scope, proofFor(scope)), undefined, String(change));
    assert.equal(book.read(scopeFor("PROTECT"), proof), undefined);
  }
  const social = scopeFor("PROTECT", "SYNTHETIC");
  assert.equal(materialBook().issue(scopeFor("PROTECT", "SYNTHETIC", "VIDEO"), proofFor(social)), undefined);
});

test("changing the selected reason to SYNTHETIC cannot move a T2 result onto T1", t => {
  t.mock.method(Date, "now", () => start);
  const scope = scopeFor("PROTECT"), book = materialBook(), proof = proofFor(scope);
  assert.equal(book.issue(scope, proof)?.ref, "T2");
  scope.reason = proof.binding.row.reason = "SYNTHETIC";
  assert.equal(selectRow(scope)?.ref, "T1");
  assert.equal(book.read(scope, proof), undefined);
  assert.equal(book.issue(scope, proof), undefined);
  proof.binding.row = selectRow(scope)!;
  assert.equal(book.issue(scope, proof), undefined);
  assert.equal(book.issue(scope, proofFor(scope))?.ref, "T1");
});

test("K01 and K02 recheck release, current consent, reference, loader and K05 at issue and read", t => {
  t.mock.method(Date, "now", () => start);
  const bad: ((p: Proof) => void)[] = [
    p => Object.assign(p.result, { state: "HOLD" }), p => Object.assign(p, { state: "HOLD" }),
    p => p.result.released = false, p => p.allowed = false, p => p.consented = false,
    p => p.result.ref = "T1", p => Object.assign(p.result, { purpose: "FACE_PAST" }),
    p => p.loader.ready = false, p => p.evaluation.ready = false, p => p.loader.modelVersion = "old",
    p => p.modelVersion = "old", p => p.evaluation.modelVersion = "old",
    p => p.evaluation.module = p.loader.module = p.loader.module === "HASH" ? "FACE" : "HASH",
    p => p.expiresAt = at(0), p => p.revision = 0,
  ];
  for (const purpose of ["HASH", "PROTECT"] as const) {
    const scope = scopeFor(purpose);
    for (const change of bad) {
      const book = materialBook(), proof = proofFor(scope);
      assert.ok(book.issue(scope, proof));
      change(proof);
      assert.equal(book.read(scope, proof), undefined, String(change));
      assert.equal(book.read(scope, proofFor(scope)), undefined);
      assert.equal(book.issue(scope, proof), undefined, String(change));
    }
  }
  const hash = scopeFor("HASH"), copy = proofFor(hash);
  delete copy.evaluation.copyValidation;
  assert.equal(materialBook().issue(hash, copy), undefined);
  assert.equal(materialBook().issue(hash, { ...proofFor(hash), source: "SELF" } as Proof), undefined);
});

test("K02 needs explicit screen consent and distinct destroyed single-face originals behind the template", t => {
  t.mock.method(Date, "now", () => start);
  const scope = scopeFor("PROTECT");
  const invalid: ((p: Extract<Proof, { source: "SELF" }>) => void)[] = [
    p => p.screenConsent = false, p => p.records[0].faces = 2, p => p.records[1].faces = 0,
    p => p.records[1].accepted = false, p => p.records[0].original_destroyed = false,
    p => { p.records.pop(); p.template.recordIds.pop(); p.template.from_records = 1; },
    p => p.records[1].record_id = "R1", p => p.template.from_records = 3,
    p => p.template.recordIds[1] = "R1", p => p.template.recordIds[0] = "other",
  ];
  for (const change of invalid) {
    const proof = proofFor(scope), book = materialBook();
    assert.equal(proof.source, "SELF");
    assert.ok(book.issue(scope, proof));
    change(proof);
    assert.equal(book.read(scope, proof), undefined, String(change));
    assert.equal(book.issue(scope, proof), undefined, String(change));
  }
});

test("the earlier grant or site deadline bounds the original, and device expiry independently stops reads", t => {
  const clock = t.mock.method(Date, "now", () => start);
  for (const [grant, device, expected] of [[500, 900, 500], [700, 900, 600], [700, 300, 600]]) {
    clock.mock.mockImplementation(() => start);
    const scope = scopeFor("HASH"), book = materialBook();
    scope.grant.expiresAt = at(grant);
    scope.context.rows[0].expiresAt = at(600);
    const proof = proofFor(scope);
    proof.expiresAt = at(device);
    assert.equal(book.issue(scope, proof)?.expiresAt, at(expected));
    const end = Math.min(expected, device);
    clock.mock.mockImplementation(() => start + end - 1);
    assert.equal(book.read(scope, proof)?.checkedAt, at(end - 1));
    clock.mock.mockImplementation(() => start + end);
    assert.equal(book.read(scope, proof), undefined);
    assert.equal(book.issue(scope, proof), undefined);
  }
});

test("valid but replaced device metadata cannot inherit an issuance", t => {
  t.mock.method(Date, "now", () => start);
  const changes: ((p: Proof) => void)[] = [
    p => p.revision++, p => p.modelVersion = p.loader.modelVersion = p.evaluation.modelVersion = "new",
    p => { if (p.source === "SELF") p.records[0].record_id = p.template.recordIds[0] = "R3"; },
  ];
  for (const change of changes) {
    const scope = scopeFor("PROTECT"), proof = proofFor(scope), book = materialBook();
    assert.ok(book.issue(scope, proof));
    change(proof);
    assert.equal(book.read(scope, proof), undefined);
    assert.equal(book.issue(scope, proof)?.version, 2);
  }
});

test("purpose slots are independent and replacement, revocation and clear never recycle a version", t => {
  t.mock.method(Date, "now", () => start);
  const book = materialBook(), hash = scopeFor("HASH"), protect = scopeFor("PROTECT");
  const copy = proofFor(hash), face = proofFor(protect);
  assert.equal(book.issue(hash, copy)?.version, 1);
  assert.equal(book.issue(protect, face)?.version, 1);
  hash.answerVersion++;
  assert.equal(book.issue(hash, proofFor(hash))?.version, 2);
  hash.answerVersion--;
  assert.equal(book.read(hash, copy), undefined);
  assert.equal(book.issue(hash, copy)?.version, 3);
  hash.grant.active = false;
  assert.equal(book.read(hash, copy), undefined);
  hash.grant.active = true;
  assert.equal(book.read(hash, copy), undefined);
  assert.ok(book.issue(hash, copy));
  assert.equal(book.issue(hash, face), undefined);
  assert.equal(book.read(hash, copy), undefined);
  assert.equal(book.read(protect, face)?.material.version, 1);
  book.clear();
  assert.equal(book.read(protect, face), undefined);
  assert.equal(book.issue(protect, face)?.version, 2);
});
