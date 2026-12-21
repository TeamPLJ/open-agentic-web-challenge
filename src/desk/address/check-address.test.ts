import assert from "node:assert/strict";
import { test } from "node:test";
import { checkAddress } from "./check-address.ts";

const invalid = { state: "INVALID" };

// Spec cases (.scratch/D04/spec.md, 명세 시험 1–4).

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
