import { models } from "../../desk/investigation/model-versions.ts";
import { threshold } from "./rule.ts";

/** 지금 빌드에 든 얼굴 대조의 이름표. 모델 파일이나 임계값이 바뀌면 함께 바뀝니다. */
export const installed = ["face", ...(["det", "auraface", "sface"] as const).map(name => models[name].id.slice(0, 8)),
  threshold.auraface, threshold.sface, threshold.sure].join("-");

/** 데스크에 연결하는 판본. validated 가 false 이거나 모델·임계값이 다르면 얼굴 대조가 연결되지 않습니다.
 * 2026-12-28 공모전 시연을 위해 켰습니다. 새 사람으로 하는 K05-3 최종 시험은 아직 남아 있습니다. */
export const release = {
  modelVersion: "face-8f2383e4-a7933ea5-0ba9fbfa-0.31-0.4-0.53",
  validated: true,
};
