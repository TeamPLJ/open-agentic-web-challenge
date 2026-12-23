import assert from "node:assert/strict";
import { test } from "node:test";
import { decideModelRoute } from "./decide-model-route.ts";
import { inheritModelRoute } from "./inherit-model-route.ts";

const INPUT = {
  mode: "BYOK",
  defaultAvailable: true,
  keyReady: true,
  provider: "model.example",
  model: "demo",
  direct: true,
  peerChange: false,
};

test("a sub-agent gets the caller's provider and model", () => {
  assert.deepStrictEqual(inheritModelRoute(decideModelRoute(INPUT)), {
    route: "BYOK",
    provider: "model.example",
    model: "demo",
    ready: true,
  });
});

test("on the default route there is no provider or model to add", () => {
  const caller = decideModelRoute({ ...INPUT, mode: "DEFAULT" });
  assert.deepStrictEqual(inheritModelRoute(caller), { route: "DEFAULT", ready: true });
});

test("a caller that was stopped hands down the stop, not a route", () => {
  const caller = decideModelRoute({ ...INPUT, keyReady: false });
  assert.deepStrictEqual(inheritModelRoute(caller), { state: "SETUP", calls: 0 });
});

test("what a sub-agent does to its route does not reach the caller's", () => {
  const caller = decideModelRoute(INPUT);
  const inherited = inheritModelRoute(caller);
  assert.ok("route" in inherited && inherited.route === "BYOK");
  inherited.provider = "other.example";
  assert.deepStrictEqual(caller, decideModelRoute(INPUT));
});
