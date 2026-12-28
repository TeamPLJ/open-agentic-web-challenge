/** 얼굴 점수 → 판정. 시연 630276a 의 js/experiment.js faceVerdict 와 같은 규칙입니다.
 * 시연은 dc87865 에서 sure 조건을 뺐고, 데스크는 닮은 다른 사람을 후보로 올리지 않으려고 씁니다. */
export const threshold = { auraface: 0.31, sface: 0.40, sure: 0.53 };
/** 옆으로 돌린 얼굴: 벌어진 정도가 gap 이하. 불일치 중 SFace 가 floor 이상일 때만 다시 잽니다. */
const turned = { gap: 0.5, floor: 0.25 };

export type FaceVerdict = "candidate" | "human_review" | "no_match";
export type Pose = { gap: number };

export const isTurned = (pose: Pose) => pose.gap <= turned.gap;

/** 후보: 두 모델이 모두 넘고 SFace 가 sure 이상. 사람 확인: 둘 다 넘었지만 sure 미만이거나, 옆얼굴이 SFace 만 넘음 */
export function verdictOf(auraface: number, sface: number, side: boolean): FaceVerdict {
  const a = auraface >= threshold.auraface, b = sface >= threshold.sface;
  return a && b && sface >= threshold.sure ? "candidate" : b && (a || side) ? "human_review" : "no_match";
}

export const needsRecheck = (verdict: FaceVerdict, pose: Pose, sface: number) =>
  verdict === "no_match" && isTurned(pose) && sface >= turned.floor;
