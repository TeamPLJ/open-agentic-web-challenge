import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { probeSite, toManifestUrl, redactUrl } from "../probe.mjs";
import { checkSitePublicList } from "../index.mjs";

// 가짜 HTTP: 실제 서버 없이 사이트 응답을 흉내 냅니다. 매 시험마다 새로 만듭니다 (독립 시험).
const SITE = "https://social.example";
const ORIGIN = "https://desk.example";
const SOCIAL = { name: "SOCIAL", front_man: "SocialAgent", hocon: "social.network.json" };
const CORS = { "access-control-allow-origin": "*" };

const json = (body, headers = CORS, status = 200) => ({ status, headers, body: JSON.stringify(body) });
const redirect = (location, headers = CORS, status = 302) => ({ status, headers: { ...headers, location }, body: "" });

function fakeSite(routes) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const route = routes[url];
    if (!route) return new Response("not found", { status: 404, headers: CORS });
    if (route instanceof Error) throw route;
    return new Response(route.body === "" ? null : route.body, { status: route.status, headers: route.headers });
  };
  return { fetchImpl, calls };
}

const goodRoutes = () => ({
  [`${SITE}/agent-manifest.json`]: json({ networks: [SOCIAL], default_router: "ignored-here" }),
  [`${SITE}/social.network.json`]: json({ name: "SOCIAL" }),
});

const run = (routes, options = {}) => {
  const site = fakeSite(routes);
  return { site, promise: checkSitePublicList(SITE, { origin: ORIGIN, fetchImpl: site.fetchImpl, ...options }) };
};

