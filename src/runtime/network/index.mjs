// R02 진입점 (브라우저와 Node 공용): 스키마 검증, 변환 함수, 판정 함수를 이어 붙입니다.
//
// 이 파일과 여기서 가져오는 파일은 node: 모듈을 쓰지 않아 브라우저에서 그대로 import할 수 있습니다.
// R01과 실제 주소를 이어 시험하는 코드는 Node 전용 site.mjs에 따로 있습니다.

import { checkNetworkDefinition, findRejection } from "./judge.mjs";
import { fromPublicList } from "./from-public-list.mjs";
import { checkDefinitionSchema } from "./schema.mjs";

export { checkNetworkDefinition } from "./judge.mjs";
export { toDefinitionInput } from "./from-public-list.mjs";
export { checkDefinitionSchema } from "./schema.mjs";

// 협력 참조가 가리키는 사이트입니다. "/이름"은 정의가 있는 사이트라 주소를 알 수 없어 빈 값으로 둡니다.
const peerSite = (ref) => (ref.startsWith("/") ? "" : new URL(ref).host);

// 통과는 시키되 알려야 하는 것들입니다. 판정 결과(output)는 바꾸지 않습니다.
function findWarnings(definition, input, peerRefs) {
  const problems = [];
  // Neuro SAN은 첫 항목을, 다른 런타임은 다른 기준으로 진입점을 고르므로 거절하지 않고 알립니다.
  // front가 에이전트가 아니면 판정 함수가 거절하므로 여기서는 보지 않습니다.
  if (input.agents.includes(input.front) && definition.tools[0]?.name !== input.front) {
    problems.push({ level: "WARN", rule: "front.not_first", path: "input.front" });
  }
  // input.peers는 peerRefs에서 이름만 뽑은 것이라 위치가 일치합니다.
  const sitesByName = new Map();
  peerRefs.forEach(({ name, ref }, index) => {
    const path = `input.peers[${index}]`;
    // "/이름"은 Neuro SAN 전용 문법입니다. 공개 정의에는 전체 https 주소를 적습니다.
    if (ref.startsWith("/")) problems.push({ level: "WARN", rule: "peer.same_site", path });
    // 규격은 http도 받지만 공개 정의에는 https 주소를 적기로 했고, 검사기도 WARN을 냅니다.
    if (/^http:/i.test(ref)) problems.push({ level: "WARN", rule: "peer.not_https", path });
    // available은 이름을 한 번씩만 내므로, 지워지는 쪽을 경고로 남깁니다.
    // 같은 사이트를 다시 적은 것과 이름만 같은 다른 사이트는 구분해 알립니다.
    const site = peerSite(ref);
    const sites = sitesByName.get(name) ?? new Set();
    if (sites.size > 0) {
      const rule = sites.has(site) ? "peer.duplicate" : "peer.name_shared";
      problems.push({ level: "WARN", rule, path });
    }
    sitesByName.set(name, sites.add(site));
  });
  return problems;
}

// R01이 넘긴 값(result, definitions, links)으로 네트워크마다 판정합니다. links는 없어도 됩니다.
// 스키마 검증(지시문·허용 규칙·입출력 스키마)과 판정 함수(명세 입력 7칸)를 모두 통과해야 합니다.
// 반환 [{ name, output, peerRefs, problems }]
//   output    명세 출력 그대로: { start, available } 또는 { state: "INVALID" }
//   peerRefs  협력 네트워크 이름과 원래 참조 (통과한 경우에만, R03 이름 조회용)
//   problems  거절 사유와 경고 [{ level: "FAIL"|"WARN", rule, path }] (값은 담지 않음)
//             스키마 검증의 위치는 정의 JSON 기준(tools[0].allow),
//             판정 함수의 위치는 입력 7칸 기준(input.agents[2])이며 처음 어긴 규칙 하나입니다.
// R01이 배포 오류면 판정할 네트워크가 없으므로 빈 배열입니다.
export function checkPublicNetworks(result, definitions, links) {
  return fromPublicList(result, definitions, links).map(({ name, front_man, definition, input, peerRefs }) => {
    const schema = checkDefinitionSchema(definition, { front: front_man });
    const judged = checkNetworkDefinition(input);
    const output = schema.valid ? judged : { state: "INVALID" };
    const rejection = findRejection(input);
    const problems = [...schema.problems, ...findWarnings(definition, input, peerRefs)];
    if (rejection) problems.push({ level: "FAIL", ...rejection });
    return { name, output, peerRefs: "start" in output ? peerRefs : [], problems };
  });
}
