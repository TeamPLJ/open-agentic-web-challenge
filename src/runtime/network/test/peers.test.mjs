// 협력 사이트와 플랫폼 도구 형식 규칙. 공개 진입 함수 checkPublicNetworks로만 봅니다.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { checkPublicNetworks } from "../index.mjs";
import { virtualDeskDefinition, mcpStyleDeskDefinition, DESK_ENTRY } from "./cases.mjs";

const SOCIAL = "https://peer.example/agents/SOCIAL";
const VIDEO = "https://peer.example/agents/VIDEO";

const agent = (definition, name) => definition.tools.find((entry) => entry.name === name);

// 가상 DESK의 협력 사이트 참조를 모두 지우고 peers로 바꿉니다.
function desk(peers, change = () => {}) {
  const definition = virtualDeskDefinition();
  for (const entry of definition.tools) {
    if (entry.tools) entry.tools = entry.tools.filter((ref) => !(typeof ref === "string" && ref.startsWith("/")));
  }
  (agent(definition, "Planner").tools ??= []).push(...peers);
  change(definition);
  return definition;
}

function run(definition, front_man = DESK_ENTRY.front_man) {
  const network = { ...DESK_ENTRY, front_man };
  return checkPublicNetworks({ networks: [network] }, { [network.hocon]: definition })[0];
}

const warnings = (problems, rule) => problems.filter((p) => p.level === "WARN" && p.rule === rule);

describe("협력 사이트 형식", () => {
  test("전체 https 주소는 경고 없이 available에 들어간다", () => {
    const { output, problems } = run(desk([SOCIAL, VIDEO]));
    assert.deepEqual(output, { start: "Intake", available: ["SOCIAL", "VIDEO"] });
    assert.deepEqual(problems, []);
  });

  test("/name 형식은 경고와 함께 통과한다", () => {
    const { output, problems } = run(desk([SOCIAL, "/VIDEO"]));
    assert.deepEqual(output, { start: "Intake", available: ["SOCIAL", "VIDEO"] });
    assert.equal(warnings(problems, "peer.same_site").length, 1);
    assert.doesNotMatch(JSON.stringify(problems), /VIDEO/);
  });
});

describe("협력 사이트 중복", () => {
  test("두 번째부터 경고를 남기고 available에는 처음 나온 순서로 한 번만 넣는다", () => {
    const { output, problems } = run(desk([VIDEO, SOCIAL, VIDEO]));
    assert.deepEqual(output, { start: "Intake", available: ["VIDEO", "SOCIAL"] });
    assert.deepEqual(warnings(problems, "peer.duplicate"), [
      { level: "WARN", rule: "peer.duplicate", path: "input.peers[2]" },
    ]);
  });
});

describe("이름이 같은 다른 사이트", () => {
  const OTHER = "https://other.example/agents/SOCIAL";

  test("중복이 아니라 peer.name_shared로 알리고, available에는 이름을 한 번만 넣는다", () => {
    const { output, problems } = run(desk([SOCIAL, OTHER]));
    assert.deepEqual(output, { start: "Intake", available: ["SOCIAL"] });
    assert.deepEqual(problems, [{ level: "WARN", rule: "peer.name_shared", path: "input.peers[1]" }]);
  });

  test("그 뒤에 같은 사이트가 다시 나오면 peer.duplicate다", () => {
    const { problems } = run(desk([SOCIAL, OTHER, `${SOCIAL}/`]));
    assert.deepEqual(problems.map(({ rule, path }) => [rule, path]), [
      ["peer.name_shared", "input.peers[1]"],
      ["peer.duplicate", "input.peers[2]"],
    ]);
  });
});

describe("http 협력 사이트", () => {
  test("통과시키되 peer.not_https로 알린다", () => {
    const { output, problems } = run(desk(["http://peer.example/agents/SOCIAL", VIDEO]));
    assert.deepEqual(output, { start: "Intake", available: ["SOCIAL", "VIDEO"] });
    assert.deepEqual(problems, [{ level: "WARN", rule: "peer.not_https", path: "input.peers[0]" }]);
  });
});

