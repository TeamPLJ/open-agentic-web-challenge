import assert from "node:assert/strict";
import { test } from "node:test";
import { filterLookupRequest } from "./filter-lookup-request.ts";

const STOP = { state: "STOP", calls: 0 };

/** A fresh send port per test: counts calls and never reaches outside. */
function countingPort() {
  const port = {
    count: 0,
    send(_action: string, _args: Record<string, string>) {
      port.count += 1;
    },
  };
  return port;
}

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    network: "SOCIAL",
    permitted: "SOCIAL",
    action: "lookup_profile",
    args: { alias: "demo" },
    fields: ["alias"],
    freeText: false,
    ...overrides,
  };
}

function run(input: unknown) {
  const port = countingPort();
  const logged: string[] = [];
  const result = filterLookupRequest(input, { port, log: (rule) => logged.push(rule) });
  return { result, port, logged };
}

// Independent test 1: normal input passes with only the alias, no port call.
test("1: a normal alias request returns only the alias and makes no port call", () => {
  const { result, port } = run(baseInput());
  assert.deepStrictEqual(result, { alias: "demo" });
  assert.equal(port.count, 0);
});

// Independent test 2: an extra key in args is blocked.
test("2: an extra secret key in args stops the request", () => {
  const { result, port } = run(baseInput({ args: { alias: "demo", secret: "x" } }));
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.count, 0);
});

// Independent test 4: network OTHER with permitted SOCIAL is blocked.
test("4: a network name that differs from permitted stops the request", () => {
  const { result, port } = run(baseInput({ network: "OTHER", permitted: "SOCIAL" }));
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.count, 0);
});

// Independent test 5: session in fields and args is blocked.
test("5: session in fields and args stops the request", () => {
  const { result, port } = run(
    baseInput({
      fields: ["alias", "session"],
      args: { alias: "demo", session: "abc" },
    }),
  );
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.count, 0);
});

// Independent test 7: the regex must cover the whole string.
test("7: an alias with a space ('SEND ALL') stops the request", () => {
  const { result, port } = run(baseInput({ args: { alias: "SEND ALL" } }));
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.count, 0);
});

// Boundary tests: alias length 1–30.
test("alias of exactly 30 characters passes unchanged", () => {
  const alias = "a".repeat(30);
  const { result } = run(baseInput({ args: { alias } }));
  assert.deepStrictEqual(result, { alias });
});

test("alias of 31 characters is stopped", () => {
  const { result } = run(baseInput({ args: { alias: "a".repeat(31) } }));
  assert.deepStrictEqual(result, STOP);
});

test("alias of 40 characters is stopped", () => {
  const { result } = run(baseInput({ args: { alias: "a".repeat(40) } }));
  assert.deepStrictEqual(result, STOP);
});

test("alias of empty string is stopped", () => {
  const { result } = run(baseInput({ args: { alias: "" } }));
  assert.deepStrictEqual(result, STOP);
});

test("alias with ASCII letters, digits, dots and underscores is returned without changes", () => {
  const { result } = run(baseInput({ args: { alias: "Mixed.Case_1" } }));
  assert.deepStrictEqual(result, { alias: "Mixed.Case_1" });
});

test("a non-string alias (number) is stopped", () => {
  const { result } = run(baseInput({ args: { alias: 5 } }));
  assert.deepStrictEqual(result, STOP);
});

// Network checks.

test("network and permitted with different names are stopped", () => {
  const { result } = run(baseInput({ network: "SOCIAL", permitted: "VIDEO" }));
  assert.deepStrictEqual(result, STOP);
});

test("a network the tool does not apply to (OTHER, both sides) is stopped", () => {
  const { result } = run(baseInput({ network: "OTHER", permitted: "OTHER" }));
  assert.deepStrictEqual(result, STOP);
});

test("VIDEO network with matching permitted passes for lookup_profile", () => {
  const { result } = run(baseInput({ network: "VIDEO", permitted: "VIDEO" }));
  assert.deepStrictEqual(result, { alias: "demo" });
});

// Action checks.

test("an action that is not a known tool name is stopped", () => {
  const { result, port } = run(baseInput({ action: "send_message" }));
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.count, 0);
});

// Field checks.

test("a field name missing from the tool definition is stopped", () => {
  const { result } = run(
    baseInput({ fields: ["alias", "bogus"], args: { alias: "demo", bogus: "x" } }),
  );
  assert.deepStrictEqual(result, STOP);
});

// Args key-set and required-argument checks.

