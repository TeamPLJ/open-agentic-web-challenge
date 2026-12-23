import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { lookupPeerNetwork } from "../index.mjs";
import { REDIRECT_MESSAGE } from "../redirect.mjs";

// 이슈 #30 케이스 1의 전체 입력. 매번 새 가상 자료로 시작합니다.
const base = () => ({
  networks: [{ name: "SOCIAL", front_man: "SocialAgent", hocon: "social.network.json" }],
  requested: "SOCIAL",
  consent: true,
  cookies: false,
  origin: "https://social.example",
  approved: "https://social.example",
  redirect: "",
});

// 가짜 요청 함수로 접촉 횟수를 셉니다. 전역 fetch도 같은 계수기로 막아 둡니다.
// answer는 정의 파일 요청에 돌려줄 가짜 응답입니다. 기본은 리디렉션 없는 200입니다.
let calls;
let sent;
let answer;
let originalFetch;
const request = async (url, init) => {
  calls += 1;
  sent = { url: String(url), init };
  return answer;
};
beforeEach(() => {
  calls = 0;
  sent = undefined;
  answer = new Response("{}");
  originalFetch = globalThis.fetch;
  globalThis.fetch = request;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const run = (change = {}) => lookupPeerNetwork({ ...base(), ...change }, { request });

describe("이슈 케이스", () => {
  test("1 정상: 요청한 이름과 정의 위치를 돌려준다", async () => {
    const { result } = await run();
    assert.deepStrictEqual(result, { network: "SOCIAL", definition: "social.network.json" });
    assert.equal(calls, 1);
  });
});

const INVALID = { state: "INVALID" };
const STOP = { state: "STOP", calls: 0 };
const network = (change = {}) => ({ ...base().networks[0], ...change });

describe("정확한 이름 조회", () => {
  test("이슈 3 경계: 소문자 social은 INVALID", async () => {
    assert.deepStrictEqual(await run({ requested: "social" }), {
      result: INVALID,
      reason: "NAME_NOT_FOUND",
    });
  });

  test("일부만 맞는 이름은 다른 항목으로 대체하지 않는다", async () => {
    for (const requested of ["SOC", "SOCIAL2", " SOCIAL", "VIDEO"]) {
      assert.deepStrictEqual((await run({ requested })).result, INVALID, requested);
    }
  });

  test("목록의 뒤쪽에 있어도 이름이 같은 항목을 고른다", async () => {
    const networks = [network({ name: "social", hocon: "lower.json" }), network()];
    assert.deepStrictEqual((await run({ networks })).result, {
      network: "SOCIAL",
      definition: "social.network.json",
    });
  });

  test("같은 이름이 두 번 있으면 INVALID (요청한 이름이 아니어도)", async () => {
    const video = network({ name: "VIDEO" });
    for (const networks of [[network(), network({ hocon: "b.json" })], [network(), video, video]]) {
      assert.deepStrictEqual(await run({ networks }), {
        result: INVALID,
        reason: "DUPLICATE_NAME",
      });
    }
  });
});

describe("접속 전 동의 확인", () => {
  const cases = [
    ["이슈 4: 동의 거절", { consent: false }, "NO_CONSENT"],
    ["이슈 5: 쿠키 요청", { cookies: true }, "COOKIES_REQUESTED"],
    ["승인 출처가 다른 호스트", { approved: "https://other.example" }, "ORIGIN_NOT_APPROVED"],
    ["승인 출처가 다른 scheme", { approved: "http://social.example" }, "ORIGIN_NOT_APPROVED"],
    ["승인 출처가 다른 port", { approved: "https://social.example:8443" }, "ORIGIN_NOT_APPROVED"],
    ["아직 승인한 출처가 없음", { approved: "" }, "ORIGIN_NOT_APPROVED"],
    ["요청 출처가 바뀜", { origin: "https://other.example" }, "ORIGIN_NOT_APPROVED"],
    ["동의 거절은 이름 불일치보다 먼저", { consent: false, requested: "social" }, "NO_CONSENT"],
  ];
  for (const [title, change, reason] of cases) {
    test(`${title}: STOP, 접촉 0회`, async () => {
      assert.deepStrictEqual(await run(change), { result: STOP, reason });
      assert.equal(calls, 0);
    });
  }
});

describe("입력 형식", () => {
  const without = (field) => {
    const input = base();
    delete input[field];
    return input;
  };
  const cases = [
    ["입력이 null", null],
    ["입력이 배열", []],
    ...Object.keys(base()).map((field) => [`${field} 없음`, without(field)]),
    ["networks가 객체", { ...base(), networks: {} }],
    ["networks 항목이 null", { ...base(), networks: [null] }],
    ["name이 공백", { ...base(), networks: [network(), network({ name: " " })] }],
    ["front_man이 숫자", { ...base(), networks: [network({ front_man: 1 })] }],
    ["hocon이 빈 문자열", { ...base(), networks: [network({ hocon: "" })] }],
    ["requested가 빈 문자열", { ...base(), requested: "" }],
    ["consent가 문자열 \"false\"", { ...base(), consent: "false" }],
    ["cookies가 숫자 0", { ...base(), cookies: 0 }],
    ["approved가 null", { ...base(), approved: null }],
    ["redirect가 null", { ...base(), redirect: null }],
    ["origin이 URL이 아님", { ...base(), origin: "social.example", approved: "social.example" }],
    ["origin에 경로가 있음", { ...base(), origin: "https://social.example/a" }],
    ["origin이 불투명 출처", { ...base(), origin: "null", approved: "null" }],
  ];
  for (const [title, input] of cases) {
    test(`${title}: INVALID, 접촉 0회`, async () => {
      assert.deepStrictEqual(await lookupPeerNetwork(input, { request }), {
        result: INVALID,
        reason: "BAD_INPUT",
      });
      assert.equal(calls, 0);
    });
  }
});

// 고른 항목의 hocon만 바꿔 돌립니다.
const runAt = (hocon, change = {}) => run({ networks: [network({ hocon })], ...change });

describe("정의 주소 검사", () => {
  test("이슈 6: 다른 출처의 절대 주소는 STOP, 접촉 0회", async () => {
    assert.deepStrictEqual(await runAt("https://other.example/x.json"), {
      result: STOP,
      reason: "DEFINITION_CROSS_ORIGIN",
    });
    assert.equal(calls, 0);
  });

  const stops = [
    ["이슈 7: // 주소", "//other.example/a", "DEFINITION_PROTOCOL_RELATIVE"],
    ["//는 승인 출처를 가리켜도", "//social.example/a", "DEFINITION_PROTOCOL_RELATIVE"],
    ["이슈 8: http 주소", "http://social.example/q", "DEFINITION_NOT_HTTPS"],
  ];
  for (const [title, hocon, reason] of stops) {
    test(`${title}: STOP, 접촉 0회`, async () => {
      assert.deepStrictEqual(await runAt(hocon), { result: STOP, reason });
      assert.equal(calls, 0);
    });
  }

  test("/로 시작하는 주소는 애매해서 INVALID, 접촉 0회", async () => {
    for (const hocon of ["/social.network.json", "/"]) {
      assert.deepStrictEqual(
        await runAt(hocon),
        { result: INVALID, reason: "DEFINITION_ROOT_RELATIVE" },
        hocon,
      );
    }
    assert.equal(calls, 0);
  });

  // URL 해석기는 앞 공백과 탭·개행을 버리고 \를 /로 읽습니다. 그렇게 읽은 모양으로 판정합니다.
  test("//와 /를 다르게 적어도 같은 판정", async () => {
    for (const hocon of ["\\\\other.example/a", "/\\other.example/a", " //social.example/a", "/\t/social.example/a"]) {
      assert.deepStrictEqual(
        await runAt(hocon),
        { result: STOP, reason: "DEFINITION_PROTOCOL_RELATIVE" },
        JSON.stringify(hocon),
      );
    }
    for (const hocon of ["\\social.network.json", " /social.network.json", "\n/a"]) {
      assert.deepStrictEqual((await runAt(hocon)).result, INVALID, JSON.stringify(hocon));
    }
    assert.equal(calls, 0);
  });

  test("URL로 해석할 수 없는 값은 INVALID", async () => {
    assert.deepStrictEqual(await runAt("https://[bad"), {
      result: INVALID,
      reason: "DEFINITION_BAD_URL",
    });
    assert.equal(calls, 0);
  });

  test("승인 출처 안의 주소는 통과하고 적힌 값 그대로 돌려준다", async () => {
    for (const hocon of [
      "./social.network.json",
      "defs/social.network.json",
      "../social.network.json",
      "https://social.example/defs/social.network.json",
      "https://social.example:443/social.network.json",
    ]) {
      assert.deepStrictEqual(
        (await runAt(hocon)).result,
        { network: "SOCIAL", definition: hocon },
        hocon,
      );
      assert.equal(sent.url, new URL(hocon, "https://social.example/").href);
    }
  });

  test("승인한 출처 자체가 http면 상대 경로도 STOP", async () => {
    const insecure = "http://social.example";
    assert.deepStrictEqual(await run({ origin: insecure, approved: insecure }), {
      result: STOP,
      reason: "DEFINITION_NOT_HTTPS",
    });
    assert.equal(calls, 0);
  });
});

describe("리디렉션", () => {
  test("이슈 2: 입력 redirect가 있으면 STOP, 접촉 0회", async () => {
    assert.deepStrictEqual(await run({ redirect: "https://other.example" }), {
      result: STOP,
      reason: "REDIRECT_REPORTED",
    });
    assert.equal(calls, 0);
  });

  test("리디렉션을 따르지 않는 방식으로 정의 주소를 요청한다", async () => {
    await run();
    assert.equal(sent.url, "https://social.example/social.network.json");
    assert.equal(sent.init.redirect, "manual");
  });

  const elsewhere = (location) => new Response(null, { status: 302, headers: { location } });
  const redirects = [
    // 브라우저의 manual 요청은 대상 주소를 가린 응답을 줍니다.
    ["브라우저의 불투명 리디렉션 응답", { type: "opaqueredirect", status: 0 }],
    ["다른 출처로", elsewhere("https://other.example/x.json")],
    ["같은 출처 안에서", elsewhere("https://social.example/moved.json")],
    ...[301, 303, 307, 308].map((status) => [`상태 ${status}`, { status }]),
    ["이미 따라간 응답", { status: 200, redirected: true }],
  ];
  for (const [title, response] of redirects) {
    test(`${title}: STOP, 요청 1회로 끝`, async () => {
      answer = response;
      assert.deepStrictEqual(await run(), { result: STOP, reason: "REDIRECT_RESPONSE" });
      assert.equal(calls, 1);
    });
  }

  test("안내 문구는 대상 주소를 보여 주지 않는다고 알린다", () => {
    assert.equal(
      REDIRECT_MESSAGE,
      "Stopped because a redirect occurred. The destination address cannot be seen in this browser.",
    );
  });
});
