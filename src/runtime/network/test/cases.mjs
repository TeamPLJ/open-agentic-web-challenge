// R02 새 반례와 가상 정의 (Node 시험과 브라우저 시험이 함께 씁니다).
// 명세 시험 6건은 fixtures/R02.json의 tests를 그대로 쓰고, 여기에는 담당자가 추가한 반례만 둡니다.
// 모든 자료는 가상 자료이며 매번 새 객체로 만듭니다.

const INVALID = { state: "INVALID" };

// 명세 정상 입력(tests[0].input)에서 한 칸만 바꾼 반례를 만듭니다.
export function judgeCounterexamples(base) {
  const with_ = (patch) => ({ ...structuredClone(base), ...patch });
  const without = (key) => {
    const copy = structuredClone(base);
    delete copy[key];
    return copy;
  };
  return [
    // 실패: 상황 예시 그대로 (안내는 Intake, 구성은 오타 Intkae)
    { scenario: "진입점 오타 Intkae", input: with_({ agents: ["Intkae", "Planner", "Drafter", "Normalizer"] }), expected: INVALID },
    { scenario: "진입점이 도구", input: with_({ front: "lookup_profile" }), expected: INVALID },
    { scenario: "진입점 빈 문자열", input: with_({ front: "" }), expected: INVALID },
    { scenario: "진입점 앞 공백", input: with_({ front: " Intake" }), expected: INVALID },
    { scenario: "진입점 대소문자 다름", input: with_({ front: "intake" }), expected: INVALID },
    { scenario: "에이전트 없음", input: with_({ agents: [] }), expected: INVALID },
    { scenario: "도구 이름 중복", input: with_({ tools: ["lookup_profile", "lookup_profile"] }), expected: INVALID },
    { scenario: "에이전트 이름이 숫자", input: with_({ agents: ["Intake", 1] }), expected: INVALID },
    { scenario: "이름에 공백", input: with_({ agents: ["Intake", "Plan ner"], references: [] }), expected: INVALID },
    { scenario: "참조 대소문자 다름", input: with_({ references: ["planner"] }), expected: INVALID },
    { scenario: "참조가 프로토타입 이름", input: with_({ references: ["constructor"] }), expected: INVALID },
    { scenario: "참조가 toString", input: with_({ references: ["toString"] }), expected: INVALID },
    { scenario: "변환 표시가 남은 참조", input: with_({ references: ["#malformed:42"] }), expected: INVALID },
    { scenario: "협력 사이트가 문자열", input: with_({ peers: "SOCIAL" }), expected: INVALID },
    { scenario: "협력 사이트 이름에 경로", input: with_({ peers: ["social/agents"] }), expected: INVALID },
    { scenario: "resolved가 문자열", input: with_({ resolved: "true" }), expected: INVALID },
    { scenario: "code가 문자열", input: with_({ code: "false" }), expected: INVALID },
    { scenario: "code가 0", input: with_({ code: 0 }), expected: INVALID },
    { scenario: "resolved 빠짐", input: without("resolved"), expected: INVALID },
    { scenario: "code 빠짐", input: without("code"), expected: INVALID },
    { scenario: "tools 빠짐", input: without("tools"), expected: INVALID },
    { scenario: "입력 null", input: null, expected: INVALID },
    { scenario: "입력 배열", input: [structuredClone(base)], expected: INVALID },
    { scenario: "입력 문자열", input: JSON.stringify(base), expected: INVALID },
    { scenario: "협력 사이트 이름이 상위 경로", input: with_({ peers: [".."] }), expected: INVALID },
    { scenario: "협력 사이트 이름이 정의 파일 이름", input: with_({ peers: ["social.network.json"] }), expected: INVALID },
    { scenario: "에이전트 이름에 점", input: with_({ agents: ["Intake", "Plan.ner"], references: [] }), expected: INVALID },
    // 추가 반례
    { scenario: "진입점이 없는 이름 Ghost", input: with_({ front: "Ghost" }), expected: INVALID },
    { scenario: "진입점 공백 한 칸", input: with_({ front: " " }), expected: INVALID },
    { scenario: "front 빠짐", input: without("front"), expected: INVALID },
    { scenario: "에이전트 이름 공백 한 칸", input: with_({ agents: ["Intake", " "] }), expected: INVALID },
    { scenario: "협력 사이트 이름 빈 문자열", input: with_({ peers: [""] }), expected: INVALID },
    { scenario: "참조 중 하나만 미선언", input: with_({ references: ["Planner", "lookup_profile", "report"] }), expected: INVALID },
    { scenario: "agents가 문자열", input: with_({ agents: "Intake" }), expected: INVALID },
    { scenario: "references가 객체", input: with_({ references: { Planner: true } }), expected: INVALID },
    { scenario: "peers 빠짐", input: without("peers"), expected: INVALID },
    { scenario: "변환 결과 대신 INVALID가 들어옴", input: { state: "INVALID" }, expected: INVALID },
    // 경계: 통과해야 하는 값
    { scenario: "협력 네트워크 이름에 점", input: with_({ peers: ["my.transit"] }), expected: { start: "Intake", available: ["my.transit"] } },
    { scenario: "도구와 참조 모두 없음", input: with_({ tools: [], references: [] }), expected: { start: "Intake", available: ["SOCIAL", "VIDEO"] } },
    { scenario: "에이전트가 자기 자신 참조", input: with_({ references: ["Intake"] }), expected: { start: "Intake", available: ["SOCIAL", "VIDEO"] } },
    { scenario: "협력 사이트 없음", input: with_({ peers: [] }), expected: { start: "Intake", available: [] } },
    { scenario: "같은 협력 사이트 여러 번", input: with_({ peers: ["SOCIAL", "VIDEO", "SOCIAL"] }), expected: { start: "Intake", available: ["SOCIAL", "VIDEO"] } },
    { scenario: "참조 없음", input: with_({ references: [] }), expected: { start: "Intake", available: ["SOCIAL", "VIDEO"] } },
    { scenario: "같은 참조 여러 번", input: with_({ references: ["Planner", "Planner", "lookup_profile"] }), expected: { start: "Intake", available: ["SOCIAL", "VIDEO"] } },
    { scenario: "도구 없음", input: with_({ tools: [], references: ["Planner"] }), expected: { start: "Intake", available: ["SOCIAL", "VIDEO"] } },
    { scenario: "명세 밖 칸은 내보내지 않음", input: with_({ networks: [{ name: "DESK" }], key: "sk-test" }), expected: { start: "Intake", available: ["SOCIAL", "VIDEO"] } },
  ];
}