describe("front_man 위치", () => {
  test("첫 항목이 아니면 경고와 함께 통과한다", () => {
    const { output, problems } = run(desk([SOCIAL]), "Planner");
    assert.deepEqual(output, { start: "Planner", available: ["SOCIAL"] });
    assert.deepEqual(warnings(problems, "front.not_first"), [
      { level: "WARN", rule: "front.not_first", path: "input.front" },
    ]);
  });
});

describe("links.json 심볼", () => {
  // 공개 정의에서 형식이 맞는 심볼: 정의의 links(이름 → 주소)나 link_slots에 선언한 이름입니다 (검사기 network.references).
  for (const [scenario, declare] of [
    ["link_slots에 선언", (d) => (d.link_slots = { transit: { callers: ["Planner"] } })],
    ["links에 선언", (d) => (d.links = { transit: "https://peer.example/agents/transit" })],
  ]) {
    test(`${scenario}한 심볼은 통과하고, 해석하지 않으므로 available에 넣지 않는다`, () => {
      const { output, problems } = run(desk([SOCIAL, "transit"], declare));
      assert.deepEqual(output, { start: "Intake", available: ["SOCIAL"] });
      assert.deepEqual(problems, []);
    });
  }

  for (const [scenario, declare] of [
    ["어디에도 선언하지 않은 이름", () => {}],
    ["links 값이 주소 문자열이 아닌 이름", (d) => (d.links = { transit: 1 })],
    ["link_slots가 객체가 아닌 정의", (d) => (d.link_slots = "transit")],
    ["상속 속성", (d) => (d.link_slots = {})],
  ]) {
    test(`${scenario}은 거절한다`, () => {
      const name = scenario === "상속 속성" ? "constructor" : "transit";
      const { output } = run(desk([name], declare));
      assert.deepEqual(output, { state: "INVALID" });
    });
  }

  test("이름 규칙에 맞지 않는 심볼은 선언해도 거절한다", () => {
    const { output } = run(desk(["my transit"], (d) => (d.link_slots = { "my transit": {} })));
    assert.deepEqual(output, { state: "INVALID" });
  });
});

describe("자기 자신과 협력 사이트 없음", () => {
  test("협력 사이트가 없으면 available은 빈 목록이다", () => {
    const { output, problems } = run(desk([]));
    assert.deepEqual(output, { start: "Intake", available: [] });
    assert.deepEqual(problems, []);
  });

  // R02는 거르지 않으므로 자기 네트워크 이름도 그대로 냅니다. 거르는 것은 R03입니다.
  for (const self of ["/DESK", "https://desk.example/DESK"]) {
    test(`자기 자신(${self})도 협력 사이트로 그대로 낸다`, () => {
      assert.deepEqual(run(desk([self, SOCIAL])).output, { start: "Intake", available: ["DESK", "SOCIAL"] });
    });
  }
});

describe("플랫폼 도구와 사이트 동작", () => {
  test("플랫폼 도구를 MCP 서술자로 적은 정의는 통과한다", () => {
    const { output, problems } = run(mcpStyleDeskDefinition());
    assert.equal(output.start, "Intake");
    assert.deepEqual(problems.filter((p) => p.level === "FAIL"), []);
  });

  // 검사기가 받는 형식은 경고가 아니라 거절 사유로 남깁니다.
  for (const action of ["website_find_trips", "action:find_trips", "site_action:find_trips", "site_action_find_trips"]) {
    test(`사이트 동작 ${action}은 사이트 동작 사유로 거절한다`, () => {
      const { output, problems } = run(desk([action]));
      assert.deepEqual(output, { state: "INVALID" });
      assert.deepEqual(
        problems.filter((p) => p.level === "FAIL").map((p) => [p.rule, p.path]),
        [["reference.site_action", "input.references[2]"]],
      );
    });
  }

  test("website_로 시작해도 선언한 에이전트 이름이면 내부 참조다", () => {
    const definition = desk(["website_helper"], (d) => d.tools.push({ name: "website_helper", instructions: "돕습니다." }));
    assert.equal(run(definition).output.start, "Intake");
  });
});
