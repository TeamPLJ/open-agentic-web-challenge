// 공개 진입 함수 checkPublicNetworks에서 본 판정 결과와 거절 사유.
// 사유는 규칙 이름과 판정 입력 7칸 안의 위치만 담고, 정의 속 값은 담지 않습니다.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { checkPublicNetworks } from "../index.mjs";
import { virtualDeskDefinition, DESK_ENTRY, DESK_WARNINGS } from "./cases.mjs";

const agent = (definition, name) => definition.tools.find((entry) => entry.name === name);

function run({ front_man = DESK_ENTRY.front_man, change = () => {} } = {}) {
  const definition = virtualDeskDefinition();
  change(definition);
  const network = { ...DESK_ENTRY, front_man };
  return checkPublicNetworks({ networks: [network] }, { [network.hocon]: definition })[0];
}

// [시나리오, 바꾼 것, 규칙, 위치]
const REJECTED = [
  ["진입점 오타", { front_man: "Intkae" }, "front.not_agent", "input.front"],
  ["진입점이 도구", { front_man: "lookup_profile" }, "front.not_agent", "input.front"],
  ["진입점 대소문자만 다름", { front_man: "intake" }, "front.not_agent", "input.front"],
  ["진입점 앞 공백", { front_man: " Intake" }, "name.format", "input.front"],
  ["진입점 뒤 공백", { front_man: "Intake " }, "name.format", "input.front"],
  [
    "에이전트 이름 중복",
    { change: (d) => d.tools.push({ name: "Planner", instructions: "두 번째" }) },
    "name.duplicate",
    "input.agents[4]",
  ],
  [
    "도구 이름 중복",
    { change: (d) => d.tools.push({ name: "lookup_profile", toolbox: "lookup_profile" }) },
    "name.duplicate",
    "input.tools[1]",
  ],
  [
    "에이전트와 도구 이름 충돌",
    { change: (d) => d.tools.push({ name: "Intake", toolbox: "lookup_profile" }) },
    "name.duplicate",
    "input.tools[1]",
  ],
  [
    "에이전트 이름 형식",
    { change: (d) => (agent(d, "Drafter").name = "Draf ter") },
    "name.format",
    "input.agents[2]",
  ],
  [
    "에이전트 없음",
    { change: (d) => (d.tools = d.tools.filter((entry) => entry.toolbox)) },
    "agents.empty",
    "input.agents",
  ],
  [
    "선언되지 않은 참조",
    { change: (d) => (agent(d, "Planner").tools = ["Reviewer"]) },
    "reference.undeclared",
    "input.references[2]",
  ],
  [
    "환경 치환 남음",
    { change: (d) => (agent(d, "Planner").instructions = "${PLAN}") },
    "definition.unresolved",
    "input.resolved",
  ],
  [
    "실행 코드",
    { change: (d) => d.tools.push({ name: "calc", class: "calculator.Calculator" }) },
    "definition.code",
    "input.code",
  ],
];

describe("checkPublicNetworks: 거절에는 사유가 붙는다", () => {
  for (const [scenario, patch, rule, path] of REJECTED) {
    test(scenario, () => {
      const { output, problems } = run(patch);
      assert.deepEqual(output, { state: "INVALID" });
      assert.ok(
        problems.some((p) => p.level === "FAIL" && p.rule === rule && p.path === path),
        JSON.stringify(problems),
      );
    });
  }

  test("사유에는 정의 속 값이 들어가지 않는다", () => {
    const { problems } = run({ change: (d) => (agent(d, "Planner").tools = ["sk-proj-FAKE-SECRET-1234567890"]) });
    assert.ok(problems.length > 0);
    assert.doesNotMatch(JSON.stringify(problems), /sk-/);
  });

  test("인자 이름과 MCP 주소에 섞인 값도 사유에 들어가지 않는다", () => {
    const { problems } = run({
      change: (d) => {
        agent(d, "lookup_profile").function.parameters.properties = { alias: {}, "sk-proj-FAKE-SECRET-1234567890": "string" };
        agent(d, "Planner").tools = [{ url: "ftp://user:sk-proj-FAKE-SECRET@tools.example/mcp" }];
      },
    });
    assert.ok(
      problems.some((p) => p.rule === "schema.not_object" && p.path === "tools[4].function.parameters.properties[1]"),
      JSON.stringify(problems),
    );
    assert.doesNotMatch(JSON.stringify(problems), /sk-|alias|example/);
  });

  test("통과한 정의에는 거절 사유가 없다", () => {
    const { output, problems } = run();
    assert.deepEqual(output, { start: "Intake", available: ["SOCIAL", "VIDEO"] });
    assert.deepEqual(problems, DESK_WARNINGS);
  });
});