describe("정상 게시", () => {
  test("매니페스트와 정의를 모두 읽으면 공개 목록", async () => {
    const { promise, site } = run(goodRoutes());
    const { result, problems } = await promise;
    assert.deepStrictEqual(result, { networks: [SOCIAL] });
    assert.deepStrictEqual(problems, []);
    assert.deepStrictEqual(site.calls.map((c) => c.url), [
      `${SITE}/agent-manifest.json`,
      `${SITE}/social.network.json`,
      `${SITE}/links.json`,
    ]);
  });

  test("요청에 쿠키·인증 정보를 싣지 않고 Origin을 붙이며 리디렉션은 수동", async () => {
    const { promise, site } = run(goodRoutes());
    await promise;
    for (const { init } of site.calls) {
      assert.equal(init.method, "GET");
      assert.equal(init.credentials, "omit");
      assert.equal(init.redirect, "manual");
      assert.equal(init.headers.Origin, ORIGIN);
      const names = Object.keys(init.headers).map((h) => h.toLowerCase());
      assert.ok(!names.includes("cookie"));
      assert.ok(!names.includes("authorization"));
    }
  });

  test("Access-Control-Allow-Origin이 요청 출처와 같아도 통과", async () => {
    const own = { "access-control-allow-origin": ORIGIN };
    const { promise } = run({
      [`${SITE}/agent-manifest.json`]: json({ networks: [SOCIAL] }, own),
      [`${SITE}/social.network.json`]: json({}, own),
    });
    assert.deepStrictEqual((await promise).result, { networks: [SOCIAL] });
  });

  test("CORS 헤더가 있는 리디렉션은 따라가서 통과", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/social.network.json`] = redirect(`${SITE}/defs/social.json`);
    routes[`${SITE}/defs/social.json`] = json({});
    const { promise } = run(routes);
    assert.deepStrictEqual((await promise).result, { networks: [SOCIAL] });
  });

  test("hocon은 매니페스트 위치 기준 상대 경로로 읽음", async () => {
    const site = fakeSite({
      [`${SITE}/agents/agent-manifest.json`]: json({ networks: [SOCIAL] }),
      [`${SITE}/agents/social.network.json`]: json({}),
    });
    // 진입 주소를 매니페스트 파일로 직접 줌
    const probed = await probeSite(`${SITE}/agents/agent-manifest.json`, { origin: ORIGIN, fetchImpl: site.fetchImpl });
    assert.equal(probed.input.cors, true);
    assert.equal(site.calls[1].url, `${SITE}/agents/social.network.json`);
  });

  test("같은 정의 주소는 한 번만 요청", async () => {
    const routes = goodRoutes();
    const other = { name: "SOCIAL2", front_man: "SocialAgent", hocon: "social.network.json" };
    routes[`${SITE}/agent-manifest.json`] = json({ networks: [SOCIAL, other] });
    const { promise, site } = run(routes);
    await promise;
    assert.equal(site.calls.filter((c) => c.url.endsWith("social.network.json")).length, 1);
  });
});

describe("배포 오류 (INVALID)", () => {
  const INVALID = { state: "INVALID" };

  const expectInvalid = async (routes, kind, options) => {
    const { promise } = run(routes, options);
    const { result, problems } = await promise;
    assert.deepStrictEqual(result, INVALID);
    assert.ok(problems.some((p) => p.kind === kind), `원인 ${kind} 없음: ${JSON.stringify(problems)}`);
    return problems;
  };

  test("매니페스트에 CORS 헤더 없음", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/agent-manifest.json`] = json({ networks: [SOCIAL] }, {});
    await expectInvalid(routes, "cors-blocked");
  });

  test("정의 파일에만 CORS 헤더 없음", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/social.network.json`] = json({}, {});
    await expectInvalid(routes, "cors-blocked");
  });

  test("CORS 헤더가 다른 출처를 허용", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/agent-manifest.json`] = json({ networks: [SOCIAL] }, { "access-control-allow-origin": "https://other.example" });
    await expectInvalid(routes, "cors-blocked");
  });

  test("리디렉션 중간 응답에 CORS 헤더 없음", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/social.network.json`] = redirect(`${SITE}/defs/social.json`, {});
    routes[`${SITE}/defs/social.json`] = json({});
    await expectInvalid(routes, "cors-blocked");
  });

  test("리디렉션이 http로 내려감", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/social.network.json`] = redirect("http://social.example/social.network.json");
    const { promise } = run(routes);
    const { result, problems } = await promise;
    assert.deepStrictEqual(result, INVALID);
    assert.ok(problems.some((p) => p.kind === "not-https"));
  });

  test("http 주소로 시작하면 요청 자체를 보내지 않음", async () => {
    const site = fakeSite(goodRoutes());
    const probed = await probeSite("http://social.example", { origin: ORIGIN, fetchImpl: site.fetchImpl });
    assert.equal(probed.input.https, false);
    assert.equal(site.calls.length, 0);
  });

  test("hocon이 http 절대 주소", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/agent-manifest.json`] = json({ networks: [{ ...SOCIAL, hocon: "http://social.example/x.json" }] });
    await expectInvalid(routes, "not-https");
  });

  test("정의 파일 404 (누락)", async () => {
    const routes = goodRoutes();
    delete routes[`${SITE}/social.network.json`];
    await expectInvalid(routes, "http-status");
  });

  test("쿠키 없으면 로그인 요구 (401)", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/agent-manifest.json`] = json({ error: "login" }, CORS, 401);
    await expectInvalid(routes, "http-status");
  });

  test("로그인 페이지로 리디렉션된 뒤 HTML 응답", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/agent-manifest.json`] = redirect(`${SITE}/login`);
    routes[`${SITE}/login`] = { status: 200, headers: CORS, body: "<html>login</html>" };
    await expectInvalid(routes, "bad-json");
  });

  test("리디렉션 순환", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/agent-manifest.json`] = redirect(`${SITE}/a`);
    routes[`${SITE}/a`] = redirect(`${SITE}/agent-manifest.json`);
    await expectInvalid(routes, "too-many-redirects");
  });

  test("매니페스트가 JSON이 아님", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/agent-manifest.json`] = { status: 200, headers: CORS, body: "networks: SOCIAL" };
    await expectInvalid(routes, "bad-json");
  });

  test("매니페스트에 networks 배열 없음", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/agent-manifest.json`] = json({ network: SOCIAL });
    await expectInvalid(routes, "no-networks");
  });

  test("네트워크 오류", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/agent-manifest.json`] = new Error("ECONNREFUSED");
    await expectInvalid(routes, "network-error");
  });

  test("네트워크 수가 한도 초과", async () => {
    const routes = goodRoutes();
    const many = Array.from({ length: 3 }, (_, i) => ({ ...SOCIAL, name: `N${i}` }));
    routes[`${SITE}/agent-manifest.json`] = json({ networks: many });
    await expectInvalid(routes, "too-many-networks", { maxNetworks: 2 });
  });

  test("모두 읽혀도 매니페스트 내용이 틀리면 판정 함수가 거절 (중복 이름)", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/agent-manifest.json`] = json({ networks: [SOCIAL, SOCIAL] });
    const { promise } = run(routes);
    const { result, problems } = await promise;
    assert.deepStrictEqual(result, INVALID);
    assert.deepStrictEqual(problems, []);
  });
});

