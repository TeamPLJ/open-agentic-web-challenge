import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkNetworkDefinition } from "../judge.mjs";
import { judgeCounterexamples } from "./cases.mjs";

// 명세 원본(R02.json)의 tests를 그대로 씁니다. 기대값을 이 파일에서 다시 적지 않습니다.
const spec = JSON.parse(readFileSync(new URL("./fixtures/R02.json", import.meta.url), "utf8"));

describe("R02 명세 시험 (R02.json tests 그대로)", () => {
  test("명세 시험은 6건이다", () => {
    assert.equal(spec.tests.length, 6);
  });
  for (const { scenario, input, expected } of spec.tests) {
    test(scenario, () => {
      assert.deepEqual(checkNetworkDefinition(structuredClone(input)), expected);
    });
  }
});

describe("R02 새 반례 (정상 입력에서 한 칸만 바꿈)", () => {
  for (const { scenario, input, expected } of judgeCounterexamples(spec.tests[0].input)) {
    test(scenario, () => {
      assert.deepEqual(checkNetworkDefinition(input), expected);
    });
  }
});

describe("R02 출력 형식", () => {
  test("성공 출력은 명세의 두 칸(start, available)만 가진다", () => {
    const output = checkNetworkDefinition({ ...structuredClone(spec.tests[0].input), extra: 1 });
    assert.deepEqual(Object.keys(output).sort(), Object.keys(spec.exampleTypes.output).sort());
    assert.equal(typeof output.start, "string");
    assert.ok(output.available.every((name) => typeof name === "string"));
  });

  test("거절 출력은 state 한 칸뿐이고 start·available을 붙이지 않는다", () => {
    const output = checkNetworkDefinition({ ...structuredClone(spec.tests[0].input), code: true });
    assert.deepEqual(Object.keys(output), ["state"]);
  });

  test("입력을 바꾸지 않고, 출력 배열은 입력과 다른 객체다", () => {
    const input = structuredClone(spec.tests[0].input);
    const before = structuredClone(input);
    const output = checkNetworkDefinition(input);
    assert.deepEqual(input, before);
    output.available.push("EVIL");
    assert.deepEqual(input.peers, before.peers);
  });

  test("같은 입력이면 매번 같은 결과다", () => {
    const input = spec.tests[0].input;
    assert.deepEqual(checkNetworkDefinition(input), checkNetworkDefinition(input));
  });

  test("입력 칸 이름이 명세 exampleTypes.input과 같다", async () => {
    const { INPUT_FIELDS } = await import("../judge.mjs");
    assert.deepEqual([...INPUT_FIELDS].sort(), Object.keys(spec.exampleTypes.input).sort());
  });
});
