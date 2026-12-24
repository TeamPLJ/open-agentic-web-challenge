// 설계 흐름도(위키 「개발 일지: 피해자 데스크 R01–R05」)와 구현을 분기 단위로 맞춰 보는 시험입니다.
//
// 흐름도의 각 분기를 골라 구현에 넣고, 흐름도가 말한 결과와 실제 결과를 비교합니다.
//   [일치 …]   흐름도와 구현이 같은 결과를 냅니다.
//   [차이 Dn]  흐름도와 구현이 다릅니다. 시험은 구현의 실제 결과를 고정해 둡니다.
//              흐름도를 고칠지 구현을 고칠지 정할 때 Dn 번호로 찾습니다.
//
// 흐름도 원문은 위키의 R01–R05 페이지입니다. 흐름도 자체는 이 파일이 바꾸지 않습니다.

import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPublicList } from "../public/judge.mjs";
import { probeSite } from "../public/probe.mjs";
import { checkNetworkDefinition } from "../network/judge.mjs";
import { checkDefinitionSchema } from "../network/schema.mjs";
import { checkPublicNetworks } from "../network/index.mjs";
import { lookupPeerNetworkWithReason } from "../peer/index.mjs";
import { decideModelRoute } from "../router/decide-model-route.ts";
import { callByokModel } from "../router/call-byok-model.ts";
import { nextAction } from "../engine/next-action.ts";

// ───────────────────────── R01 · 협력 사이트 연결 확인 ─────────────────────────

const ALPHA = { name: "Alpha", front_man: "Intake", hocon: "alpha.hocon" };
const publicInput = (overrides = {}) => ({ networks: [ALPHA], https: true, cors: true, ...overrides });

test("[일치 R01] https이고 다른 출처에서 읽히면 공개 목록을 낸다", () => {
  assert.deepEqual(checkPublicList(publicInput()), { networks: [ALPHA] });
});

test("[일치 R01] https나 cors가 거짓이거나 문자열이면 배포 오류", () => {
  for (const overrides of [{ https: false }, { cors: false }, { https: "true" }, { cors: "true" }]) {
    assert.deepEqual(checkPublicList(publicInput(overrides)), { state: "INVALID" }, JSON.stringify(overrides));
  }
});

test("[차이 D1] 흐름도는 '같은 사이트가 두 번 적혔으면 한 번만 남긴다'고 했지만, 구현은 같은 이름이 두 번 나오면 배포 오류로 본다", () => {
  assert.deepEqual(checkPublicList(publicInput({ networks: [ALPHA, { ...ALPHA }] })), { state: "INVALID" });
});

test("[차이 D1 보충] 이름은 다르고 주소만 같으면 R01은 둘 다 남기고, 중복 정리는 R02의 경고(peer.duplicate)에서 한다", () => {
  const beta = { name: "Beta", front_man: "Intake", hocon: "alpha.hocon" };
  assert.equal(checkPublicList(publicInput({ networks: [ALPHA, beta] })).networks.length, 2);
});

test("[일치 R01] 주소에 접근할 수 없으면 실패하고, 오류 기록에 주소의 계정 정보를 남기지 않는다", async () => {
  const secretSite = "https://user:hunter2@site.example";
  const fetchImpl = async () => {
    throw new Error(`cannot reach ${secretSite}/agent-manifest.json`);
  };
  const probe = await probeSite(secretSite, { fetchImpl });
  assert.deepEqual(checkPublicList(probe.input), { state: "INVALID" });
  const logged = JSON.stringify(probe.problems);
  assert.ok(!logged.includes("hunter2") && !logged.includes("user:"), logged);
});

test("[일치 R01] 주소가 https가 아니면 https 거짓으로 실패하고 접속하지 않는다", async () => {
  let fetched = false;
  const probe = await probeSite("http://site.example", {
    fetchImpl: async () => {
      fetched = true;
      throw new Error("should not fetch");
    },
  });
  assert.equal(probe.input.https, false);
  assert.deepEqual(checkPublicList(probe.input), { state: "INVALID" });
  assert.equal(fetched, false);
});