describe("규격 반영 (대회 검사기)", () => {
  const INVALID = { state: "INVALID" };

  test("리디렉션이 루프백 주소로 감", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/social.network.json`] = redirect("https://127.0.0.1/social.network.json");
    const { promise } = run(routes);
    const { result, problems } = await promise;
    assert.deepStrictEqual(result, INVALID);
    assert.ok(problems.some((p) => p.kind === "loopback"));
  });

  test("정의 파일에 모델 제공자 키가 있으면 INVALID이고 키는 기록하지 않음", async () => {
    const secret = "sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWX";
    const routes = goodRoutes();
    routes[`${SITE}/social.network.json`] = json({ name: "SOCIAL", api_key: secret });
    const { promise } = run(routes);
    const { result, problems } = await promise;
    assert.deepStrictEqual(result, INVALID);
    assert.ok(problems.some((p) => p.kind === "secret-in-public-file"));
    assert.ok(!JSON.stringify(problems).includes(secret));
  });

  test("매니페스트에 Bearer 토큰이 있으면 INVALID", async () => {
    const routes = goodRoutes();
    routes[`${SITE}/agent-manifest.json`] = json({
      networks: [SOCIAL],
      llm_router: { base_url: "/llm", headers: { Authorization: "Bearer abcdefghijklmnopqrstuvwxyz012345" } },
    });
    const { promise } = run(routes);
    assert.deepStrictEqual((await promise).result, INVALID);
  });

  test("게시용 DESK 매니페스트와 네트워크 정의가 검사를 통과하고 서로 맞음", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (file) => readFileSync(new URL(`../site/desk/${file}`, import.meta.url), "utf8");
    const manifest = JSON.parse(read("agent-manifest.json"));
    const routes = {};
    for (const file of ["agent-manifest.json", "desk.network.json"]) {
      routes[`https://desk.example/${file}`] = json(JSON.parse(read(file)));
    }
    const { result, problems, definitions } = await checkSitePublicList("https://desk.example", {
      origin: ORIGIN,
      fetchImpl: fakeSite(routes).fetchImpl,
    });
    assert.deepStrictEqual(problems, []);
    assert.deepStrictEqual(result, { networks: manifest.networks });

    const agents = definitions["desk.network.json"].tools;
    const names = agents.map((agent) => agent.name);
    assert.deepStrictEqual(names, ["Intake", "Planner", "Drafter", "Normalizer"]);
    assert.equal(manifest.networks[0].front_man, names[0]);
    for (const ref of agents.flatMap((agent) => agent.tools ?? [])) {
      if (names.includes(ref)) continue;
      assert.ok(manifest.allowed_peers.includes(new URL(ref).origin), `허용하지 않은 협력 주소: ${ref}`);
    }
  });
});

