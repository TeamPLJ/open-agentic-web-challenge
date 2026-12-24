// R01과 이어 붙인 시험: 실제 주소 대신 가짜 fetch로 매니페스트와 정의를 돌려줍니다.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { checkSiteNetworks } from "../site.mjs";
import { virtualDeskDefinition } from "./cases.mjs";
import { createFakeFetch } from "./fixtures/fake-fetch.mjs";

const ORIGIN = "https://desk.example";
const MANIFEST = {
  networks: [{ name: "DESK", front_man: "Intake", hocon: "desk.network.json" }],
};

describe("R01 → R02 연결 (가짜 사이트)", () => {
  test("정상 사이트: R01 공개 목록과 정의로 진입점과 협력 사이트를 낸다", async () => {
    const { fetchImpl } = createFakeFetch({
      "/agent-manifest.json": MANIFEST,
      "/desk.network.json": virtualDeskDefinition(),
    });
    const { publicList, networks } = await checkSiteNetworks(ORIGIN, { fetchImpl });
    assert.deepEqual(publicList, MANIFEST);
    assert.deepEqual(networks.map(({ name, output }) => ({ name, output })), [
      { name: "DESK", output: { start: "Intake", available: ["SOCIAL", "VIDEO"] } },
    ]);
  });

  test("links.json의 심볼이 available까지 이어지고, 읽기 경고는 따로 낸다", async () => {
    const definition = virtualDeskDefinition();
    const planner = definition.tools.find((entry) => entry.name === "Planner");
    (planner.tools ??= []).push("transit");
    const files = { "/agent-manifest.json": MANIFEST, "/desk.network.json": definition,
      "/links.json": { version: 1, networks: { DESK: { transit: "https://peer.example/agents/transit" } } } };
    const linked = await checkSiteNetworks(ORIGIN, { fetchImpl: createFakeFetch(files).fetchImpl });
    assert.deepEqual(linked.networks[0].output, { start: "Intake", available: ["SOCIAL", "VIDEO", "transit"] });
    assert.deepEqual(linked.warnings, []);

    files["/links.json"] = [];
    const broken = await checkSiteNetworks(ORIGIN, { fetchImpl: createFakeFetch(files).fetchImpl });
    assert.deepEqual(broken.networks[0].output, { state: "INVALID" });
    assert.deepEqual(broken.warnings.map((warning) => warning.kind), ["bad-links"]);
  });

  test("R01이 매니페스트를 거절하면(같은 네트워크 이름 두 번) 정의를 넘기지 않고 R02 결과 없음", async () => {
    const twice = { networks: [MANIFEST.networks[0], MANIFEST.networks[0]] };
    const { fetchImpl } = createFakeFetch({ "/agent-manifest.json": twice, "/desk.network.json": virtualDeskDefinition() });
    const { publicList, networks } = await checkSiteNetworks(ORIGIN, { fetchImpl });
    assert.deepEqual(publicList, { state: "INVALID" });
    assert.deepEqual(networks, []);
  });

  test("--origin으로 준 출처를 R01 요청에 그대로 쓴다", async () => {
    const origins = [];
    const { fetchImpl: inner } = createFakeFetch({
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
    const { fetchImpl } = createFakeFetch(
      { "/agent-manifest.json": MANIFEST, "/desk.network.json": virtualDeskDefinition() },
      { cors: false },
    );
    const { networks } = await checkSiteNetworks(ORIGIN, { fetchImpl });
    assert.deepEqual(networks, []);
  });
});
