import assert from "node:assert/strict";
import test from "node:test";
import { safeProviderBody } from "./frame.ts";

test("only the published first system prefix may name NCII", () => {
  const published = "Public NCII category";
  const system = {role:"system", content:published + "\nOperation: chooseDetail"};
  const user = {role:"user", content:"public clue"};
  const body = (...messages: unknown[]) => JSON.stringify({messages});
  const valid = body(system, user);
  assert.ok(safeProviderBody(valid, published));
  assert.ok(safeProviderBody(body(user), published));
  for (const invalid of [
    body({...system, content:system.content + " NCII"}, user),
    body({...system, content:published + " amended\n"}, user),
    body({...system, role:"user"}, user), body(user, system), body(system, system),
    body(system, {...user, content:"NCII"}), body({...system, extra:"NCII"}, user),
    JSON.stringify({messages:[system,user], metadata:{reason:"NCII"}}),
    valid.replace('"public clue"', '"NCII","content":"public clue"'),
  ]) assert.equal(safeProviderBody(invalid, published), false);
  assert.equal(safeProviderBody(valid, "Different instructions"), false);
});

test("the public prefix never exempts identifiers or credentials", () => {
  for (const marker of ["fixture-A","fixture-B","caseId","requestId","receiptId","registration"]) {
    const prefix = "Public NCII " + marker;
    const messages = [{role:"system",content:prefix + "\nOperation: chooseDetail"}];
    assert.equal(safeProviderBody(JSON.stringify({messages}), prefix), false);
  }
});
