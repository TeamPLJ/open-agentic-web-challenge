import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkPublicList } from "../judge.mjs";

// 명세 R01.json의 tests 배열을 그대로 옮긴 자료입니다. 기대값은 바꾸지 않습니다.
const specCases = JSON.parse(
  readFileSync(new URL("./fixtures/r01.tests.json", import.meta.url), "utf8"),
);

const SOCIAL = { name: "SOCIAL", front_man: "SocialAgent", hocon: "social.network.json" };
const INVALID = { state: "INVALID" };
// 매번 새 가상 자료로 시작합니다 (독립 시험).
const base = () => ({ networks: [{ ...SOCIAL }], https: true, cors: true });

// 판정 함수가 네트워크 호출을 하지 않는지 확인하려고 fetch를 막아 둡니다.
let originalFetch;
beforeEach(() => {
  originalFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error("판정 함수에서 금지된 네트워크 호출");
  };
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("명세 시험 (R01.json tests)", () => {
  for (const { scenario, input, expected } of specCases) {
    test(scenario, () => {
      assert.deepStrictEqual(checkPublicList(structuredClone(input)), expected);
    });
  }
});

describe("새 반례", () => {
  const cases = [
    ["https가 거짓", { ...base(), https: false }],
    ["https가 문자열 \"true\"", { ...base(), https: "true" }],
    ["cors가 숫자 1", { ...base(), cors: 1 }],
    ["https 키 없음", { networks: [{ ...SOCIAL }], cors: true }],
    ["name 공백", { ...base(), networks: [{ ...SOCIAL, name: "  " }] }],
    ["hocon 빈 문자열", { ...base(), networks: [{ ...SOCIAL, hocon: "" }] }],
    ["hocon 누락", { ...base(), networks: [{ name: "SOCIAL", front_man: "SocialAgent" }] }],
    ["front_man이 탭과 줄바꿈뿐", { ...base(), networks: [{ ...SOCIAL, front_man: "\t\n" }] }],
    ["front_man이 숫자", { ...base(), networks: [{ ...SOCIAL, front_man: 7 }] }],
    ["front_man이 null", { ...base(), networks: [{ ...SOCIAL, front_man: null }] }],
    [
      "이름만 같고 나머지가 다른 중복",
      {
        ...base(),
        networks: [{ ...SOCIAL }, { name: "SOCIAL", front_man: "OtherAgent", hocon: "other.network.json" }],
      },
    ],
    [
      "정상 항목 뒤에 진입점 누락 항목",
      { ...base(), networks: [{ ...SOCIAL }, { name: "VIDEO", hocon: "video.network.json" }] },
    ],
    ["networks가 객체", { ...base(), networks: { ...SOCIAL } }],
    ["networks 없음", { https: true, cors: true }],
    ["빈 networks (담당자 결정)", { ...base(), networks: [] }],
    ["networks 항목이 문자열", { ...base(), networks: ["SOCIAL"] }],
    ["networks 항목이 배열", { ...base(), networks: [["SOCIAL", "SocialAgent", "x.json"]] }],
    ["입력이 null", null],
    ["입력이 배열", [base()]],
    ["입력이 문자열", JSON.stringify(base())],
  ];
  for (const [label, input] of cases) {
    test(`${label} → INVALID`, () => {
      assert.deepStrictEqual(checkPublicList(input), INVALID);
    });
  }

  test("네트워크 21개 → INVALID (규격 M3 한도 20)", () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ ...SOCIAL, name: `N${i}` }));
    assert.deepStrictEqual(checkPublicList({ ...base(), networks: many }), INVALID);
  });

  test("네트워크 20개는 통과", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...SOCIAL, name: `N${i}` }));
    assert.deepStrictEqual(checkPublicList({ ...base(), networks: many }), { networks: many });
  });

  test("이름이 다른 여러 네트워크는 순서대로 통과", () => {
    const video = { name: "VIDEO", front_man: "VideoAgent", hocon: "video.network.json" };
    assert.deepStrictEqual(checkPublicList({ ...base(), networks: [{ ...SOCIAL }, video] }), {
      networks: [SOCIAL, video],
    });
  });

  test("대소문자가 다른 이름은 다른 네트워크로 봄", () => {
    const lower = { ...SOCIAL, name: "social" };
    assert.deepStrictEqual(checkPublicList({ ...base(), networks: [{ ...SOCIAL }, lower] }), {
      networks: [SOCIAL, lower],
    });
  });
});

describe("인계 규칙", () => {
  test("명세 밖 필드는 공개 목록에 넣지 않음", () => {
    const input = { ...base(), networks: [{ ...SOCIAL, api_key: "sk-secret", extra: 1 }], note: "x" };
    assert.deepStrictEqual(checkPublicList(input), { networks: [SOCIAL] });
  });

  test("INVALID에는 networks를 붙이지 않음", () => {
    const result = checkPublicList({ ...base(), cors: false });
    assert.deepStrictEqual(Object.keys(result), ["state"]);
  });

  test("입력을 바꾸지 않고, 결과를 바꿔도 입력에 영향 없음", () => {
    const input = base();
    const snapshot = structuredClone(input);
    const result = checkPublicList(input);
    assert.deepStrictEqual(input, snapshot);
    result.networks[0].name = "CHANGED";
    assert.equal(input.networks[0].name, "SOCIAL");
  });

  test("값은 다듬지 않고 그대로 전달", () => {
    const padded = { ...SOCIAL, front_man: " SocialAgent " };
    assert.deepStrictEqual(checkPublicList({ ...base(), networks: [padded] }), { networks: [padded] });
  });
});

describe("금지된 호출과 저장", () => {
  test("판정 모듈은 아무것도 import하지 않음 (네트워크·파일·프로세스 접근 없음)", () => {
    const source = readFileSync(new URL("../judge.mjs", import.meta.url), "utf8");
    assert.doesNotMatch(source, /^\s*import\s/m);
    assert.doesNotMatch(source, /\b(fetch|require|process|console|localStorage|document)\b/);
  });
});
