import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { lookupPeerNetwork, lookupPeerNetworkWithReason } from "../index.mjs";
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
let contacted; // 요청이 나간 모든 주소의 출처
let answer;
let originalFetch;
const request = async (url, init) => {
  calls += 1;
  contacted.push(new URL(url).origin);
  sent = { url: String(url), init };
  // 본문은 한 번만 읽히므로 매 요청에 복사본을 줍니다.
  return answer instanceof Response ? answer.clone() : answer;
};
beforeEach(() => {
  calls = 0;
  contacted = [];
  sent = undefined;
  answer = new Response("{}");
  originalFetch = globalThis.fetch;
  globalThis.fetch = request;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  // STOP의 calls: 0은 "새 출처 접촉 0회"입니다. 승인 출처에 요청한 뒤 멈추는 경우(리디렉션 응답,
  // HTTP 오류 등)는 있어도, 어떤 시험에서도 승인하지 않은 출처로는 요청이 나가지 않아야 합니다.
  assert.deepStrictEqual(contacted.filter((origin) => origin !== base().approved), []);
});

const run = (change = {}) => lookupPeerNetworkWithReason({ ...base(), ...change }, { request });

const INVALID = { state: "INVALID" };
const STOP = { state: "STOP", calls: 0 };
const network = (change = {}) => ({ ...base().networks[0], ...change });

// 첫 입력에서 적힌 최상위 값만 바꿉니다. 바꾸는 값과 기대 결과는 이슈 본문 그대로입니다.
const at = (hocon) => ({ networks: [{ name: "SOCIAL", front_man: "SocialAgent", hocon }] });
describe("이슈 케이스", () => {
  const cases = [
    ["1 정상", {}, { network: "SOCIAL", definition: "social.network.json" }, undefined, 1],
    ["2 예외: 리디렉션", { redirect: "https://other.example" }, STOP, "REDIRECT_REPORTED", 0],
    ["3 경계: 소문자 social", { requested: "social" }, INVALID, "NAME_NOT_FOUND", 0],
    ["4 출처 동의 거절", { consent: false }, STOP, "NO_CONSENT", 0],
    ["5 공개 파일에 쿠키 금지", { cookies: true }, STOP, "COOKIES_REQUESTED", 0],
    ["6 다른 출처의 절대 주소", at("https://other.example/x.json"), STOP, "DEFINITION_CROSS_ORIGIN", 0],
    ["7 // 주소", at("//other.example/a"), STOP, "DEFINITION_PROTOCOL_RELATIVE", 0],
    ["8 http 주소", at("http://social.example/q"), STOP, "DEFINITION_NOT_HTTPS", 0],
  ];
  for (const [title, change, result, reason, contacts] of cases) {
    test(title, async () => {
      // 공개 함수는 이슈의 출력 객체만 돌려주고, 이유 코드는 따로 받습니다.
      assert.deepStrictEqual(await lookupPeerNetwork({ ...base(), ...change }, { request }), result);
      assert.equal(calls, contacts);
      assert.equal((await run(change)).reason, reason);
    });
  }
});

