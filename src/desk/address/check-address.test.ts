import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import ts from "typescript";
import { checkAddress } from "./check-address.ts";

const invalid = { state: "INVALID" };

// Spec cases (D04 spec, 명세 시험 1–4).

test("1: a profile post address keeps site, service and postId and drops the query", () => {
  assert.deepStrictEqual(checkAddress("https://social.example/PROFILE/17?x=1"), {
    clue: "URL",
    site: "SOCIAL",
    service: "PROFILE",
    postId: "17",
  });
});

test("2: a host outside the allow list is rejected", () => {
  assert.deepStrictEqual(checkAddress("https://other.example/PROFILE/17"), invalid);
});

test("3: a video service on the social host is rejected", () => {
  assert.deepStrictEqual(checkAddress("https://social.example/VIDEO/51"), invalid);
});

test("4: an extra path segment after the post number is rejected", () => {
  assert.deepStrictEqual(checkAddress("https://social.example/PROFILE/17/more"), invalid);
});

// Ticket 01 cases.

test("5: a video host with its VIDEO service is allowed and gives site VIDEO", () => {
  assert.deepStrictEqual(checkAddress("https://video.example/VIDEO/51"), {
    clue: "URL",
    site: "VIDEO",
    service: "VIDEO",
    postId: "51",
  });
});

test("6: the PHOTO service on the social host is allowed like PROFILE", () => {
  assert.deepStrictEqual(checkAddress("https://social.example/PHOTO/17"), {
    clue: "URL",
    site: "SOCIAL",
    service: "PHOTO",
    postId: "17",
  });
});

test("7: addresses that differ only in query give the same result", () => {
  assert.deepStrictEqual(
    checkAddress("https://social.example/PROFILE/17?x=1"),
    checkAddress("https://social.example/PROFILE/17?x=2&y=3"),
  );
});

test("8: a success result has exactly four fields and a string postId", () => {
  const result = checkAddress("https://social.example/PROFILE/17?x=1");

  assert.deepStrictEqual(Object.keys(result).sort(), ["clue", "postId", "service", "site"]);
  assert.equal(typeof (result as { postId: unknown }).postId, "string");
});

test("9: a rejection is exactly { state: 'INVALID' } with no reason field", () => {
  assert.deepStrictEqual(Object.keys(checkAddress("https://other.example/PROFILE/17")), ["state"]);
});

// Ticket 02 cases.

test("10: the default port :443 is allowed, another port is rejected", () => {
  assert.deepStrictEqual(checkAddress("https://social.example:443/PROFILE/17"), {
    clue: "URL",
    site: "SOCIAL",
    service: "PROFILE",
    postId: "17",
  });
  assert.deepStrictEqual(checkAddress("https://social.example:8443/PROFILE/17"), invalid);
});

test("11: http:, user info and a trailing host dot are rejected", () => {
  assert.deepStrictEqual(checkAddress("http://social.example/PROFILE/17"), invalid);
  assert.deepStrictEqual(checkAddress("https://user:pw@social.example/PROFILE/17"), invalid);
  assert.deepStrictEqual(checkAddress("https://social.example./PROFILE/17"), invalid);
});

test("12: a trailing slash and more than three path segments are rejected", () => {
  assert.deepStrictEqual(checkAddress("https://social.example/PROFILE/17/"), invalid);
  assert.deepStrictEqual(checkAddress("https://social.example/PROFILE/17/more/x"), invalid);
});

test("13: ./ and ../ are judged on the cleaned path, backslashes count as slashes", () => {
  assert.deepStrictEqual(checkAddress("https://social.example\\PROFILE\\17"), {
    clue: "URL",
    site: "SOCIAL",
    service: "PROFILE",
    postId: "17",
  });
  assert.deepStrictEqual(checkAddress("https://social.example/PROFILE/./17"), {
    clue: "URL",
    site: "SOCIAL",
    service: "PROFILE",
    postId: "17",
  });
  assert.deepStrictEqual(checkAddress("https://social.example/PROFILE/x/../17"), {
    clue: "URL",
    site: "SOCIAL",
    service: "PROFILE",
    postId: "17",
  });
});

test("14: percent-encoded digits, fullwidth digits and matrix params in the post number are rejected", () => {
  assert.deepStrictEqual(checkAddress("https://social.example/PROFILE/%31%37"), invalid);
  assert.deepStrictEqual(checkAddress("https://social.example/PROFILE/１７"), invalid);
  assert.deepStrictEqual(checkAddress("https://social.example/PROFILE/17;a=1"), invalid);
});

test("15: a leading zero and a 19-digit number are rejected, a single 0 is allowed", () => {
  assert.deepStrictEqual(checkAddress("https://social.example/PROFILE/017"), invalid);
  assert.deepStrictEqual(checkAddress("https://social.example/PROFILE/1234567890123456789"), invalid);
  assert.deepStrictEqual(checkAddress("https://social.example/PROFILE/0"), {
    clue: "URL",
    site: "SOCIAL",
    service: "PROFILE",
    postId: "0",
  });
});

test("16: an input over 2048 characters is rejected, exactly 2048 goes on to the number check", () => {
  const head = "https://social.example/PROFILE/17?";
  const at2048 = head + "a".repeat(2048 - head.length);

  assert.equal(at2048.length, 2048);
  assert.deepStrictEqual(checkAddress(at2048), {
    clue: "URL",
    site: "SOCIAL",
    service: "PROFILE",
    postId: "17",
  });
  assert.deepStrictEqual(checkAddress(at2048 + "a"), invalid);
});

test("17: a non-string input throws TypeError and never returns INVALID", () => {
  for (const value of [null, undefined, 17, {}, ["https://social.example/PROFILE/17"]]) {
    assert.throws(() => checkAddress(value), TypeError, String(value));
  }
});

test("18: checkAddress neither reads nor writes anything external", (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response());
  const code = readFileSync(new URL("./check-address.ts", import.meta.url), "utf8");

  checkAddress("https://social.example/PROFILE/17?x=1");
  checkAddress("https://other.example/PROFILE/17");

  assert.equal(fetch.mock.callCount(), 0);
  assert.deepStrictEqual(ts.preProcessFile(code, true, true).importedFiles.map(f => f.fileName), ["../../site-config.ts"]);
  const config = readFileSync(new URL("../../site-config.ts", import.meta.url), "utf8");
  assert.deepStrictEqual(ts.preProcessFile(config, true, true).importedFiles, []);
  assert.doesNotMatch(config, /\b(localStorage|sessionStorage|indexedDB|fetch|process|globalThis)\b/);
  assert.doesNotMatch(code, /\b(import|require)\s*\(|\b(localStorage|sessionStorage|indexedDB|fetch)\b/);
});
