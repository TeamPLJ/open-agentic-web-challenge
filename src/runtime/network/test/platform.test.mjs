// 저장소에 있는 실제 플랫폼 정의(P02, P03)가 R02를 통과하는지 확인합니다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkPublicNetworks, toDefinitionInput } from "../index.mjs";

const PLATFORMS = [
  { name: "SOCIAL", front_man: "SocialAgent", hocon: "social.network.json", folder: "social-agent" },
  { name: "VIDEO", front_man: "VideoAgent", hocon: "video.network.json", folder: "video-agent" },
];

for (const { folder, ...network } of PLATFORMS) {
  const url = new URL(`../../../platform/${folder}/${network.hocon}`, import.meta.url);
  const read = () => JSON.parse(readFileSync(url, "utf8"));

  test(`${network.name} 정의를 문제 없이 통과시킨다`, () => {
    const definitions = { [network.hocon]: read() };
    assert.deepEqual(checkPublicNetworks({ networks: [network] }, definitions), [
      { name: network.name, output: { start: network.front_man, available: [] }, peerRefs: [], problems: [] },
    ]);
    assert.equal(toDefinitionInput(network, definitions).mcp.length, 1);
  });

  test(`${network.name} 정의에 선언되지 않은 참조를 넣으면 거절한다`, () => {
    const definition = read();
    definition.tools[0].tools.push("Missing");
    const [{ output }] = checkPublicNetworks({ networks: [network] }, { [network.hocon]: definition });
    assert.deepEqual(output, { state: "INVALID" });
  });
}
