// 멈추거나 거부한 결과를 만듭니다. result는 이슈의 출력 객체, reason은 이유 코드입니다.
// calls는 새 출처 접촉 횟수라 STOP에서는 늘 0입니다.

/**
 * @param {"STOP" | "INVALID"} state
 * @param {string} reason
 */
export const refusal = (state, reason) => ({
  result: state === "STOP" ? { state, calls: 0 } : { state },
  reason,
});
export const stop = (reason) => refusal("STOP", reason);
export const invalid = (reason) => refusal("INVALID", reason);
