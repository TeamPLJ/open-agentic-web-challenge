import { models } from "../../desk/investigation/model-versions.ts";
import { threshold } from "./rule.ts";

/** 지금 빌드에 든 얼굴 대조의 이름표. 모델 파일이나 임계값이 바뀌면 함께 바뀝니다. */
export const installed = ["face", ...(["det", "auraface", "sface"] as const).map(name => models[name].id.slice(0, 8)),
  threshold.auraface, threshold.sface].join("-");

/** K05-6 에서 고정한 판본. 실제 사진에 쓰려면 validated 가 true 여야 합니다.
 * K05-3 최종 시험이 끝나기 전에는 false 로 두며, false 이면 데스크에 얼굴 대조가 연결되지 않습니다. */
export const release = {
  modelVersion: "face-8f2383e4-a7933ea5-0ba9fbfa-0.31-0.4",
  validated: false,
};
