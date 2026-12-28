import { models } from "../../desk/investigation/model-versions.ts";
import { threshold } from "./rule.ts";

/** 지금 빌드에 든 사본 대조의 이름표. 모델 파일이나 임계값이 바뀌면 함께 바뀝니다. */
export const installed = ["copy", "pdq", threshold.pdq, models.sscd.id.slice(0, 8), threshold.sscd].join("-");

/** 데스크에 연결하는 판본. validated 가 false 이거나 모델·임계값이 다르면 사본 대조가 연결되지 않습니다.
 * 2026-12-28 공모전 시연을 위해 켰습니다. 새 사진으로 하는 K05-4 최종 시험은 아직 남아 있습니다. */
export const release = {
  modelVersion: "copy-pdq-30-c3c0732a-0.75",
  validated: true,
};