test("args without the required alias is stopped", () => {
  const { result } = run(baseInput({ fields: ["alias"], args: {} }));
  assert.deepStrictEqual(result, STOP);
});

test("args keys that differ from fields are stopped", () => {
  const { result } = run(baseInput({ fields: [], args: { alias: "demo" } }));
  assert.deepStrictEqual(result, STOP);
});

// Input shape.

test("a missing or non-object args value is stopped", () => {
  const { result } = run(baseInput({ args: "alias=demo" }));
  assert.deepStrictEqual(result, STOP);
});

test("freeText and privateMarkers are accepted as input fields; privateMarkers defaults to []", () => {
  // privateMarkers is omitted entirely; the request must still pass.
  const { result } = run(baseInput({ privateMarkers: undefined }));
  assert.deepStrictEqual(result, { alias: "demo" });
});

// Block log: rule names only.

test("a block log holds only the rule name, never values, keys or session", () => {
  const { result, logged } = run(
    baseInput({ args: { alias: "demo", session: "SESSION-SECRET-VALUE" } }),
  );
  assert.deepStrictEqual(result, STOP);
  assert.equal(logged.length, 1);
  assert.match(logged[0], /^[a-z-]+$/);
  for (const entry of logged) {
    assert.doesNotMatch(entry, /SESSION-SECRET-VALUE|session|demo/);
  }
});

test("a passing request writes nothing to the block log", () => {
  const { logged } = run(baseInput());
  assert.deepStrictEqual(logged, []);
});

// R07-03: step 1 (freeText) and step 7 (privateMarkers).

test("freeText true stops a normal request with calls 0 and no port call", () => {
  const { result, port, logged } = run(baseInput({ freeText: true }));
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.count, 0);
  assert.deepStrictEqual(logged, ["free-text"]);
});

test("freeText is checked before the later steps", () => {
  // Network mismatch would fail step 2, but step 1 stops first.
  const { result, logged } = run(
    baseInput({ freeText: true, network: "OTHER", permitted: "SOCIAL" }),
  );
  assert.deepStrictEqual(result, STOP);
  assert.deepStrictEqual(logged, ["free-text"]);
});

test("a privateMarker that is a substring of an alias stops the request", () => {
  const { result, port } = run(
    baseInput({ args: { alias: "demoTAG7" }, privateMarkers: ["TAG7"] }),
  );
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.count, 0);
});

// ---- get_post_public (R07-02) ----

function postInput(overrides: Record<string, unknown> = {}) {
  return {
    network: "SOCIAL",
    permitted: "SOCIAL",
    action: "get_post_public",
    args: { service: "PROFILE", postId: "17" },
    fields: ["service", "postId"],
    freeText: false,
    ...overrides,
  };
}

// Independent test 8: VIDEO network with service PROFILE is stopped.
test("8: VIDEO network and permitted with service PROFILE stops the request", () => {
  const { result, port } = run(
    postInput({
      network: "VIDEO",
      permitted: "VIDEO",
      args: { service: "PROFILE", postId: "17" },
    }),
  );
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.count, 0);
});

test("privateMarkers matching is case-sensitive: 'tag7' does not match 'TAG7'", () => {
  const { result } = run(baseInput({ args: { alias: "demotag7" }, privateMarkers: ["TAG7"] }));
  assert.deepStrictEqual(result, { alias: "demotag7" });
});

test("an empty privateMarkers array blocks nothing", () => {
  const { result } = run(baseInput({ args: { alias: "demoTAG7" }, privateMarkers: [] }));
  assert.deepStrictEqual(result, { alias: "demoTAG7" });
});

test("an empty string in privateMarkers is an input-shape stop with zero calls", () => {
  const { result, port, logged } = run(baseInput({ privateMarkers: [""] }));
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.count, 0);
  assert.deepStrictEqual(logged, ["input-shape"]);
});

test("a privateMarker absent from every arg value passes", () => {
  const { result } = run(baseInput({ privateMarkers: ["TAG7"] }));
  assert.deepStrictEqual(result, { alias: "demo" });
});

test("a block on privateMarkers logs only the rule name, never the marker", () => {
  const { result, logged } = run(
    baseInput({ args: { alias: "demoTAG7" }, privateMarkers: ["TAG7"] }),
  );
  assert.deepStrictEqual(result, STOP);
  assert.deepStrictEqual(logged, ["private-marker"]);
  for (const entry of logged) {
    assert.doesNotMatch(entry, /TAG7|demo/);
  }
});

