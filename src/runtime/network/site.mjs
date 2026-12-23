// R02 Node 연결 코드: R01로 공개 목록과 정의를 읽은 뒤 R02로 판정합니다.
//
// 사용법
//   node src/runtime/network/site.mjs <사이트 또는 매니페스트 HTTPS 주소> [--origin <다른 출처>]
//   --origin은 R01이 CORS를 확인할 때 쓰는 다른 출처입니다 (기본값은 R01의 DEFAULT_PROBE_ORIGIN).
//
// 정의는 R01(checkSitePublicList)이 읽은 것만 씁니다. 이 파일은 따로 내려받지 않습니다.
// R01의 index.mjs가 node:url을 가져오므로 이 파일은 Node 전용입니다. 브라우저에서는 index.mjs를 쓰세요.
// 표준 출력에는 네트워크별 명세 출력만 냅니다. 종료 코드: 모두 통과 0, 하나라도 거절 1, 사용법 오류 2

import { pathToFileURL } from "node:url";
import { checkSitePublicList } from "../public/index.mjs";
import { checkPublicNetworks } from "./index.mjs";

export async function checkSiteNetworks(url, options = {}) {
  const { result, problems, definitions } = await checkSitePublicList(url, options);
  return { publicList: result, problems, networks: checkPublicNetworks(result, definitions) };
}

const USAGE = "사용법: node src/runtime/network/site.mjs <HTTPS 주소> [--origin <다른 출처>]\n";

async function main(argv) {
  const args = [...argv];
  const options = {};
  const originIndex = args.indexOf("--origin");
  if (originIndex !== -1) {
    options.origin = args[originIndex + 1];
    args.splice(originIndex, 2);
  }
  const [url] = args;
  if (!url || ("origin" in options && !options.origin)) {
    process.stderr.write(USAGE);
    return 2;
  }
  const { publicList, problems, networks } = await checkSiteNetworks(url, options);
  if (!("networks" in publicList)) {
    process.stderr.write("R01 배포 오류: 판정할 네트워크가 없습니다.\n");
    for (const problem of problems) process.stderr.write(`배포 오류 원인: ${JSON.stringify(problem)}\n`);
    return 1;
  }
  const report = Object.fromEntries(networks.map(({ name, output }) => [name, output]));
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  return networks.every(({ output }) => "start" in output) ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await main(process.argv.slice(2));
}
