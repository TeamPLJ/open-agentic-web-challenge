// R01과 이어 붙인 시험: 실제 주소 대신 가짜 fetch로 매니페스트와 정의를 돌려줍니다.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkSiteNetworks } from "../site.mjs";
import { checkSitePublicList } from "../../public/index.mjs";
import { virtualDeskDefinition, mcpStyleDeskDefinition } from "./cases.mjs";

const ORIGIN = "https://desk.example";
const MANIFEST = {
  networks: [{ name: "DESK", front_man: "Intake", hocon: "desk.network.json" }],
};

function fakeSite(files, { cors = true } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const path = new URL(url).pathname;
    const body = files[path];
    const headers = new Headers({ "content-type": "application/json" });
    if (cors) headers.set("access-control-allow-origin", "*");
    if (body === undefined) return new Response("not found", { status: 404, headers });
    return new Response(JSON.stringify(body), { status: 200, headers });
  };
  return { fetchImpl, calls };
}

describe("R01 → R02 연결 (가짜 사이트)", () => {
  test("정상 사이트: R01 공개 목록과 정의로 진입점과 협력 사이트를 낸다", async () => {
    const { fetchImpl } = fakeSite({
      "/agent-manifest.json": MANIFEST,
      "/desk.network.json": virtualDeskDefinition(),
    });
    const { publicList, networks } = await checkSiteNetworks(ORIGIN, { fetchImpl });
    assert.deepEqual(publicList, MANIFEST);
    assert.deepEqual(networks.map(({ name, output }) => ({ name, output })), [
      { name: "DESK", output: { start: "Intake", available: ["SOCIAL", "VIDEO"] } },
    ]);
  });

  test("R02는 정의를 직접 내려받지 않는다: 요청 수가 R01 단독과 같다", async () => {
    const files = { "/agent-manifest.json": MANIFEST, "/desk.network.json": virtualDeskDefinition() };
    const r01Only = fakeSite(files);
    await checkSitePublicList(ORIGIN, { fetchImpl: r01Only.fetchImpl });
    const withR02 = fakeSite(files);
    await checkSiteNetworks(ORIGIN, { fetchImpl: withR02.fetchImpl });
    assert.deepEqual(withR02.calls, r01Only.calls);
  });

  test("정의에 오타 Intkae만 있으면 정의 거절", async () => {
    const definition = virtualDeskDefinition();
    definition.tools[0].name = "Intkae";
    const { fetchImpl } = fakeSite({ "/agent-manifest.json": MANIFEST, "/desk.network.json": definition });
    const { networks } = await checkSiteNetworks(ORIGIN, { fetchImpl });
    assert.deepEqual(networks[0].output, { state: "INVALID" });
  });

  test("정의 파일이 없으면 R01이 배포 오류를 내고 R02는 판정할 네트워크가 없다", async () => {
    const { fetchImpl } = fakeSite({ "/agent-manifest.json": MANIFEST });
    const { publicList, networks } = await checkSiteNetworks(ORIGIN, { fetchImpl });
    assert.deepEqual(publicList, { state: "INVALID" });
    assert.deepEqual(networks, []);
  });

  test("R01의 게시용 DESK 매니페스트(llm_router·allowed_peers 포함)로도 통과", async () => {
    const manifest = JSON.parse(
      readFileSync(new URL("../../public/site/desk/agent-manifest.json", import.meta.url), "utf8"),
    );
    const { fetchImpl } = fakeSite({
      "/agent-manifest.json": manifest,
      "/desk.network.json": mcpStyleDeskDefinition(),
    });
    const { publicList, networks } = await checkSiteNetworks(ORIGIN, { fetchImpl });
    assert.deepEqual(publicList, { networks: manifest.networks });
    assert.deepEqual(networks[0].output, { start: "Intake", available: ["SOCIAL", "VIDEO"] });
  });

  test("R01이 매니페스트를 거절하면(같은 네트워크 이름 두 번) 정의를 넘기지 않고 R02 결과 없음", async () => {
    const twice = { networks: [MANIFEST.networks[0], MANIFEST.networks[0]] };
    const { fetchImpl } = fakeSite({ "/agent-manifest.json": twice, "/desk.network.json": virtualDeskDefinition() });
    const { publicList, networks } = await checkSiteNetworks(ORIGIN, { fetchImpl });
    assert.deepEqual(publicList, { state: "INVALID" });
    assert.deepEqual(networks, []);
  });

  test("--origin으로 준 출처를 R01 요청에 그대로 쓴다", async () => {
    const origins = [];
    const { fetchImpl: inner } = fakeSite({
      "/agent-manifest.json": MANIFEST,
      "/desk.network.json": virtualDeskDefinition(),
    });
    const fetchImpl = (url, init) => {
      origins.push(init?.headers?.Origin);
      return inner(url, init);
    };
    await checkSiteNetworks(ORIGIN, { fetchImpl, origin: "https://caller.example" });
    assert.ok(origins.length > 0);
    assert.ok(origins.every((origin) => origin === "https://caller.example"));
  });

  test("CORS가 없으면 R01 배포 오류, R02 결과 없음", async () => {
    const { fetchImpl } = fakeSite(
      { "/agent-manifest.json": MANIFEST, "/desk.network.json": virtualDeskDefinition() },
      { cors: false },
    );
    const { networks } = await checkSiteNetworks(ORIGIN, { fetchImpl });
    assert.deepEqual(networks, []);
  });
});
