import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { toDefinitionInput, fromPublicList } from "../from-public-list.mjs";
import { checkPublicNetworks, checkNetworkDefinition } from "../index.mjs";
import { converterCases, virtualDeskDefinition, DESK_ENTRY, DESK_WARNINGS } from "./cases.mjs";

const spec = JSON.parse(readFileSync(new URL("./fixtures/R02.json", import.meta.url), "utf8"));
const deskDefinitions = () => ({ "desk.network.json": virtualDeskDefinition() });

describe("변환: R01 networks → R02 입력", () => {
  test("가상 DESK 정의를 변환하면 명세 정상 입력과 똑같다", () => {
    const { input } = toDefinitionInput({ ...DESK_ENTRY }, deskDefinitions());
    assert.deepEqual(input, spec.tests[0].input);
    assert.deepEqual(checkNetworkDefinition(input), spec.tests[0].expected);
  });

  test("변환 결과에 networks 칸이 없고 명세 입력 칸만 있다", () => {
    const { input } = toDefinitionInput({ ...DESK_ENTRY }, deskDefinitions());
    assert.deepEqual(Object.keys(input).sort(), Object.keys(spec.exampleTypes.input).sort());
  });

  test("협력 사이트의 원래 참조를 함께 돌려준다 (R03 이름 조회용)", () => {
    const { peerRefs } = toDefinitionInput({ ...DESK_ENTRY }, deskDefinitions());
    assert.deepEqual(peerRefs, [
      { name: "SOCIAL", ref: "/SOCIAL" },
      { name: "VIDEO", ref: "/VIDEO" },
    ]);
  });

  for (const { scenario, network, definitions, expected, inputHas } of converterCases()) {
    test(scenario, () => {
      const { input } = toDefinitionInput(network, definitions);
      for (const [key, value] of Object.entries(inputHas ?? {})) {
        assert.deepEqual(input[key], value, `변환 결과 ${key}`);
      }
      assert.deepEqual(checkNetworkDefinition(input), expected);
    });
  }

  test("변환은 R01이 넘긴 정의를 바꾸지 않는다", () => {
    const definitions = deskDefinitions();
    const before = structuredClone(definitions);
    toDefinitionInput({ ...DESK_ENTRY }, definitions);
    assert.deepEqual(definitions, before);
  });

  test("순환 객체가 와도 멈추지 않고 전개 실패로 옮긴다", () => {
    const definition = virtualDeskDefinition();
    definition.metadata.self = definition;
    const { input } = toDefinitionInput({ ...DESK_ENTRY }, { "desk.network.json": definition });
    assert.equal(input.resolved, false);
  });

  test("R01의 프로토타입 없는 definitions도 읽는다", () => {
    const definitions = Object.create(null);
    definitions["desk.network.json"] = virtualDeskDefinition();
    const { input } = toDefinitionInput({ ...DESK_ENTRY }, definitions);
    assert.deepEqual(input, spec.tests[0].input);
  });
});

describe("R01 결과 전체 처리", () => {
  test("R01 배포 오류면 판정할 네트워크가 없다", () => {
    assert.deepEqual(fromPublicList({ state: "INVALID" }, {}), []);
    assert.deepEqual(checkPublicNetworks({ state: "INVALID" }, {}), []);
  });

  test("R01 형식 그대로의 공개 목록을 판정한다", () => {
    const result = { networks: [{ name: "DESK", front_man: "Intake", hocon: "desk.network.json" }] };
    assert.deepEqual(checkPublicNetworks(result, deskDefinitions()), [
      {
        name: "DESK",
        output: { start: "Intake", available: ["SOCIAL", "VIDEO"] },
        peerRefs: [
          { name: "SOCIAL", ref: "/SOCIAL" },
          { name: "VIDEO", ref: "/VIDEO" },
        ],
        problems: DESK_WARNINGS,
      },
    ]);
  });

  test("네트워크마다 따로 판정하고, 거절된 네트워크는 협력 사이트 참조를 넘기지 않는다", () => {
    const result = {
      networks: [
        { name: "DESK", front_man: "Intake", hocon: "desk.network.json" },
        { name: "BROKEN", front_man: "Intkae", hocon: "desk.network.json" },
      ],
    };
    const [desk, broken] = checkPublicNetworks(result, deskDefinitions());
    assert.deepEqual(desk.output, { start: "Intake", available: ["SOCIAL", "VIDEO"] });
    assert.deepEqual(broken, {
      name: "BROKEN",
      output: { state: "INVALID" },
      peerRefs: [],
      problems: [...DESK_WARNINGS, { level: "FAIL", rule: "front.not_agent", path: "input.front" }],
    });
  });
});