// ───────────────────────── R02 · 네트워크 정의 검사 ─────────────────────────

const NET = {
  front: "Intake",
  agents: ["Intake", "Planner"],
  tools: ["Lookup"],
  references: ["Planner", "Lookup"],
  peers: ["SocialPeer"],
  resolved: true,
  code: false,
};

test("[일치 R02] 기본 칸이 맞으면 시작 에이전트와 협력 사이트 목록을 낸다", () => {
  assert.deepEqual(checkNetworkDefinition(NET), { start: "Intake", available: ["SocialPeer"] });
});

test("[일치 R02 G1] 전개가 안 됐거나 실행 코드가 있으면 INVALID", () => {
  for (const overrides of [{ resolved: false }, { resolved: "true" }, { code: true }]) {
    assert.deepEqual(checkNetworkDefinition({ ...NET, ...overrides }), { state: "INVALID" }, JSON.stringify(overrides));
  }
});

test("[일치 R02 G1] 진입점이 도구이거나 선언되지 않은 위임이 있으면 INVALID", () => {
  assert.deepEqual(checkNetworkDefinition({ ...NET, front: "Lookup" }), { state: "INVALID" });
  assert.deepEqual(checkNetworkDefinition({ ...NET, references: ["Ghost"] }), { state: "INVALID" });
});

test("[차이 D2] 흐름도의 G2(지시문·허용 규칙·입출력 형식)는 판정 함수가 아니라 스키마 검사에 있다. 판정 함수만 보면 지시문이 없는 정의도 통과한다", () => {
  // 판정 함수는 지시문 칸을 입력으로 받지 않으므로 지시문 유무와 무관하게 통과시킨다.
  assert.notEqual(checkNetworkDefinition(NET).state, "INVALID");
  // 지시문이 없는 정의는 스키마 검사에서 거절된다.
  const noInstructions = { tools: [{ name: "Intake" }, { name: "Planner" }] };
  const schema = checkDefinitionSchema(noInstructions, { front: "Intake" });
  assert.equal(schema.valid, false);
  assert.ok(schema.problems.some((p) => p.level === "FAIL"), JSON.stringify(schema.problems));
});

// ───────────────────────── R03 · 접속 전 동의와 출처 확인 ─────────────────────────

const ORIGIN = "https://social.example";
const PEER = { name: "SocialPeer", front_man: "Scout", hocon: `${ORIGIN}/peer.json` };
const peerInput = (overrides = {}) => ({
  networks: [PEER],
  requested: "SocialPeer",
  consent: true,
  cookies: false,
  origin: ORIGIN,
  approved: ORIGIN,
  redirect: "",
  ...overrides,
});
const okDefinition = { tools: [{ name: "Scout", instructions: "도움을 줍니다" }] };

function recordingRequest(makeResponse = () => new Response(JSON.stringify(okDefinition), { status: 200 })) {
  const calls = [];
  const request = async (url) => {
    calls.push(String(url));
    return makeResponse();
  };
  return { request, calls };
}

test("[일치 R03] 동의와 승인이 있고 이름이 정확히 같으면 정의를 읽어 네트워크를 낸다", async () => {
  const { request, calls } = recordingRequest();
  const out = await lookupPeerNetworkWithReason(peerInput(), { request });
  assert.deepEqual(out.result, { network: "SocialPeer", definition: `${ORIGIN}/peer.json` });
  assert.equal(calls.length, 1);
});

test("[일치 R03 H1] 동의가 없으면 접속하지 않는다", async () => {
  const { request, calls } = recordingRequest();
  const out = await lookupPeerNetworkWithReason(peerInput({ consent: false }), { request });
  assert.deepEqual(out, { result: { state: "STOP", calls: 0 }, reason: "NO_CONSENT" });
  assert.equal(calls.length, 0);
});

