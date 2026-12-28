/** 얼굴 점수 → 판정. 시연(JungSH1129/stricter-face-verdict, dc87865)의 js/experiment.js · js/service.js 와 같은 규칙입니다. */
export const threshold = { auraface: 0.31, sface: 0.40 };
/** 옆으로 돌린 얼굴: 벌어진 정도가 gap 이하. 불일치 중 SFace 가 floor 이상일 때만 다시 잽니다. */
const turned = { gap: 0.5, floor: 0.25 };

export type FaceVerdict = "candidate" | "human_review" | "no_match";
export type Pose = { gap: number };

export const isTurned = (pose: Pose) => pose.gap <= turned.gap;

/** 두 모델이 모두 넘으면 후보, 옆얼굴이 SFace 만 넘으면 사람 확인, 나머지는 불일치 */
export function verdictOf(auraface: number, sface: number, side: boolean): FaceVerdict {
  const a = auraface >= threshold.auraface, b = sface >= threshold.sface;
  return a && b ? "candidate" : b && side ? "human_review" : "no_match";
}

export const needsRecheck = (verdict: FaceVerdict, pose: Pose, sface: number) =>
  verdict === "no_match" && isTurned(pose) && sface >= turned.floor;