// 가상 DESK 정의: Neuro SAN 형식을 완전히 전개한 JSON입니다. 스키마 검증도 통과합니다.
// 변환하면 명세 정상 입력(tests[0].input)과 똑같아지도록 만들었습니다.
export function virtualDeskDefinition() {
  return {
    metadata: { description: "가상 피해자 데스크" },
    tools: [
      {
        name: "Intake",
        function: { description: "피해 신고 접수" },
        instructions: "요청을 이해하고 Planner에 넘깁니다.",
        tools: ["Planner", "lookup_profile", "/SOCIAL", "/VIDEO"],
      },
      { name: "Planner", function: { description: "조사 계획" }, instructions: "조사 순서를 정합니다." },
      { name: "Drafter", function: { description: "신고 초안" }, instructions: "초안을 씁니다." },
      { name: "Normalizer", function: { description: "표기 정리" }, instructions: "표기를 정리합니다." },
      {
        // 검사기 기준에서 도구가 되려면 class나 toolbox가 있어야 합니다. 코드가 아닌 툴박스 도구로 둡니다.
        name: "lookup_profile",
        toolbox: "lookup_profile",
        function: {
          description: "공개 별명으로 계정 검색",
          parameters: { type: "object", properties: { alias: { type: "string" } }, required: ["alias"] },
        },
      },
    ],
  };
}

// 다른 쪽 구현의 가상 DESK 모양: lookup_profile을 MCP 서술자로, 협력 사이트를 https 주소로 적습니다.
export function mcpStyleDeskDefinition() {
  return {
    metadata: { description: "가상 피해자 데스크 (MCP 모양)" },
    tools: [
      {
        name: "Intake",
        function: { description: "사건 접수" },
        instructions: "사건을 접수하고 Planner에게 넘깁니다.",
        tools: ["Planner", { url: "https://social.example/mcp", tools: ["lookup_profile"] }],
      },
      {
        name: "Planner",
        function: { description: "다음 행동 계획" },
        instructions: "협력 사이트를 조회할지 정합니다.",
        tools: ["https://social.example/agents/SOCIAL", "https://video.example/agents/VIDEO"],
      },
      { name: "Drafter", function: { description: "신고 초안" }, instructions: "초안을 씁니다." },
      { name: "Normalizer", function: { description: "정리" }, instructions: "결과를 정리합니다." },
    ],
  };
}

