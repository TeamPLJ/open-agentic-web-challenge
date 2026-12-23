import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createPeerSession } from "../session.mjs";
import { REDIRECT_MESSAGE } from "../redirect.mjs";

const SITE = "https://social.example";
const STOP = { state: "STOP", calls: 0 };
const FOUND = { network: "SOCIAL", definition: "social.network.json" };
const base = () => ({
  networks: [{ name: "SOCIAL", front_man: "SocialAgent", hocon: "social.network.json" }],
  requested: "SOCIAL",
  consent: true,
  cookies: false,
  origin: SITE,
  approved: SITE,
  redirect: "",
});

let calls;
let contacted; // 요청이 나간 모든 주소의 출처
let approved; // 그 시험에서 사용자가 승인한 출처
const request = async (url) => {
  calls += 1;
  contacted.push(new URL(url).origin);
  return new Response("{}");
};
beforeEach(() => {
  calls = 0;
  contacted = [];
  approved = [SITE];
});
// 멈추더라도 승인하지 않은 출처로는 요청이 나가지 않아야 합니다.
afterEach(() => {
  assert.deepStrictEqual(contacted.filter((origin) => !approved.includes(origin)), []);
});

const approvedSession = (options) => {
  const session = createPeerSession(options);
  session.approve(SITE);
  return session;
};
const run = (session, change = {}) => session.lookup({ ...base(), ...change }, { request });

describe("승인 폐기", () => {
  test("승인한 출처는 진입점 결과를 그대로 받는다", async () => {
    assert.deepStrictEqual(await run(approvedSession()), { result: FOUND });
  });

  test("설정이 바뀌면 입력에 남은 이전 승인으로는 통과하지 못한다", async () => {
    const session = approvedSession();
    session.changeSettings();
    const { result, reason } = await run(session);
    assert.deepStrictEqual(result, STOP);
    assert.equal(reason, "SETTINGS_CHANGED");
    assert.equal(calls, 0);
  });
});

describe("동의 변경", () => {
  test("동의를 철회하면 다시 승인할 때까지 STOP", async () => {
    const session = approvedSession();
    session.withdrawConsent();
    assert.equal((await run(session)).reason, "CONSENT_WITHDRAWN");
    assert.deepStrictEqual((await run(session)).result, STOP);
    session.approve(SITE);
    assert.deepStrictEqual(await run(session), { result: FOUND });
    assert.equal(calls, 1);
  });

  test("입력의 consent가 false거나 cookies가 true면 이전 승인도 폐기한다", async () => {
    for (const [change, after] of [
      [{ consent: false }, "CONSENT_WITHDRAWN"],
      [{ cookies: true }, "SETTINGS_CHANGED"],
    ]) {
      const session = approvedSession();
      await run(session, change);
      const { result, reason } = await run(session);
      assert.deepStrictEqual(result, STOP);
      assert.equal(reason, after);
    }
  });
});

describe("접속 출처 변경", () => {
  const other = "https://other.example";

  test("새 동의를 받을 때까지 STOP으로 기다린다", async () => {
    const session = approvedSession();
    // 입력이 새 출처를 승인됐다고 주장해도 세션은 믿지 않는다.
    for (const approved of [SITE, other]) {
      const { result, reason } = await run(session, { origin: other, approved });
      assert.deepStrictEqual(result, STOP);
      assert.equal(reason, "ORIGIN_CHANGED");
    }
    // 이전 출처로 돌아가도 이전 승인은 되살아나지 않는다.
    assert.deepStrictEqual((await run(session)).result, STOP);
    session.approve(other);
    approved.push(other);
    assert.deepStrictEqual((await run(session, { origin: other, approved: other })).result, FOUND);
    assert.equal(calls, 1);
  });

  test("형식이 틀린 입력은 승인을 폐기하지 않는다", async () => {
    const session = approvedSession();
    assert.equal((await run(session, { origin: "not a url" })).reason, "BAD_INPUT");
    assert.deepStrictEqual(await run(session), { result: FOUND });
  });
});

describe("조회 중의 변경", () => {
  const changes = [
    ["설정 변경", (session) => session.changeSettings(), "SETTINGS_CHANGED"],
    ["동의 철회", (session) => session.withdrawConsent(), "CONSENT_WITHDRAWN"],
    ["다른 출처 승인", (session) => session.approve("https://other.example"), "ORIGIN_CHANGED"],
  ];

  test("조회를 시작한 뒤 바뀌면 결과를 버린다", async () => {
    for (const [title, change, expected] of changes) {
      const session = approvedSession();
      const pending = run(session);
      change(session);
      const { result, reason } = await pending;
      assert.deepStrictEqual(result, STOP, title);
      assert.equal(reason, expected, title);
    }
  });

  test("조회를 시작한 뒤에 받은 승인은 늦게 끝난 조회가 폐기하지 않는다", async () => {
    const other = "https://other.example";
    const stale = [
      ["승인 없이 시작", () => createPeerSession(), {}],
      ["승인 없이 시작, 동의 거절", () => createPeerSession(), { consent: false }],
      ["승인 없이 시작, 쿠키 요청", () => createPeerSession(), { cookies: true }],
      ["다른 출처의 승인이 있을 때 시작", () => approvedSession(), { origin: other, approved: other }],
    ];
    for (const [title, start, change] of stale) {
      const session = start();
      const pending = run(session, change);
      session.approve(SITE);
      assert.deepStrictEqual((await pending).result, STOP, title);
      assert.deepStrictEqual(await run(session), { result: FOUND }, title);
    }
  });

  // 요청을 보내는 진입점을 흉내 냅니다.
  const contacting = async (input, options) => {
    await null;
    await options.request(input.origin);
    return { result: FOUND };
  };

  test("요청 직전에 바뀌었으면 접촉하지 않는다", async () => {
    for (const [title, change] of changes) {
      const session = approvedSession({ lookup: contacting });
      const pending = run(session);
      change(session);
      assert.deepStrictEqual((await pending).result, STOP, title);
      assert.equal(calls, 0, title);
    }
  });

  test("같은 출처를 다시 승인하는 것은 변경이 아니다", async () => {
    const session = approvedSession();
    const pending = run(session);
    session.approve(SITE);
    assert.deepStrictEqual(await pending, { result: FOUND });
  });

  test("바뀌지 않았으면 요청을 그대로 보낸다", async () => {
    assert.deepStrictEqual(await run(approvedSession({ lookup: contacting })), { result: FOUND });
    assert.equal(calls, 1);
  });
});