describe("기록에 키를 남기지 않음", () => {
  test("문제 기록의 주소에서 쿼리와 해시를 지움", async () => {
    const site = fakeSite({});
    const probed = await probeSite(`${SITE}/agent-manifest.json?key=sk-secret#t=1`, { origin: ORIGIN, fetchImpl: site.fetchImpl });
    const text = JSON.stringify(probed.problems);
    assert.ok(!text.includes("sk-secret"));
    assert.ok(text.includes(`${SITE}/agent-manifest.json`));
  });

  test("redactUrl", () => {
    assert.equal(redactUrl("https://a.example/p.json?key=1#x"), "https://a.example/p.json");
  });

  // 주소는 가짜입니다. 계정 정보는 문제 기록 어디에도 남으면 안 됩니다 (#97).
  const assertNoAccount = (problems) => {
    const text = JSON.stringify(problems);
    assert.ok(!text.includes("fake-user"), text);
    assert.ok(!text.includes("fake-password"), text);
  };

  test("계정 정보가 든 주소의 네트워크 오류에 계정 정보가 남지 않음", async () => {
    // 실제 fetch는 요청을 보내기 전에 거절하며, 오류 문장에 주소 전체를 담습니다.
    const { problems } = await checkSitePublicList("https://fake-user:fake-password@example.invalid", {
      origin: ORIGIN,
    });
    assert.equal(problems[0].kind, "network-error");
    assertNoAccount(problems);
  });

  test("스킴 없이 적은 계정 정보도 남지 않음", async () => {
    const { problems } = await checkSitePublicList("fake-user:fake-password@example.invalid", {
      origin: ORIGIN,
      fetchImpl: fakeSite({}).fetchImpl,
    });
    assert.equal(problems[0].kind, "not-https");
    assertNoAccount(problems);
  });
});

describe("주소 해석", () => {
  test("사이트 주소면 agent-manifest.json을 붙임", () => {
    assert.equal(toManifestUrl("https://a.example"), "https://a.example/agent-manifest.json");
    assert.equal(toManifestUrl("https://a.example/site"), "https://a.example/site/agent-manifest.json");
    assert.equal(toManifestUrl("https://a.example/x/agent-manifest.json"), "https://a.example/x/agent-manifest.json");
  });
});

describe("links.json (선택 파일)", () => {
  const BINDINGS = { SOCIAL: { transit: "https://peer.example/agents/transit" } };
  const withLinks = (route) => ({ ...goodRoutes(), [`${SITE}/links.json`]: route });
  const read = async (routes) => (await run(routes).promise);

  test("networks 값을 공개 목록과 따로 넘긴다", async () => {
    const { result, links, problems, warnings } = await read(withLinks(json({ version: 1, networks: BINDINGS })));
    assert.deepStrictEqual(result, { networks: [SOCIAL] });
    assert.deepStrictEqual(links, BINDINGS);
    assert.deepStrictEqual([problems, warnings], [[], []]);
  });

  test("파일이 없으면 경고 없이 빈 값", async () => {
    const { result, links, warnings } = await read(goodRoutes());
    assert.deepStrictEqual(result, { networks: [SOCIAL] });
    assert.deepStrictEqual([links, warnings], [{}, []]);
  });

  for (const [scenario, route, kind] of [
    ["CORS 헤더가 없으면", json({ networks: BINDINGS }, {}), "cors-blocked"],
    ["JSON이 아니면", { status: 200, headers: CORS, body: "nope" }, "bad-json"],
    ["서버 오류면", json({}, CORS, 500), "http-status"],
    ["http로 리디렉션되면", redirect("http://social.example/links.json"), "not-https"],
    ["networks가 객체가 아니면", json({ networks: [] }), "bad-links"],
  ]) {
    test(`${scenario} 배포 오류가 아니라 경고이고 빈 값`, async () => {
      const { result, links, problems, warnings } = await read(withLinks(route));
      assert.deepStrictEqual(result, { networks: [SOCIAL] });
      assert.deepStrictEqual([links, problems], [{}, []]);
      assert.deepStrictEqual(warnings.map((w) => w.kind), [kind]);
    });
  }

  test("키가 들어 있으면 INVALID이고 링크를 넘기지 않는다", async () => {
    const secret = "sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWX";
    const { result, links, problems } = await read(withLinks(json({ networks: BINDINGS, key: secret })));
    assert.deepStrictEqual(result, { state: "INVALID" });
    assert.deepStrictEqual(links, {});
    assert.ok(problems.some((p) => p.kind === "secret-in-public-file"));
    assert.ok(!JSON.stringify(problems).includes(secret));
  });
});