// 가상 DESK는 협력 사이트를 "/이름"으로 적으므로 통과해도 이 경고가 남습니다.
export const DESK_WARNINGS = Object.freeze([
  { level: "WARN", rule: "peer.same_site", path: "input.peers[0]" },
  { level: "WARN", rule: "peer.same_site", path: "input.peers[1]" },
]);

export const DESK_ENTRY =Object.freeze({ name: "DESK", front_man: "Intake", hocon: "desk.network.json" });

const desk = () => ({ ...DESK_ENTRY });
const defs = (definition) => ({ "desk.network.json": definition });

// 정의를 한 군데만 바꾼 변환 반례입니다.
function deskWith(change) {
  const definition = virtualDeskDefinition();
  change(definition);
  return definition;
}

const agent = (definition, name) => definition.tools.find((entry) => entry.name === name);

// 변환 + 판정 반례. expected는 판정 결과, inputHas는 변환 결과에 그대로 옮겨졌는지 볼 값입니다.
export function converterCases() {
  const OK = { start: "Intake", available: ["SOCIAL", "VIDEO"] };
  return [
    {
      scenario: "상황 예시: 정의에는 오타 Intkae만 있음",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Intake").name = "Intkae"; })),
      expected: INVALID,
      inputHas: { agents: ["Intkae", "Planner", "Drafter", "Normalizer"] },
    },
    {
      scenario: "중복 에이전트를 지우지 않고 옮김",
      network: desk(),
      definitions: defs(deskWith((d) => { d.tools.push({ name: "Planner", instructions: "두 번째" }); })),
      expected: INVALID,
      inputHas: { agents: ["Intake", "Planner", "Drafter", "Normalizer", "Planner"] },
    },
    {
      scenario: "미선언 참조를 지우지 않고 옮김",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").tools = ["Reviewer"]; })),
      expected: INVALID,
      inputHas: { references: ["Planner", "lookup_profile", "Reviewer"] },
    },
    {
      scenario: "에이전트와 도구 이름 충돌",
      network: desk(),
      definitions: defs(deskWith((d) => { d.tools.push({ name: "Intake", toolbox: "x" }); })),
      expected: INVALID,
      inputHas: { tools: ["lookup_profile", "Intake"] },
    },
    {
      scenario: "환경 치환 ${...} 남음",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").instructions = "키는 ${OPENAI_API_KEY}"; })),
      expected: INVALID,
      inputHas: { resolved: false },
    },
    {
      scenario: "include 키 남음",
      network: desk(),
      definitions: defs(deskWith((d) => { d.include = "common.hocon"; })),
      expected: INVALID,
      inputHas: { resolved: false },
    },
    {
      scenario: "include 문장 남음",
      network: desk(),
      definitions: defs(deskWith((d) => { d.commondefs = ['include "common.conf"']; })),
      expected: INVALID,
      inputHas: { resolved: false },
    },
    {
      scenario: "include 문장이 키로 남음",
      network: desk(),
      definitions: defs(deskWith((d) => { d["include common.conf"] = true; })),
      expected: INVALID,
      inputHas: { resolved: false },
    },
    {
      scenario: "키에 환경 치환이 남음",
      network: desk(),
      definitions: defs(deskWith((d) => { d["${COMMON}"] = true; })),
      expected: INVALID,
      inputHas: { resolved: false },
    },
    {
      scenario: "서버 전용 파일 키 llm_info_file",
      network: desk(),
      definitions: defs(deskWith((d) => { d.llm_info_file = "/srv/llm_info.hocon"; })),
      expected: INVALID,
      inputHas: { resolved: false },
    },
    {
      scenario: "서버 파일 경로 참조",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").tools = ["/opt/nets/math.hocon"]; })),
      expected: INVALID,
      inputHas: { resolved: false },
    },
    {
      scenario: "file: 참조",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").tools = ["file:///opt/nets/math.hocon"]; })),
      expected: INVALID,
      inputHas: { resolved: false },
    },
    {
      scenario: "tools 밖의 file: 경로",
      network: desk(),
      definitions: defs(deskWith((d) => { d.llm_config = { prompt_file: "file:///srv/prompt.txt" }; })),
      expected: INVALID,
      inputHas: { resolved: false },
    },
    {
      scenario: "class 코드 도구",
      network: desk(),
      definitions: defs(deskWith((d) => { d.tools.push({ name: "calc", class: "calculator.Calculator" }); })),
      expected: INVALID,
      inputHas: { code: true },
    },
    {
      scenario: "instructions 있는 에이전트에 class",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Drafter").class = "drafter.Drafter"; })),
      expected: INVALID,
      inputHas: { code: true },
    },
    {
      scenario: "hocon에 해당하는 정의 없음",
      network: desk(),
      definitions: {},
      expected: INVALID,
      inputHas: { resolved: false, agents: [] },
    },
    {
      scenario: "hocon이 프로토타입 이름",
      network: { ...DESK_ENTRY, hocon: "constructor" },
      definitions: {},
      expected: INVALID,
      inputHas: { resolved: false },
    },
    {
      scenario: "정의에 tools 배열 없음",
      network: desk(),
      definitions: defs({ tools: { Intake: {} } }),
      expected: INVALID,
    },
    {
      scenario: "정의가 배열",
      network: desk(),
      definitions: defs([]),
      expected: INVALID,
    },
    {
      scenario: "이름이 숫자인 항목",
      network: desk(),
      definitions: defs(deskWith((d) => { d.tools.push({ name: 7, instructions: "?" }); })),
      expected: INVALID,
    },
    {
      scenario: "이름 없는 항목",
      network: desk(),
      definitions: defs(deskWith((d) => { d.tools.push({ instructions: "?" }); })),
      expected: INVALID,
    },
    {
      scenario: "객체가 아닌 항목",
      network: desk(),
      definitions: defs(deskWith((d) => { d.tools.push("Ghost"); })),
      expected: INVALID,
    },
    {
      scenario: "에이전트 tools가 문자열",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").tools = "Drafter"; })),
      expected: INVALID,
    },
    {
      scenario: "알 수 없는 참조 객체",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").tools = [{ name: "Drafter" }]; })),
      expected: INVALID,
    },
    {
      scenario: "front_man이 정의에 없는 이름",
      network: { ...DESK_ENTRY, front_man: "Concierge" },
      definitions: defs(virtualDeskDefinition()),
      expected: INVALID,
    },
    // 다른 쪽 구현에서 옮긴 변환 반례
    {
      scenario: "javascript: 주소",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").tools = ["javascript:alert(1)"]; })),
      expected: INVALID,
      inputHas: { resolved: false },
    },
    {
      scenario: "이름이 공백 한 칸인 항목",
      network: desk(),
      definitions: defs(deskWith((d) => { d.tools.push({ name: " ", instructions: "x" }); })),
      expected: INVALID,
    },
    {
      scenario: "협력 주소가 정의 파일을 가리킴",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").tools = ["https://social.example/social.network.json"]; })),
      expected: INVALID,
    },
    {
      scenario: "인자 안의 include에 파일 이름이 남음",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").function.parameters = { type: "object", include: "common.hocon" }; })),
      expected: INVALID,
      inputHas: { resolved: false },
    },
    // 통과해야 하는 경계
    {
      scenario: "mcp. 호스트는 협력 사이트가 아니라 MCP 서버",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").tools = ["https://mcp.example/search"]; })),
      expected: OK,
      inputHas: { peers: ["SOCIAL", "VIDEO"] },
    },
    {
      scenario: ".mcp. 호스트는 대소문자와 점 있는 경로에 상관없이 MCP 서버",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").tools = ["https://Tools.MCP.example/v1.0"]; })),
      expected: OK,
      inputHas: { peers: ["SOCIAL", "VIDEO"] },
    },
    {
      scenario: "이름에 mcp가 들어갈 뿐인 호스트는 협력 사이트",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").tools = ["https://mcpartner.example/TRANSIT"]; })),
      expected: { start: "Intake", available: ["SOCIAL", "VIDEO", "TRANSIT"] },
    },
    {
      scenario: "인자 이름이 include",
      network: desk(),
      definitions: defs(deskWith((d) => {
        agent(d, "Planner").function.parameters = { type: "object", properties: { include: { type: "boolean" } } };
      })),
      expected: OK,
      inputHas: { resolved: true },
    },
    {
      scenario: "점이 있는 협력 네트워크 이름 (https 주소와 /이름)",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").tools = ["https://peer.example/agents/my.transit", "/city.bus"]; })),
      expected: { start: "Intake", available: ["SOCIAL", "VIDEO", "my.transit", "city.bus"] },
      inputHas: { resolved: true },
    },
    {
      scenario: "MCP로 선언한 도구와 https 협력 주소 (다른 쪽 DESK 모양)",
      network: desk(),
      definitions: defs(mcpStyleDeskDefinition()),
      expected: OK,
      inputHas: { tools: [], references: ["Planner"], peers: ["SOCIAL", "VIDEO"] },
    },
    {
      scenario: "툴박스 도구는 도구로 선언되고 실행 코드가 아님",
      network: desk(),
      definitions: defs(deskWith((d) => { d.tools.push({ name: "fetcher", toolbox: "requests_get" }); })),
      expected: OK,
      inputHas: { tools: ["lookup_profile", "fetcher"], code: false },
    },
    {
      scenario: "front_man은 고치지 않고 옮김 (첫 항목이 아니어도 지금은 통과, 팀 결정 대기)",
      network: { ...DESK_ENTRY, front_man: "Planner" },
      definitions: defs(virtualDeskDefinition()),
      expected: { start: "Planner", available: ["SOCIAL", "VIDEO"] },
      inputHas: { front: "Planner" },
    },
    {
      scenario: "MCP 서버는 참조·협력 사이트에 넣지 않음",
      network: desk(),
      definitions: defs(deskWith((d) => {
        agent(d, "Planner").tools = [{ url: "https://tools.example/mcp", tools: ["search"] }, "https://mcp.example.com"];
      })),
      expected: OK,
      inputHas: { references: ["Planner", "lookup_profile"], peers: ["SOCIAL", "VIDEO"] },
    },
    {
      scenario: "https 협력 네트워크 주소",
      network: desk(),
      definitions: defs(deskWith((d) => {
        agent(d, "Intake").tools = ["Planner", "lookup_profile", "https://social.example/agents/SOCIAL", "/VIDEO"];
      })),
      expected: OK,
      inputHas: { peers: ["SOCIAL", "VIDEO"] },
    },
    {
      scenario: "여러 에이전트가 같은 협력 사이트 참조",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").tools = ["/SOCIAL", "Drafter", "Normalizer"]; })),
      expected: OK,
      inputHas: { peers: ["SOCIAL", "VIDEO", "SOCIAL"] },
    },
    {
      scenario: "File: 로 시작하는 지시문은 경로가 아님",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").instructions = "File: 신고에 화면 사진을 붙입니다."; })),
      expected: OK,
      inputHas: { resolved: true },
    },
    {
      scenario: "중괄호 치환 문자열은 ${ }가 아니면 남겨 둠",
      network: desk(),
      definitions: defs(deskWith((d) => { agent(d, "Planner").instructions = "JSON 예: {\"alias\": \"a\"}"; })),
      expected: OK,
      inputHas: { resolved: true },
    },
  ];
}