test("[일치 R03 H3] 쿠키를 요구하면 멈추고 접속하지 않는다", async () => {
  const { request, calls } = recordingRequest();
  const out = await lookupPeerNetworkWithReason(peerInput({ cookies: true }), { request });
  assert.equal(out.reason, "COOKIES_REQUESTED");
  assert.equal(out.result.state, "STOP");
  assert.equal(calls.length, 0);
});

test("[일치 R03 H2] 정의 주소가 승인한 출처와 다르면 멈추고 접속하지 않는다", async () => {
  const { request, calls } = recordingRequest();
  const input = peerInput({ networks: [{ ...PEER, hocon: "https://other.example/peer.json" }] });
  const out = await lookupPeerNetworkWithReason(input, { request });
  assert.equal(out.reason, "DEFINITION_CROSS_ORIGIN");
  assert.equal(out.result.state, "STOP");
  assert.equal(calls.length, 0);
});

test("[일치 R03] 승인 출처가 없으면 멈춘다", async () => {
  const { request, calls } = recordingRequest();
  const out = await lookupPeerNetworkWithReason(peerInput({ approved: "" }), { request });
  assert.equal(out.reason, "ORIGIN_NOT_APPROVED");
  assert.equal(calls.length, 0);
});

test("[일치 R03] 이름이 정확히 같아야 한다. 대소문자만 달라도 거절한다", async () => {
  const { request, calls } = recordingRequest();
  const out = await lookupPeerNetworkWithReason(peerInput({ requested: "socialpeer" }), { request });
  assert.deepEqual(out, { result: { state: "INVALID" }, reason: "NAME_NOT_FOUND" });
  assert.equal(calls.length, 0);
});

test("[일치 R03 H3] 입력에 리디렉션이 보고되면 멈춘다", async () => {
  const { request, calls } = recordingRequest();
  const out = await lookupPeerNetworkWithReason(peerInput({ redirect: "https://elsewhere.example" }), { request });
  assert.equal(out.reason, "REDIRECT_REPORTED");
  assert.equal(calls.length, 0);
});

test("[일치 R03 H3] 실제 응답이 리디렉션이면 멈추고 넘어간 주소를 보여 주지 않는다", async () => {
  const { request, calls } = recordingRequest(
    () => new Response(null, { status: 302, headers: { location: "https://elsewhere.example/x" } }),
  );
  const out = await lookupPeerNetworkWithReason(peerInput(), { request });
  assert.equal(out.reason, "REDIRECT_RESPONSE");
  assert.equal(out.result.state, "STOP");
  assert.equal(calls.length, 1);
  assert.ok(!JSON.stringify(out).includes("elsewhere"), JSON.stringify(out));
});

test("[차이 D3] 흐름도는 정의 주소 출처 확인(H2)을 쿠키 확인(H3)보다 먼저 하지만, 구현은 쿠키를 먼저 본다. 멈춤 상태는 같고 사유 코드만 다르다", async () => {
  const { request } = recordingRequest();
  const input = peerInput({ cookies: true, networks: [{ ...PEER, hocon: "https://other.example/peer.json" }] });
  const out = await lookupPeerNetworkWithReason(input, { request });
  assert.equal(out.reason, "COOKIES_REQUESTED");
  assert.equal(out.result.state, "STOP");
});

test("[차이 D4] 흐름도는 '정확히 같은 네트워크만 사용'에서 끝나지만, 구현은 실제 정의 파일을 읽고 검사한 뒤에야 통과시킨다. 읽지 못하면 멈춘다", async () => {
  const calls = [];
  const request = async (url) => {
    calls.push(String(url));
    throw new TypeError("fetch failed");
  };
  const out = await lookupPeerNetworkWithReason(peerInput(), { request });
  assert.deepEqual(out, { result: { state: "STOP", calls: 0 }, reason: "DEFINITION_FETCH_FAILED" });
  assert.equal(calls.length, 1);
});

