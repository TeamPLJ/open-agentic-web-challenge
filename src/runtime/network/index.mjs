// R02 진입점 (브라우저와 Node 공용): 스키마 검증, 변환 함수, 판정 함수를 이어 붙입니다.
//
// 이 파일과 여기서 가져오는 파일은 node: 모듈을 쓰지 않아 브라우저에서 그대로 import할 수 있습니다.
// R01과 실제 주소를 이어 시험하는 코드는 Node 전용 site.mjs에 따로 있습니다.

import { checkNetworkDefinition, findRejection } from "./judge.mjs";
import { fromPublicList } from "./from-public-list.mjs";
import { checkDefinitionSchema } from "./schema.mjs";

export { checkNetworkDefinition, INPUT_FIELDS, NAME_PATTERN, PEER_NAME_PATTERN } from "./judge.mjs";
export { toDefinitionInput, fromPublicList, lookupDefinition, MALFORMED_PREFIX } from "./from-public-list.mjs";
export { checkDefinitionSchema, isToolEntry } from "./schema.mjs";

// R01이 넘긴 두 값(result, definitions)으로 네트워크마다 판정합니다.
// 스키마 검증(지시문·허용 규칙·입출력 스키마)과 판정 함수(명세 입력 7칸)를 모두 통과해야 합니다.
// 반환 [{ name, output, peerRefs, problems }]
//   output    명세 출력 그대로: { start, available } 또는 { state: "INVALID" }
//   peerRefs  협력 네트워크 이름과 원래 참조 (통과한 경우에만, R03 이름 조회용)
//   problems  거절 사유와 경고 [{ level: "FAIL"|"WARN", rule, path }] (값은 담지 않음)
//             스키마 검증의 위치는 정의 JSON 기준(tools[0].allow),
//             판정 함수의 위치는 입력 7칸 기준(input.agents[2])이며 처음 어긴 규칙 하나입니다.
// R01이 배포 오류면 판정할 네트워크가 없으므로 빈 배열입니다.
export function checkPublicNetworks(result, definitions) {
  return fromPublicList(result, definitions).map(({ name, front_man, definition, input, peerRefs }) => {
    const schema = checkDefinitionSchema(definition, { front: front_man });
    const judged = checkNetworkDefinition(input);
    const output = schema.valid ? judged : { state: "INVALID" };
    const rejection = findRejection(input);
    const problems = rejection ? [...schema.problems, { level: "FAIL", ...rejection }] : schema.problems;
    return { name, output, peerRefs: "start" in output ? peerRefs : [], problems };
  });
}
