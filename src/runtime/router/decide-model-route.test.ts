import assert from "node:assert/strict";
import { test } from "node:test";
import { decideModelRoute } from "./decide-model-route.ts";

/** Issue example 1. The other examples replace top-level values of it. */
const BASE = {
  mode: "BYOK",
  defaultAvailable: true,
  keyReady: true,
  provider: "model.example",
  model: "demo",
  direct: true,
  peerChange: false,
};

test("example 1: BYOK with a key and a direct connection takes the BYOK route", () => {
  assert.deepStrictEqual(decideModelRoute({ ...BASE }), {
    route: "BYOK",
    provider: "model.example",
    model: "demo",
    ready: true,
  });
});

test("example 2: a peer that changes the router or key stops with no model call", () => {
  assert.deepStrictEqual(decideModelRoute({ ...BASE, peerChange: true }), { state: "STOP", calls: 0 });
});

const RESET = { state: "RESET", active: false, cleared: ["session", "grant", "approval", "key"], calls: 0 };

test("example 6: a settings change resets the session, grant, approval and key with no model call", () => {
  assert.deepStrictEqual(decideModelRoute({ ...BASE, settingsChanged: true }), RESET);
});

for (const [name, other] of [
  ["DEFAULT", { mode: "DEFAULT" }],
  ["BYOK without a key", { keyReady: false }],
] as const) {
  test(`a peer change stops and a settings change resets: ${name}`, () => {
    assert.deepStrictEqual(decideModelRoute({ ...BASE, ...other, peerChange: true }), { state: "STOP", calls: 0 });
    assert.deepStrictEqual(decideModelRoute({ ...BASE, ...other, settingsChanged: true }), RESET);
  });
}

test("a request after a reset carries nothing over from before it", () => {
  decideModelRoute({ ...BASE, settingsChanged: true });
  assert.deepStrictEqual(decideModelRoute({ ...BASE, settingsChanged: false }), {
    route: "BYOK",
    provider: "model.example",
    model: "demo",
    ready: true,
  });
});

const SETUP = { state: "SETUP", calls: 0 };

test("example 3: BYOK without a key stops at setup with no model call", () => {
  assert.deepStrictEqual(decideModelRoute({ ...BASE, keyReady: false }), SETUP);
});

test("BYOK that cannot be called from the browser stops at setup with no model call", () => {
  assert.deepStrictEqual(decideModelRoute({ ...BASE, direct: false }), SETUP);
});

for (const keyReady of [false, true]) {
  test(`example 4: DEFAULT needs no key (keyReady ${keyReady})`, () => {
    const result = decideModelRoute({ ...BASE, mode: "DEFAULT", keyReady });
    assert.deepStrictEqual(result, { route: "DEFAULT", ready: true });
  });
}

test("DEFAULT does not depend on whether the visitor's own provider can be called", () => {
  const result = decideModelRoute({ ...BASE, mode: "DEFAULT", direct: false, provider: "", model: "" });
  assert.deepStrictEqual(result, { route: "DEFAULT", ready: true });
});

test("example 5: DEFAULT that is not available stops at setup with no model call", () => {
  assert.deepStrictEqual(decideModelRoute({ ...BASE, mode: "DEFAULT", defaultAvailable: false }), SETUP);
});

const STOP = { state: "STOP", calls: 0 };

for (const mode of ["", "byok", "default", "OTHER"]) {
  test(`a mode outside DEFAULT and BYOK stops: ${JSON.stringify(mode)}`, () => {
    assert.deepStrictEqual(decideModelRoute({ ...BASE, mode }), STOP);
  });
}

for (const [name, change] of [
  ["provider is empty", { provider: "" }],
  ["provider is blank", { provider: " " }],
  ["model is empty", { model: "" }],
  ["model is blank", { model: " " }],
] as const) {
  test(`BYOK whose ${name} stops at setup`, () => {
    assert.deepStrictEqual(decideModelRoute({ ...BASE, ...change }), SETUP);
  });
}

for (const provider of [
  "https://user:password@model.example/v1",
  "https://user@model.example",
  "user:password@model.example/v1",
]) {
  test(`a provider address with a user in it stops: ${JSON.stringify(provider)}`, () => {
    assert.deepStrictEqual(decideModelRoute({ ...BASE, provider }), STOP);
  });
}

test("a key passed along with the input is in no result", () => {
  for (const change of [{}, { mode: "DEFAULT" }, { keyReady: false }, { mode: "OTHER" }]) {
    const input = { ...BASE, ...change, key: "sk-marker" };
    assert.ok(!JSON.stringify(decideModelRoute(input)).includes("sk-marker"));
  }
});

test("a result does not depend on the input decided before it", () => {
  const first = decideModelRoute({ ...BASE });
  decideModelRoute({ ...BASE, keyReady: false });
  assert.deepStrictEqual(decideModelRoute({ ...BASE }), first);
});
