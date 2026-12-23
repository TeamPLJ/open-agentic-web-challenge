// R01 판정 함수: "다른 탭에서 정의를 읽을 수 있나요?"
//
// 입력  { networks: [{ name, front_man, hocon }], https: boolean, cors: boolean }
// 출력  성공 → { networks: [{ name, front_man, hocon }] }   (공개 목록)
//       실패 → { state: "INVALID" }                          (배포 오류)
//
// 이 함수는 순수 함수입니다. 네트워크 호출, 파일 저장, 로그 출력을 하지 않습니다.
// 입력은 모두 신뢰하지 않고 이 함수가 직접 검증합니다.
// 명세에 함수 이름이 정해져 있지 않아 담당자가 checkPublicList로 정했습니다.

export const REQUIRED_FIELDS = Object.freeze(["name", "front_man", "hocon"]);
// 대회 기술 규격의 검사 M3: 매니페스트 하나에 네트워크는 1~20개입니다.
export const MAX_NETWORKS = 20;

const invalid = () => ({ state: "INVALID" });

// 공백뿐인 문자열도 빈 값으로 봅니다 (명세 5 · 진입점 공백).
const isFilledString = (value) => typeof value === "string" && value.trim() !== "";

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function checkPublicList(input) {
  if (!isPlainObject(input)) return invalid();

  // https와 cors는 정확히 true일 때만 통과합니다. "true" 같은 문자열은 거절합니다.
  if (input.https !== true || input.cors !== true) return invalid();

  const { networks } = input;
  // 게시할 네트워크가 하나도 없으면 공개 목록이 아니라 배포 오류로 봅니다 (담당자 결정).
  if (!Array.isArray(networks) || networks.length === 0) return invalid();
  if (networks.length > MAX_NETWORKS) return invalid();

  const seenNames = new Set();
  for (const network of networks) {
    if (!isPlainObject(network)) return invalid();
    // 필드가 없거나 공백이면 실패합니다. 예시값 등 기본값으로 채우지 않습니다.
    if (!REQUIRED_FIELDS.every((field) => isFilledString(network[field]))) return invalid();
    // 네트워크는 name으로 구분합니다. 같은 이름이 있으면 합치지 않고 실패합니다.
    if (seenNames.has(network.name)) return invalid();
    seenNames.add(network.name);
  }

  // 명세의 세 필드만 새 객체로 복사해 넘깁니다. 입력에 섞여 온 다른 값은 내보내지 않습니다.
  return {
    networks: networks.map((network) => ({
      name: network.name,
      front_man: network.front_man,
      hocon: network.hocon,
    })),
  };
}
