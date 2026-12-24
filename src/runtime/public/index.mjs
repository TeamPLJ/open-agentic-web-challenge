// R01 진입점: 검사 모듈로 입력을 계산하고 판정 함수로 공개 목록을 만듭니다.
//
// 사용법
//   node src/runtime/public/index.mjs <사이트 또는 매니페스트 HTTPS 주소> [--origin <다른 출처>]
//
// 표준 출력에는 명세 형식의 결과만 냅니다. 실패 원인은 표준 오류로 냅니다.
// 종료 코드: 공개 목록 0, 배포 오류 1, 사용법 오류 2

import { pathToFileURL } from "node:url";
import { checkPublicList } from "./judge.mjs";
import { probeSite, DEFAULT_PROBE_ORIGIN } from "./probe.mjs";

export { checkPublicList } from "./judge.mjs";
export { probeSite } from "./probe.mjs";

export async function checkSitePublicList(siteOrManifestUrl, options = {}) {
  const { input, problems, definitions, links, warnings } = await probeSite(siteOrManifestUrl, options);
  // 공개 파일에 키가 들어 있으면 읽을 수 있어도 게시하면 안 되므로 배포 오류입니다 (규격 F1).
  if (problems.some((problem) => problem.kind === "secret-in-public-file")) {
    return { result: { state: "INVALID" }, problems, definitions: {}, links: {}, warnings };
  }
  const result = checkPublicList(input);
  // result는 명세 출력 그대로입니다. 읽은 정의 JSON과 links.json의 networks는 R02로 넘길 내부 값으로 따로 돌려줍니다.
  // 배포 오류일 때는 넘기지 않습니다 (해당 분기에 실제로 있는 값만 전달).
  const published = "networks" in result;
  return { result, problems, definitions: published ? definitions : {}, links: published ? links : {}, warnings };
}

async function main(argv) {
  const args = [...argv];
  let origin = DEFAULT_PROBE_ORIGIN;
  const originIndex = args.indexOf("--origin");
  if (originIndex !== -1) {
    origin = args[originIndex + 1];
    args.splice(originIndex, 2);
  }
  const [url] = args;
  if (!url || !origin) {
    process.stderr.write("사용법: node src/runtime/public/index.mjs <HTTPS 주소> [--origin <다른 출처>]\n");
    return 2;
  }

  const { result, problems, warnings } = await checkSitePublicList(url, { origin });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  for (const problem of problems) {
    process.stderr.write(`배포 오류 원인: ${JSON.stringify(problem)}\n`);
  }
  for (const warning of warnings) {
    process.stderr.write(`경고: ${JSON.stringify(warning)}\n`);
  }
  return "networks" in result ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await main(process.argv.slice(2));
}