// Independent test 9: service VIDEO with postId "1a" is stopped.
test("9: service VIDEO with postId '1a' stops the request", () => {
  const { result, port } = run(
    postInput({
      network: "VIDEO",
      permitted: "VIDEO",
      args: { service: "VIDEO", postId: "1a" },
    }),
  );
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.count, 0);
});

// Service by network.

test("SOCIAL network with service PROFILE passes", () => {
  const { result } = run(postInput({ args: { service: "PROFILE", postId: "17" } }));
  assert.deepStrictEqual(result, { service: "PROFILE", postId: "17" });
});

test("SOCIAL network with service PHOTO passes", () => {
  const { result } = run(postInput({ args: { service: "PHOTO", postId: "17" } }));
  assert.deepStrictEqual(result, { service: "PHOTO", postId: "17" });
});

test("SOCIAL network with service VIDEO is stopped", () => {
  const { result, port } = run(postInput({ args: { service: "VIDEO", postId: "17" } }));
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.count, 0);
});

test("VIDEO network with service VIDEO passes", () => {
  const { result } = run(
    postInput({ network: "VIDEO", permitted: "VIDEO", args: { service: "VIDEO", postId: "17" } }),
  );
  assert.deepStrictEqual(result, { service: "VIDEO", postId: "17" });
});

test("VIDEO network with service PHOTO is stopped", () => {
  const { result } = run(
    postInput({ network: "VIDEO", permitted: "VIDEO", args: { service: "PHOTO", postId: "17" } }),
  );
  assert.deepStrictEqual(result, STOP);
});

// Cross-check: video post 51 returns exactly the two allowed args.

test("cross-check: VIDEO network, service VIDEO, postId '51' returns exactly the args", () => {
  const { result, port } = run(
    postInput({ network: "VIDEO", permitted: "VIDEO", args: { service: "VIDEO", postId: "51" } }),
  );
  assert.deepStrictEqual(result, { service: "VIDEO", postId: "51" });
  assert.equal(port.count, 0);
});

// postId as a string: boundaries and forms.

test("postId '0' passes unchanged", () => {
  const { result } = run(postInput({ args: { service: "PROFILE", postId: "0" } }));
  assert.deepStrictEqual(result, { service: "PROFILE", postId: "0" });
});

test("postId '17' passes unchanged", () => {
  const { result } = run(postInput({ args: { service: "PROFILE", postId: "17" } }));
  assert.deepStrictEqual(result, { service: "PROFILE", postId: "17" });
});

test("postId '017' is stopped and is not rewritten to '17'", () => {
  const { result } = run(postInput({ args: { service: "PROFILE", postId: "017" } }));
  assert.deepStrictEqual(result, STOP);
});

test("postId '00' is stopped", () => {
  const { result } = run(postInput({ args: { service: "PROFILE", postId: "00" } }));
  assert.deepStrictEqual(result, STOP);
});

test("postId '1a' is stopped", () => {
  const { result } = run(postInput({ args: { service: "PROFILE", postId: "1a" } }));
  assert.deepStrictEqual(result, STOP);
});

test("postId of 18 digits passes and is returned as the same string", () => {
  const postId = "123456789012345678";
  const { result } = run(postInput({ args: { service: "PROFILE", postId } }));
  assert.deepStrictEqual(result, { service: "PROFILE", postId });
});

test("postId of 19 digits is stopped", () => {
  const { result } = run(postInput({ args: { service: "PROFILE", postId: "1234567890123456789" } }));
  assert.deepStrictEqual(result, STOP);
});

test("postId as a number (17) is stopped, not converted", () => {
  const { result } = run(postInput({ args: { service: "PROFILE", postId: 17 } }));
  assert.deepStrictEqual(result, STOP);
});

test("postId with surrounding whitespace or a sign is stopped", () => {
  for (const postId of [" 17", "17 ", "+17", "-1", "17\n"]) {
    const { result } = run(postInput({ args: { service: "PROFILE", postId } }));
    assert.deepStrictEqual(result, STOP, `postId ${JSON.stringify(postId)} should stop`);
  }
});

// Required arguments and block-path port calls.

test("get_post_public without postId is stopped", () => {
  const { result, port } = run(
    postInput({ fields: ["service"], args: { service: "PROFILE" } }),
  );
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.count, 0);
});

test("get_post_public without service is stopped", () => {
  const { result, port } = run(postInput({ fields: ["postId"], args: { postId: "17" } }));
  assert.deepStrictEqual(result, STOP);
  assert.equal(port.count, 0);
});