// ───────────────────────── R04 · 모델 호출 경로 선택 ─────────────────────────

const ROUTER_IN = (overrides = {}) => ({
  mode: "BYOK",
  defaultAvailable: true,
  keyReady: true,
  provider: "api.example.test",
  model: "m-1",
  direct: true,
  peerChange: false,
  ...overrides,
});

test("[일치 R04 H1] 기본 경로를 골랐고 쓸 수 있으면 기본 경로로 호출한다", () => {
  assert.deepEqual(decideModelRoute(ROUTER_IN({ mode: "DEFAULT" })), { route: "DEFAULT", ready: true });
});

test("[일치 R04 D1] 기본 경로를 골랐는데 쓸 수 없으면 설정 안내(SETUP)에서 멈춘다", () => {
  assert.deepEqual(decideModelRoute(ROUTER_IN({ mode: "DEFAULT", defaultAvailable: false })), {
    state: "SETUP",
    calls: 0,
  });
});

test("[일치 R04 K] 직접 고른 경로는 키가 있고 직접 호출할 수 있을 때만 BYOK로 간다", () => {
  assert.deepEqual(decideModelRoute(ROUTER_IN()), {
    route: "BYOK",
    provider: "api.example.test",
    model: "m-1",
    ready: true,
  });
  assert.deepEqual(decideModelRoute(ROUTER_IN({ keyReady: false })), { state: "SETUP", calls: 0 });
  assert.deepEqual(decideModelRoute(ROUTER_IN({ direct: false })), { state: "SETUP", calls: 0 });
});

test("[차이 D5] 흐름도는 '기본 경로가 아니면' 곧 직접 경로 확인으로 가지만, 구현은 DEFAULT·BYOK가 아닌 모드를 STOP으로 멈춘다", () => {
  assert.deepEqual(decideModelRoute(ROUTER_IN({ mode: "OTHER" })), { state: "STOP", calls: 0 });
});

test("[차이 D6] 흐름도에 없는 분기: 피어가 경로나 키를 바꾸려 하면 STOP, 제공자 주소에 계정 정보가 있으면 STOP", () => {
  assert.deepEqual(decideModelRoute(ROUTER_IN({ peerChange: true })), { state: "STOP", calls: 0 });
  assert.deepEqual(decideModelRoute(ROUTER_IN({ provider: "user:pw@api.example.test" })), {
    state: "STOP",
    calls: 0,
  });
});

test("[차이 D7] 흐름도에 없는 분기: 설정이 바뀌면 RESET으로 세션·승인·키를 모두 버린다", () => {
  assert.deepEqual(decideModelRoute(ROUTER_IN({ settingsChanged: true })), {
    state: "RESET",
    active: false,
    cleared: ["session", "grant", "approval", "key"],
    calls: 0,
  });
});

const BYOK_ROUTE = { route: "BYOK", provider: "https://api.example.test/v1", model: "m-1", ready: true };
const MESSAGES = [{ role: "user", content: "안녕하세요" }];
const TYPED = { origin: "TYPED" };

function modelFetch(status, body) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return { fetch, calls };
}

