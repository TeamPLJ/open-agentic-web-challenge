import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkDefinitionSchema, checkPublicNetworks, checkNetworkDefinition, toDefinitionInput } from "../index.mjs";
import { schemaCases, schemaCaseDefinition, virtualDeskDefinition, DESK_ENTRY } from "./cases.mjs";

const spec = JSON.parse(readFileSync(new URL("./fixtures/R02.json", import.meta.url), "utf8"));
const rules = (problems, level) => [...new Set(problems.filter((p) => p.level === level).map((p) => p.rule))].sort();

describe("스키마 검증: 지시문·허용 규칙·입출력 스키마", () => {
  for (const schemaCase of schemaCases()) {
    test(schemaCase.scenario, () => {
      const { valid, problems } = checkDefinitionSchema(schemaCaseDefinition(schemaCase), { front: "Intake" });
      assert.equal(valid, schemaCase.valid, JSON.stringify(problems));
      assert.deepEqual(rules(problems, "FAIL"), [...schemaCase.fails].sort());
      for (const warn of schemaCase.warns ?? []) assert.ok(rules(problems, "WARN").includes(warn), `WARN ${warn}`);
      if (Array.isArray(schemaCase.warns) && schemaCase.warns.length === 0) assert.deepEqual(rules(problems, "WARN"), []);
    });
  }

  test("문제 기록에는 정의 속 값이 들어가지 않는다", () => {
    const definition = virtualDeskDefinition();
    definition.tools[1].instructions = { key: "sk-ant-THIS-IS-A-FAKE-KEY-123456" };
    definition.tools[0].allow = { to_downstream: { sly_data: "sk-proj-ANOTHER-FAKE-KEY-1234567890" } };
    const { valid, problems } = checkDefinitionSchema(definition, { front: "Intake" });
    assert.equal(valid, false);
    assert.doesNotMatch(JSON.stringify(problems), /sk-/);
  });

  test("정의를 바꾸지 않는다", () => {
    const definition = virtualDeskDefinition();
    const before = structuredClone(definition);
    checkDefinitionSchema(definition, { front: "Intake" });
    assert.deepEqual(definition, before);
  });

  test("front를 주지 않으면 진입 에이전트 지시문 검사는 건너뛴다 (R03 상대 정의 등)", () => {
    const definition = virtualDeskDefinition();
    delete definition.tools[0].instructions;
    assert.equal(checkDefinitionSchema(definition).valid, true);
  });
});

describe("스키마 검증과 판정의 연결 (checkPublicNetworks)", () => {
  const run = (definition) =>
    checkPublicNetworks({ networks: [{ ...DESK_ENTRY }] }, { "desk.network.json": definition })[0];

  test("명세 판정 함수는 스키마 검증과 무관하게 그대로다: 명세 시험 6건 통과", () => {
    for (const { input, expected } of spec.tests) assert.deepEqual(checkNetworkDefinition(structuredClone(input)), expected);
  });

  test("판정은 통과해도 스키마가 FAIL이면 정의 거절", () => {
    const definition = virtualDeskDefinition();
    definition.tools[4].function.parameters.type = "string";
    assert.deepEqual(checkNetworkDefinition(toDefinitionInput({ ...DESK_ENTRY }, { "desk.network.json": definition }).input), {
      start: "Intake",
      available: ["SOCIAL", "VIDEO"],
    });
    const result = run(definition);
    assert.deepEqual(result.output, { state: "INVALID" });
    assert.deepEqual(result.peerRefs, []);
    assert.deepEqual(rules(result.problems, "FAIL"), ["parameters.type"]);
  });

  test("스키마 WARN만 있으면 통과하고 문제는 함께 돌려준다", () => {
    const definition = virtualDeskDefinition();
    delete definition.tools[2].instructions;
    const result = run(definition);
    assert.deepEqual(result.output, { start: "Intake", available: ["SOCIAL", "VIDEO"] });
    assert.deepEqual(rules(result.problems, "WARN"), ["instructions.missing", "peer.same_site"]);
  });

  test("스키마는 통과해도 판정이 거절하면 정의 거절", () => {
    const definition = virtualDeskDefinition();
    definition.tools[1].tools = ["Reviewer"];
    const result = run(definition);
    assert.equal(checkDefinitionSchema(definition, { front: "Intake" }).valid, true);
    assert.deepEqual(result.output, { state: "INVALID" });
  });

  test("진입 에이전트에 지시문이 없으면 판정은 통과해도 정의 거절", () => {
    const definition = virtualDeskDefinition();
    delete definition.tools[0].instructions;
    assert.equal(toDefinitionInput({ ...DESK_ENTRY }, { "desk.network.json": definition }).input.agents[0], "Intake");
    assert.deepEqual(run(definition).output, { state: "INVALID" });
  });
});
