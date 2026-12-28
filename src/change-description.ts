// D09 and the Y1 form must agree on standalone non-answers. Compare a
// normalized copy only. A passing statement is not proof of manipulation.
const uncertain = new Set([
  "모름", "미확인", "모르겠음", "잘 모르겠음", "모르겠어요", "잘 모르겠어요", "모르겠습니다", "잘 모르겠습니다",
  "unknown", "not sure", "im not sure", "i am not sure", "i dont know", "i do not know",
]);

export function describesChange(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const answer = value.normalize("NFKC").toLowerCase().replace(/['’]/gu, "")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();
  return /[\p{L}\p{N}]/u.test(answer) && !uncertain.has(answer);
}
