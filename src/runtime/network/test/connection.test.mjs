// R01 → R02 → 다음 단계 연결 시험 (티켓 R02-04). R05는 만들지 않고, 가짜 다음 단계로 R02 경계만 확인합니다.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkSiteNetworks } from "../site.mjs";
import { checkSitePublicList } from "../../public/index.mjs";
import { virtualDeskDefinition } from "./cases.mjs";

const SITE_MJS = fileURLToPath(new URL("../site.mjs", import.meta.url));
const FAKE_FETCH = new URL("./fixtures/fake-fetch.mjs", import.meta.url).href;

// site.mjs를 실제 명령으로 실행합니다. 원격 응답은 files(경로 → JSON)로만 돌려줍니다.
function runCli(url, files) {
  return spawnSync(process.execPath, ["--import", FAKE_FETCH, SITE_MJS, url], {
    encoding: "utf8",
    env: { ...process.env, R02_FAKE_FILES: JSON.stringify(files) },
  });
}

describe("방문자 키와 정의 속 값은 로그나 주소에 남지 않는다", () => {
  const manifest = (hocon) => ({ networks: [{ name: "DESK", front_man: "Intake", hocon }] });

  test("계정 정보가 든 정의 주소 때문에 요청이 실패해도 그 값을 출력하지 않는다", () => {
    const run = runCli("https://desk.example", {
      "/agent-manifest.json": manifest("https://visitor:SECRET-PASSWORD@desk.example/desk.network.json"),
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /network-error/);
    assert.doesNotMatch(run.stdout + run.stderr, /SECRET-PASSWORD|visitor/);
  });

  test("돌려주는 problems에도 남지 않는다", async () => {
    const { problems } = await checkSiteNetworks("https://visitor:SECRET-PASSWORD@desk.example", {
      fetchImpl: async (url) => new Request(url),
    });
    assert.ok(problems.length > 0);
    assert.doesNotMatch(JSON.stringify(problems), /SECRET-PASSWORD|visitor/);
  });
});

describe("명령줄은 거절 사유와 경고를 알린다", () => {
  const manifest = { networks: [{ name: "DESK", front_man: "Intake", hocon: "desk.network.json" }] };

  test("표준 출력은 명세 출력만, 표준 오류에 네트워크별 규칙과 위치", () => {
    const definition = virtualDeskDefinition();
    definition.tools[1].instructions = "${SECRET-PLAN}";
    const run = runCli("https://desk.example", {
      "/agent-manifest.json": manifest,
      "/desk.network.json": definition,
    });
    assert.equal(run.status, 1);
    assert.deepEqual(JSON.parse(run.stdout), { DESK: { state: "INVALID" } });
    assert.match(run.stderr, /DESK FAIL definition\.unresolved input\.resolved/);
    assert.match(run.stderr, /DESK WARN peer\.same_site input\.peers\[0\]/);
    assert.doesNotMatch(run.stderr, /SECRET-PLAN/);
  });
});

// 원격 요청을 모두 기록합니다. 전역 fetch도 감시해 R01이 받은 fetchImpl 밖의 요청까지 잡습니다.
async function withRecordedFetch(files, run) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    const { pathname } = new URL(url);
    const headers = { "access-control-allow-origin": "*" };
    if (!Object.hasOwn(files, pathname)) return new Response("not found", { status: 404, headers });
    return new Response(JSON.stringify(files[pathname]), { status: 200, headers });
  };
  const original = globalThis.fetch;
  globalThis.fetch = fetchImpl;
  try {
    return { value: await run(fetchImpl), calls };
  } finally {
    globalThis.fetch = original;
  }
}

// R05 대신 쓰는 가짜 다음 단계: start를 받은 네트워크에서만 모델을 한 번 부릅니다 (spec 28).
function fakeNextStep({ networks }) {
  const modelCalls = [];
  for (const { output } of networks) if ("start" in output) modelCalls.push(output.start);
  return modelCalls;
}

const deskManifest = { networks: [{ name: "DESK", front_man: "Intake", hocon: "desk.network.json" }] };
const deskFiles = (definition = virtualDeskDefinition()) => ({
  "/agent-manifest.json": deskManifest,
  "/desk.network.json": definition,
});