describe("정확한 이름 조회", () => {
  test("일부만 맞는 이름은 다른 항목으로 대체하지 않는다", async () => {
    for (const requested of ["SOC", "SOCIAL2", " SOCIAL", "VIDEO"]) {
      assert.deepStrictEqual((await run({ requested })).result, INVALID, requested);
    }
  });

  test("대소문자만 다른 항목은 일치하지 않는다", async () => {
    for (const name of ["social", "Social"]) {
      assert.deepStrictEqual(
        await run({ networks: [network({ name })] }),
        { result: INVALID, reason: "NAME_NOT_FOUND" },
        name,
      );
    }
    assert.equal(calls, 0);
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
      assert.deepStrictEqual(await lookupPeerNetworkWithReason(input, { request }), {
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
  const stops = [
    ["//는 승인 출처를 가리켜도", "//social.example/a", "DEFINITION_PROTOCOL_RELATIVE"],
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

describe("정의 파일 받기", () => {
  test("쿠키·인증 정보·키 없이 요청한다", async () => {
    const key = "sk-test-model-key";
    const printed = [];
    const methods = ["log", "info", "warn", "error", "debug"];
    const originals = methods.map((method) => console[method]);
    methods.forEach((method) => (console[method] = (...args) => printed.push(args)));
    try {
      // 입력에 키가 섞여 들어와도 요청에는 실리지 않습니다.
      await run({ apiKey: key });
    } finally {
      methods.forEach((method, i) => (console[method] = originals[i]));
    }
    // 헤더를 하나도 더하지 않고, 브라우저의 쿠키·HTTP 인증·클라이언트 인증서와 Referer를 뺍니다.
    assert.deepStrictEqual(sent.init, { redirect: "manual", credentials: "omit", referrerPolicy: "no-referrer" });
    assert.equal(sent.url, "https://social.example/social.network.json");
    assert.deepStrictEqual(printed, []);
  });

  test("사용자 정보가 든 정의 주소는 STOP, 접촉 0회", async () => {
    for (const hocon of ["https://user:pw@social.example/a.json", "https://user@social.example/a.json", "https://:pw@social.example/a.json"]) {
      assert.deepStrictEqual(await runAt(hocon), { result: STOP, reason: "DEFINITION_HAS_CREDENTIALS" }, hocon);
    }
    assert.equal(calls, 0);
  });
});

describe("받은 정의 파일 검사", () => {
  const rejects = async (body, result, reason) => {
    answer = body instanceof Response || body.fails ? body : new Response(body);
    assert.deepStrictEqual(await run(), { result, reason }, String(body));
  };

  test("JSON이 아니면 INVALID", async () => {
    for (const body of ["", "<!doctype html>", "{", '{"a":1,}', 'include "base.conf"\n{}', "name = SOCIAL"]) {
      await rejects(body, INVALID, "DEFINITION_NOT_JSON");
    }
  });

  test("include 토큰이 있으면 깊이와 상관없이 INVALID", async () => {
    for (const body of [
      '{"include":"base.json"}',
      '{"tools":[{"name":"a","include":"https://other.example/x.json"}]}',
      '{"\\u0069nclude":"base.json"}',
    ]) {
      await rejects(body, INVALID, "DEFINITION_HAS_INCLUDE");
    }
    assert.equal(calls, 3);
  });

  test("설명 글 속의 include라는 단어는 토큰이 아니다", async () => {
    answer = new Response('{"instructions":"Always include the post URL.","includes":[]}');
    assert.deepStrictEqual((await run()).result, { network: "SOCIAL", definition: "social.network.json" });
  });

  test("받은 내용을 실행하지 않는다", async () => {
    // 코드는 JSON이 아니라 거부하고, 문자열 속 코드는 글자로만 남습니다.
    await rejects("globalThis.peerRan = true", INVALID, "DEFINITION_NOT_JSON");
    answer = new Response('{"tools":[{"name":"a","code":"globalThis.peerRan = true"}]}');
    await run();
    assert.equal("peerRan" in globalThis, false);
  });

  test("2xx가 아니면 본문이 JSON이어도 STOP", async () => {
    for (const status of [204, 401, 404, 500]) {
      const body = status === 204 ? null : "{}";
      const expected = status === 204 ? [INVALID, "DEFINITION_NOT_JSON"] : [STOP, "DEFINITION_HTTP_ERROR"];
      await rejects(new Response(body, { status }), ...expected);
    }
  });

  test("연결·CORS 오류와 본문 읽기 실패는 STOP, 예외를 던지지 않는다", async () => {
    const failed = { result: STOP, reason: "DEFINITION_FETCH_FAILED" };
    const offline = async (url, init) => {
      await request(url, init);
      throw new TypeError("Failed to fetch");
    };
    assert.deepStrictEqual(await lookupPeerNetworkWithReason(base(), { request: offline }), failed);
    answer = {
      ok: true,
      status: 200,
      text: async () => {
        throw new TypeError("network error");
      },
    };
    assert.deepStrictEqual(await run(), failed);
  });
});