test("[일치 R04 K] 키로 직접 호출하면 답을 돌려주고, 리디렉션은 따르지 않으며 쿠키를 보내지 않는다", async () => {
  const { fetch, calls } = modelFetch(200, { choices: [{ message: { content: "답입니다" } }] });
  const out = await callByokModel(BYOK_ROUTE, MESSAGES, () => "KEY-1", fetch, TYPED);
  assert.deepEqual(out, { reply: "답입니다" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.example.test/v1/chat/completions");
  assert.equal(calls[0].init.redirect, "error");
  assert.equal(calls[0].init.credentials, "omit");
  assert.equal(calls[0].init.headers.authorization, "Bearer KEY-1");
});

test("[일치 R04 E] 제공자가 접근을 거부하면(401·403) 설정 안내로 가고 다른 제공자로 넘기지 않는다", async () => {
  for (const status of [401, 403]) {
    const { fetch, calls } = modelFetch(status, {});
    assert.deepEqual(await callByokModel(BYOK_ROUTE, MESSAGES, () => "KEY-1", fetch, TYPED), {
      state: "SETUP",
      calls: 0,
    });
    assert.equal(calls.length, 1);
  }
});

test("[일치 R04] 키가 없으면 호출 없이 설정 안내로 간다", async () => {
  const { fetch, calls } = modelFetch(200, {});
  assert.deepEqual(await callByokModel(BYOK_ROUTE, MESSAGES, () => undefined, fetch, TYPED), {
    state: "SETUP",
    calls: 0,
  });
  assert.equal(calls.length, 0);
});

test("[차이 D8] 흐름도에 없는 단계: 방문자가 직접 입력하지 않은 제공자 주소는 확인을 받기 전에 키를 보내지 않는다", async () => {
  const { fetch, calls } = modelFetch(200, { choices: [{ message: { content: "x" } }] });
  const notConfirmed = { origin: "LINK", confirm: () => false };
  assert.deepEqual(await callByokModel(BYOK_ROUTE, MESSAGES, () => "KEY-1", fetch, notConfirmed), {
    state: "STOP",
    calls: 0,
  });
  assert.deepEqual(await callByokModel(BYOK_ROUTE, MESSAGES, () => "KEY-1", fetch, undefined), {
    state: "STOP",
    calls: 0,
  });
  assert.equal(calls.length, 0);
});

test("[차이 D9] 흐름도는 '거부'만 설정 안내로 보내고 그 밖의 실패는 적지 않았다. 구현은 401·403 외 HTTP 실패는 STOP, 네트워크 오류는 SETUP으로 본다", async () => {
  const serverError = modelFetch(500, {});
  assert.deepEqual(await callByokModel(BYOK_ROUTE, MESSAGES, () => "KEY-1", serverError.fetch, TYPED), {
    state: "STOP",
    calls: 0,
  });
  const offline = async () => {
    throw new TypeError("fetch failed");
  };
  assert.deepEqual(await callByokModel(BYOK_ROUTE, MESSAGES, () => "KEY-1", offline, TYPED), {
    state: "SETUP",
    calls: 0,
  });
});

// ───────────────────────── R05 · 다음 행동 판정 ─────────────────────────

const NA = (overrides = {}) => ({
  budgetAllowed: true,
  agent: "Intake",
  start: "Intake",
  ready: true,
  instructions: "단서 유형을 확인하고 Planner에 위임",
  message: "계정명부터 찾기",
  browser: true,
  allowed: ["Planner"],
  ...overrides,
});

test("[일치 R05 B1] 사용 한도를 넘으면 모델을 더 부르지 않고 멈춘다", () => {
  assert.deepEqual(nextAction(NA({ budgetAllowed: false })), { state: "STOP", calls: 0 });
  assert.deepEqual(nextAction(NA({ budgetAllowed: false, budgetState: "OVER_BUDGET" })), {
    state: "OVER_BUDGET",
    calls: 0,
  });
});

test("[일치 R05 순서] 한도 초과 판정이 도구 결과 오류 판정보다 먼저다", () => {
  assert.deepEqual(nextAction(NA({ budgetAllowed: false, toolCode: "ERROR" })), { state: "STOP", calls: 0 });
});

test("[일치 R05 B2] 도구 결과 형식이 맞지 않으면 판정 불가로 멈춘다", () => {
  assert.deepEqual(nextAction(NA({ toolCode: "ERROR" })), { state: "INVALID", calls: 0 });
  assert.deepEqual(nextAction(NA({ toolCode: "WEIRD" })), { state: "INVALID", calls: 0 });
});

test("[일치 R05 B3] 허용 목록에 없는 에이전트로 위임하면 판정 불가", () => {
  assert.deepEqual(nextAction(NA({ modelAnswer: { delegate: "Ghost" } })), { state: "INVALID", calls: 0 });
});

test("[일치 R05 B3] 고른 후보가 공개 목록에 없으면 판정 불가", () => {
  const out = nextAction(NA({ modelAnswer: { candidateRef: "x" }, publicRefs: ["y"] }));
  assert.deepEqual(out, { state: "INVALID", calls: 0 });
});

test("[일치 R05 B3] 인증된 에이전트와 현재 에이전트가 다르면 판정 불가", () => {
  const out = nextAction(NA({ authorizedAgent: "Other", modelAnswer: { delegate: "Planner" } }));
  assert.deepEqual(out, { state: "INVALID", calls: 0 });
});

test("[차이 D10] 흐름도 B4는 '같은 호출이 되풀이되면 멈춤'이라고만 적었다. 구현은 CYCLE 상태로 돌려준다(명세 변경 R06-06 반영)", () => {
  const chain = [{ agent: "Planner", clue: "ACCOUNT", platform: "DESK" }];
  assert.deepEqual(nextAction(NA({ chain, modelAnswer: { delegate: "Planner", clue: "ACCOUNT" } })), {
    state: "CYCLE",
    calls: 0,
  });
});

test("[일치 R05 통과] 허용된 위임은 다음 단계로, 답이 있으면 최종 답으로 간다", () => {
  assert.deepEqual(nextAction(NA({ modelAnswer: { delegate: "Planner", clue: "ACCOUNT" } })), {
    delegate: "Planner",
    clue: "ACCOUNT",
  });
  assert.deepEqual(nextAction(NA({ modelAnswer: { reply: "찾았어요" } })), { reply: "찾았어요" });
});

test("[차이 D11] 흐름도 B2는 형식 오류만 적었다. 구현은 조회 실패 4종(EMPTY·DENIED·UNSUPPORTED·LOOKUP_FAILED)을 REPLAN으로 되돌린다", () => {
  assert.deepEqual(nextAction(NA({ toolCode: "DENIED" })), { state: "REPLAN", calls: 0, code: "DENIED" });
});

test("[차이 D12] 흐름도에 없는 단계: 시작 조건(준비·브라우저·시작 에이전트·메시지 형식)이 맞지 않으면 STOP", () => {
  assert.deepEqual(nextAction(NA({ ready: false })), { state: "STOP", calls: 0 });
  assert.deepEqual(nextAction(NA({ browser: false })), { state: "STOP", calls: 0 });
  assert.deepEqual(nextAction(NA({ start: "" })), { state: "STOP", calls: 0 });
  assert.deepEqual(nextAction(NA({ message: 3 })), { state: "STOP", calls: 0 });
});

test("[차이 D13] 흐름도 B3은 후보와 에이전트만 적었다. 구현은 단서 종류도 지원 목록(ACCOUNT·URL)으로 검사한다", () => {
  assert.deepEqual(nextAction(NA({ modelAnswer: { delegate: "Planner", clue: "PHONE" } })), {
    state: "INVALID",
    calls: 0,
  });
});

// 일치 R02 확인: 정의 전체가 맞으면 시작 에이전트 목록은 판정 함수가 아닌 checkPublicNetworks에서도 나온다.
test("[일치 R02 전체] 스키마가 맞지 않으면 판정 함수가 통과해도 최종 출력은 INVALID", () => {
  const result = { networks: [{ name: "Alpha", front_man: "Intake", hocon: "alpha.hocon" }] };
  const definitions = { "alpha.hocon": { tools: [{ name: "Intake" }] } };
  const [entry] = checkPublicNetworks(result, definitions);
  assert.deepEqual(entry.output, { state: "INVALID" });
});