// 스키마 검증 반례. 가상 DESK에서 한 군데만 바꿉니다.
//   fails  나와야 하는 FAIL 규칙 전부 (정확히 일치), warns  나와야 하는 WARN 규칙 (포함 여부)
export function schemaCases() {
  const nested = (levels) => {
    let schema = { type: "string" };
    for (let i = 0; i < levels; i += 1) schema = { type: "object", properties: { x: schema } };
    return schema;
  };
  const params = (d) => agent(d, "lookup_profile").function.parameters;
  return [
    // 통과
    { scenario: "가상 DESK 그대로", change: () => {}, valid: true, fails: [], warns: [] },
    { scenario: "MCP 모양 DESK", definition: mcpStyleDeskDefinition(), valid: true, fails: [], warns: [] },
    { scenario: "sly_data 목록(null 건너뜀)", change: (d) => { agent(d, "Intake").allow = { to_downstream: { sly_data: ["case_id", null] } }; }, valid: true, fails: [] },
    { scenario: "sly_data 이름 바꾸기 사전", change: (d) => { agent(d, "Intake").allow = { to_upstream: { sly_data: { case_id: "id", note: false } } }; }, valid: true, fails: [] },
    { scenario: "sly_data false", change: (d) => { agent(d, "Intake").allow = { from_downstream: { sly_data: false } }; }, valid: true, fails: [] },
    { scenario: "to_downstream에 자기 sly_data가 있으면 allow.sly_data는 읽지 않음", change: (d) => { agent(d, "Intake").allow = { sly_data: true, to_downstream: { sly_data: ["case_id"] } }; }, valid: true, fails: [] },
    { scenario: "MCP 경로 /mcp", change: (d) => { agent(d, "Planner").tools = [{ url: "/mcp", tools: ["search"] }]; }, valid: true, fails: [] },
    { scenario: "올바른 anyOf", change: (d) => { params(d).properties.alias = { anyOf: [{ type: "string" }, { type: "null" }] }; }, valid: true, fails: [] },
    { scenario: "속성 스키마 true", change: (d) => { params(d).properties.extra = true; }, valid: true, fails: [] },
    { scenario: "모르는 키워드(format, minLength)", change: (d) => { Object.assign(params(d).properties.alias, { format: "hostname", minLength: 1 }); }, valid: true, fails: [] },
    { scenario: "type 배열 [string, null]", change: (d) => { params(d).properties.alias.type = ["string", "null"]; }, valid: true, fails: [] },
    { scenario: "function 대신 최상위 description", change: (d) => { const p = agent(d, "Planner"); delete p.function; p.description = "조사 계획"; }, valid: true, fails: [], warns: [] },
    // 경고만 (검사기 WARN과 같은 수준)
    { scenario: "function 설명 없음", change: (d) => { delete agent(d, "Planner").function; }, valid: true, fails: [], warns: ["function.description"] },
    { scenario: "function.description이 공백", change: (d) => { agent(d, "Planner").function.description = " "; }, valid: true, fails: [], warns: ["function.description"] },
    { scenario: "function에 description 없음", change: (d) => { agent(d, "Planner").function = {}; }, valid: true, fails: [], warns: ["function.description"] },
    { scenario: "진입점이 아닌 에이전트에 지시문 없음", change: (d) => { delete agent(d, "Drafter").instructions; }, valid: true, fails: [], warns: ["instructions.missing"] },
    { scenario: "parameters에 type 없음", change: (d) => { delete params(d).type; }, valid: true, fails: [], warns: ["parameters.type_missing"] },
    { scenario: "required가 properties에 없는 이름", change: (d) => { params(d).required = ["alias", "nick"]; }, valid: true, fails: [], warns: ["schema.required_unknown"] },
    { scenario: "툴박스 도구가 tools를 가짐", change: (d) => { agent(d, "lookup_profile").tools = ["Planner"]; }, valid: true, fails: [], warns: ["toolbox.tools"] },
    // 거절
    { scenario: "정의 없음", definition: undefined, valid: false, fails: ["definition.shape"] },
    { scenario: "지시문이 숫자", change: (d) => { agent(d, "Planner").instructions = 3; }, valid: false, fails: ["instructions.type"] },
    { scenario: "지시문 있는 에이전트가 하나도 없음", change: (d) => { for (const e of d.tools) delete e.instructions; }, valid: false, fails: ["agents.instructions", "front.instructions"] },
    { scenario: "진입 에이전트에 지시문 없음", change: (d) => { delete agent(d, "Intake").instructions; }, valid: false, fails: ["front.instructions"] },
    { scenario: "진입 에이전트 지시문이 공백", change: (d) => { agent(d, "Intake").instructions = "  "; }, valid: false, fails: ["front.instructions"] },
    { scenario: "function이 문자열", change: (d) => { agent(d, "Planner").function = "계획"; }, valid: false, fails: ["function.not_object"] },
    { scenario: "function.description이 숫자", change: (d) => { agent(d, "Planner").function.description = 1; }, valid: false, fails: ["function.description_type"] },
    { scenario: "parameters가 배열", change: (d) => { agent(d, "lookup_profile").function.parameters = []; }, valid: false, fails: ["parameters.not_object"] },
    { scenario: "parameters.type이 string", change: (d) => { params(d).type = "string"; }, valid: false, fails: ["parameters.type"] },
    { scenario: "properties가 배열", change: (d) => { params(d).properties = ["alias"]; }, valid: false, fails: ["schema.properties"] },
    { scenario: "속성 스키마가 문자열", change: (d) => { params(d).properties.alias = "string"; }, valid: false, fails: ["schema.not_object"] },
    { scenario: "속성 type이 text", change: (d) => { params(d).properties.alias.type = "text"; }, valid: false, fails: ["schema.type"] },
    { scenario: "속성 type이 빈 배열", change: (d) => { params(d).properties.alias.type = []; }, valid: false, fails: ["schema.type"] },
    { scenario: "required가 문자열", change: (d) => { params(d).required = "alias"; }, valid: false, fails: ["schema.required"] },
    { scenario: "required 중복", change: (d) => { params(d).required = ["alias", "alias"]; }, valid: false, fails: ["schema.required"] },
    { scenario: "items 안의 잘못된 type", change: (d) => { params(d).properties.tags = { type: "array", items: { type: "txt" } }; }, valid: false, fails: ["schema.type"] },
    { scenario: "anyOf 안의 잘못된 type", change: (d) => { params(d).properties.alias = { anyOf: [{ type: "string" }, { type: "txt" }] }; }, valid: false, fails: ["schema.type"] },
    { scenario: "oneOf가 빈 배열", change: (d) => { params(d).properties.alias.oneOf = []; }, valid: false, fails: ["schema.combinator"] },
    { scenario: "allOf가 객체", change: (d) => { params(d).properties.alias.allOf = { type: "string" }; }, valid: false, fails: ["schema.combinator"] },
    { scenario: "enum이 빈 배열", change: (d) => { params(d).properties.alias.enum = []; }, valid: false, fails: ["schema.enum"] },
    { scenario: "스키마 깊이 70", change: (d) => { params(d).properties.deep = nested(70); }, valid: false, fails: ["schema.too_deep"] },
    { scenario: "allow가 문자열", change: (d) => { agent(d, "Intake").allow = "all"; }, valid: false, fails: ["allow.not_object"] },
    { scenario: "allow 방향이 문자열", change: (d) => { agent(d, "Intake").allow = { to_downstream: "all" }; }, valid: false, fails: ["allow.not_object"] },
    { scenario: "sly_data true", change: (d) => { agent(d, "Intake").allow = { to_downstream: { sly_data: true } }; }, valid: false, fails: ["allow.sly_data"] },
    { scenario: "sly_data 문자열 *", change: (d) => { agent(d, "Intake").allow = { to_downstream: { sly_data: "*" } }; }, valid: false, fails: ["allow.sly_data"] },
    { scenario: "sly_data 목록에 *", change: (d) => { agent(d, "Intake").allow = { to_upstream: { sly_data: ["*"] } }; }, valid: false, fails: ["allow.sly_data"] },
    { scenario: "sly_data 사전 키 *", change: (d) => { agent(d, "Intake").allow = { to_downstream: { sly_data: { "*": true } } }; }, valid: false, fails: ["allow.sly_data"] },
    { scenario: "sly_data 사전 값이 숫자", change: (d) => { agent(d, "Intake").allow = { to_downstream: { sly_data: { case_id: 1 } } }; }, valid: false, fails: ["allow.sly_data"] },
    { scenario: "allow.sly_data true (to_downstream으로 읽힘)", change: (d) => { agent(d, "Intake").allow = { sly_data: true }; }, valid: false, fails: ["allow.sly_data"] },
    { scenario: "MCP 서술자에 url 없음", change: (d) => { agent(d, "Planner").tools = [{ action: "report" }]; }, valid: false, fails: ["mcp.url"] },
    { scenario: "MCP url이 ftp", change: (d) => { agent(d, "Planner").tools = [{ url: "ftp://tools.example/mcp" }]; }, valid: false, fails: ["mcp.url"] },
    { scenario: "MCP tools가 문자열", change: (d) => { agent(d, "Planner").tools = [{ url: "https://tools.example/mcp", tools: "search" }]; }, valid: false, fails: ["mcp.tools"] },
  ];
}

// 스키마 반례 하나의 정의를 만듭니다.
export function schemaCaseDefinition(schemaCase) {
  if ("definition" in schemaCase) return schemaCase.definition;
  return deskWith(schemaCase.change);
}