describe("화면에 보일 이유", () => {
  test("멈추거나 거부하면 영어 문구를 함께 준다", async () => {
    const changed = approvedSession();
    changed.changeSettings();
    assert.equal(
      (await run(changed)).message,
      "Your settings changed, so the earlier approval was discarded. Approve this site again to continue.",
    );
    assert.equal(
      (await run(approvedSession(), { origin: "https://other.example" })).message,
      "The site to contact changed. Approve the new site to continue.",
    );
    assert.equal(
      (await run(approvedSession(), { requested: "social" })).message,
      "No partner network has exactly the requested name.",
    );
  });

  test("모든 이유에 문구가 있고, 같은 입력에는 같은 결과가 나온다", async () => {
    const reasons = [
      [{ consent: false }, "NO_CONSENT"],
      [{ cookies: true }, "COOKIES_REQUESTED"],
      [{ origin: "https://other.example" }, "ORIGIN_CHANGED"],
      [{ redirect: null }, "BAD_INPUT"],
      [{ requested: "VIDEO" }, "NAME_NOT_FOUND"],
      [{ networks: [...base().networks, ...base().networks] }, "DUPLICATE_NAME"],
    ];
    for (const [change, reason] of reasons) {
      const session = approvedSession();
      const first = await run(session, change);
      assert.equal(first.reason, reason);
      assert.match(first.message, /^[\x20-\x7e]+$/, reason);
      assert.deepStrictEqual(await run(session, change), first, reason);
    }
  });

  test("정의 주소에서 멈춘 이유도 따로 알려 준다", async () => {
    const generic = "Stopped before using the partner network.";
    for (const hocon of ["//other.example/a", "/a.json", "https://[", "http://social.example/q", "https://other.example/x"]) {
      const networks = [{ ...base().networks[0], hocon }];
      const { reason, message } = await run(approvedSession(), { networks });
      assert.match(reason, /^DEFINITION_/, hocon);
      assert.notEqual(message, generic, hocon);
    }
  });

  test("정의 파일을 받다가 멈춘 이유도 따로 알려 준다", async () => {
    const answers = [
      () => new Response("x"),
      () => new Response('{"include":"a"}'),
      () => new Response("{}", { status: 404 }),
      () => Promise.reject(new TypeError("Failed to fetch")),
    ];
    const seen = [];
    for (const answer of answers) {
      const { reason, message } = await approvedSession().lookup(base(), { request: async () => answer() });
      seen.push(reason);
      assert.notEqual(message, "Stopped before using the partner network.", reason);
    }
    assert.deepStrictEqual(seen, [
      "DEFINITION_NOT_JSON",
      "DEFINITION_HAS_INCLUDE",
      "DEFINITION_HTTP_ERROR",
      "DEFINITION_FETCH_FAILED",
    ]);
    const credentials = [{ ...base().networks[0], hocon: "https://user:pw@social.example/a.json" }];
    const { message } = await run(approvedSession(), { networks: credentials });
    assert.notEqual(message, "Stopped before using the partner network.");
  });

  test("리디렉션으로 멈추면 리디렉션 안내 문구를 준다", async () => {
    const reported = await run(approvedSession(), { redirect: "https://other.example/q" });
    assert.deepStrictEqual(reported, { result: STOP, reason: "REDIRECT_REPORTED", message: REDIRECT_MESSAGE });
    assert.equal(calls, 0);

    const redirecting = async () => new Response(null, { status: 302 });
    assert.deepStrictEqual(await approvedSession().lookup(base(), { request: redirecting }), {
      result: STOP,
      reason: "REDIRECT_RESPONSE",
      message: REDIRECT_MESSAGE,
    });
  });

  test("성공에는 문구가 없다", async () => {
    assert.equal("message" in (await run(approvedSession())), false);
  });

  test("뒤 티켓이 더한 이유에도 빈 화면이 되지 않는다", async () => {
    const session = approvedSession({ lookup: async () => ({ result: STOP, reason: "NEW_REASON" }) });
    assert.equal((await run(session)).message, "Stopped before using the partner network.");
  });
});