describe("R01이 게시한 정의 → start와 available", () => {
  for (const [site, folder, front] of [
    ["social", "social-agent", "SocialAgent"],
    ["video", "video-agent", "VideoAgent"],
  ]) {
    test(`게시용 ${site} 매니페스트와 저장소의 실제 정의`, async () => {
      const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
      const files = {
        "/agent-manifest.json": read(`../../public/site/${site}/agent-manifest.json`),
        [`/${site}.network.json`]: read(`../../../platform/${folder}/${site}.network.json`),
      };
      const { value } = await withRecordedFetch(files, (fetchImpl) =>
        checkSiteNetworks("https://site.example", { fetchImpl }),
      );
      assert.deepEqual(value.networks.map(({ output }) => output), [{ start: front, available: [] }]);
    });
  }
});

describe("다음 단계는 start가 있을 때만 시작한다", () => {
  const next = async (files) => {
    const { value, calls } = await withRecordedFetch(files, (fetchImpl) =>
      checkSiteNetworks("https://desk.example", { fetchImpl }),
    );
    return { ...value, calls, modelCalls: fakeNextStep(value) };
  };

  test("대조: 정상 정의면 다음 단계가 모델을 부른다", async () => {
    assert.deepEqual((await next(deskFiles())).modelCalls, ["Intake"]);
  });

  test("R02가 INVALID면 모델 호출 0회", async () => {
    const definition = virtualDeskDefinition();
    definition.tools[0].name = "Intkae";
    const { networks, modelCalls, calls } = await next(deskFiles(definition));
    assert.deepEqual(networks.map(({ output }) => output), [{ state: "INVALID" }]);
    assert.deepEqual(modelCalls, []);
    // 원격 요청은 R01의 공개 파일 읽기뿐이고 모델 주소로 가는 요청이 없습니다.
    assert.deepEqual(calls, [
      "https://desk.example/agent-manifest.json",
      "https://desk.example/desk.network.json",
    ]);
  });

  for (const [scenario, files] of [
    ["정의 파일 없음", { "/agent-manifest.json": deskManifest }],
    ["공개 파일에 키", deskFiles({ ...virtualDeskDefinition(), note: "sk-ant-FAKEFAKEFAKEFAKE0000" })],
  ]) {
    test(`R01 배포 실패(${scenario})면 R02 결과가 없고 다음 단계가 시작되지 않는다`, async () => {
      const { publicList, networks, modelCalls } = await next(files);
      assert.deepEqual(publicList, { state: "INVALID" });
      assert.deepEqual(networks, []);
      assert.deepEqual(modelCalls, []);
    });
  }

  test("R01 배포 실패면 명령은 판정을 출력하지 않고 실패로 끝난다", () => {
    const run = runCli("https://desk.example", { "/agent-manifest.json": deskManifest });
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "");
    assert.match(run.stderr, /R01 배포 오류/);
  });
});

describe("R02는 원격 요청을 더하지 않는다", () => {
  for (const [scenario, change] of [
    ["정상 정의", () => {}],
    ["https 협력 사이트", (d) => (d.tools[0].tools = ["https://social.example/SOCIAL"])],
    ["MCP 서버 참조", (d) => (d.tools[0].tools = ["https://tools.example/mcp"])],
    ["거절되는 정의", (d) => (d.tools[0].tools = ["Missing"])],
  ]) {
    test(`R01 단독과 요청 목록이 같다: ${scenario}`, async () => {
      const definition = virtualDeskDefinition();
      change(definition);
      const alone = await withRecordedFetch(deskFiles(definition), (fetchImpl) =>
        checkSitePublicList("https://desk.example", { fetchImpl }),
      );
      const joined = await withRecordedFetch(deskFiles(definition), (fetchImpl) =>
        checkSiteNetworks("https://desk.example", { fetchImpl }),
      );
      assert.equal(alone.calls.length, 2);
      assert.deepEqual(joined.calls, alone.calls);
    });
  }
});
