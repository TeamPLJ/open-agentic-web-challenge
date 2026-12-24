// R03-05: 동의·설정·접속 출처가 바뀌면 이전 승인을 폐기합니다.
// 진입점(index.mjs)은 상태를 저장하지 않으므로, 살아 있는 승인은 여기서만 기억합니다.
// 브라우저에서 import할 수 있게 Node 전용 API를 쓰지 않습니다.

import { checkPublicNetworks } from "../network/index.mjs";
import { lookupPeerNetworkWithReason, readPeerNetwork } from "./index.mjs";
import { invalid, stop } from "./outcome.mjs";
import { REDIRECT_MESSAGE } from "./redirect.mjs";

// 형식 오류는 동의나 설정이 바뀐 것이 아니라서 승인을 그대로 둡니다.
const INPUT_ERRORS = ["BAD_INPUT", "DUPLICATE_NAME"];

// 화면에 보일 영어 문구. 조회 중에 폐기된 경우는 이미 접촉했을 수 있어, 접촉 여부를 말하지 않습니다.
const MESSAGES = {
  BAD_INPUT: "The partner request is not valid.",
  DUPLICATE_NAME: "The partner network list has the same name more than once.",
  NO_CONSENT: "You have not agreed to contact this site.",
  COOKIES_REQUESTED: "Stopped because cookies were requested. Public files are read without cookies.",
  ORIGIN_NOT_APPROVED: "This site has not been approved. Approve it to continue.",
  NAME_NOT_FOUND: "No partner network has exactly the requested name.",
  DEFINITION_PROTOCOL_RELATIVE: "Stopped because the definition address starts with //.",
  DEFINITION_ROOT_RELATIVE: "The definition address starts with /, so its location is ambiguous.",
  DEFINITION_BAD_URL: "The definition address is not a valid URL.",
  DEFINITION_NOT_HTTPS: "Stopped because the definition address does not use HTTPS.",
  DEFINITION_CROSS_ORIGIN: "Stopped because the definition is on a different site from the one you approved.",
  DEFINITION_HAS_CREDENTIALS: "Stopped because the definition address contains a user name or password.",
  MODEL_CHANGE: "The site tried to change your model settings.",
  DEFINITION_INVALID: "The selected network definition did not pass validation.",
  DEFINITION_NOT_JSON: "The definition file is not valid JSON.",
  DEFINITION_HAS_INCLUDE: "Stopped because the definition file uses include.",
  DEFINITION_HTTP_ERROR: "Stopped because the site did not return the definition file.",
  DEFINITION_FETCH_FAILED:
    "Stopped because the definition file could not be read. The site may be unreachable or may not allow this page to read it.",
  REDIRECT_REPORTED: REDIRECT_MESSAGE,
  REDIRECT_RESPONSE: REDIRECT_MESSAGE,
  SETTINGS_CHANGED:
    "Your settings changed, so the earlier approval was discarded. Approve this site again to continue.",
  CONSENT_WITHDRAWN:
    "Your consent was withdrawn, so the earlier approval was discarded. Approve this site again to continue.",
  ORIGIN_CHANGED: "The site to contact changed. Approve the new site to continue.",
};
const withMessage = (outcome) =>
  outcome.reason === undefined
    ? outcome
    : { ...outcome, message: MESSAGES[outcome.reason] ?? "Stopped before using the partner network." };

export function createPeerSession({ lookup = lookupPeerNetworkWithReason } = {}) {
  let approval = null; // { origin, discardReason } 승인할 때마다 새 객체
  let lastDiscardReason = null;
  let approveCalls = 0; // 조회를 시작한 뒤에 승인을 받았는지 보는 데 씁니다

  const discard = (why) => {
    if (!approval) return;
    approval.discardReason = why;
    approval = null;
    lastDiscardReason = why;
  };

  return {
    approve(origin) {
      approveCalls += 1;
      if (approval?.origin === origin) return;
      discard("ORIGIN_CHANGED");
      approval = { origin, generation: approveCalls, discardReason: null };
      lastDiscardReason = null;
    },
    // 목록과 정의를 같은 승인 세대에 묶습니다. 같은 출처에 다시 동의해도 옛 목록은 폐기합니다.
    capture(origin) {
      const current = approval;
      return () => current !== null && current.origin === origin && current === approval;
    },
    withdrawConsent: () => discard("CONSENT_WITHDRAWN"),
    changeSettings: () => discard("SETTINGS_CHANGED"),

    lookup: (input, options) => run(lookup, input, options),
    validatedLookup: (input, options) => run(readPeerNetwork, input, options),
  };

  async function run(read, input, options = {}) {
    const approvalAtStart = approval;
    const approveCallsAtStart = approveCalls;
    const coveredByApproval = approvalAtStart !== null && input?.origin === approvalAtStart.origin;
    // 살아 있는 승인이 없으면 입력에 남은 approved를 믿지 않습니다.
    const guarded = coveredByApproval || typeof input?.approved !== "string" ? input : { ...input, approved: "" };
    const changed = () => coveredByApproval && approval !== approvalAtStart;

    // 요청 직전에 승인이 살아 있는지 한 번 더 봅니다.
    const send = options.request ?? globalThis.fetch;
    const request = async (...args) => {
      if (changed()) throw new Error("approval discarded");
      return send(...args);
    };

    let outcome;
    try {
      outcome = await read(guarded, { ...options, request });
    } catch (error) {
      if (!changed()) throw error;
    }
    if (changed()) return withMessage(stop(approvalAtStart.discardReason));

    // 늦게 끝난 조회의 결과로 그 조회가 시작한 뒤의 승인을 폐기하지 않습니다.
    if (approveCalls === approveCallsAtStart) {
      if (outcome.reason === "NO_CONSENT") discard("CONSENT_WITHDRAWN");
      else if (outcome.reason === "COOKIES_REQUESTED") discard("SETTINGS_CHANGED");
      else if (!coveredByApproval && !INPUT_ERRORS.includes(outcome.reason)) discard("ORIGIN_CHANGED");
    }

    // 대기 중에 폐기한 세대로는 R02에 본문조차 넘기지 않습니다.
    if (read === readPeerNetwork && outcome.selection) {
      const { row, body } = outcome.selection;
      // Report a peer override even if the same body also fails schema checks.
      if (changesModel(body)) return withMessage(invalid("MODEL_CHANGE"));
      const [checked] = checkPublicNetworks({ networks: [row] }, { [row.hocon]: body });
      // 이름만 있는 항목은 R02에서 경고지만 이 실행 경로에선 위임 대상으로 쓸 수 없습니다.
      if (checked?.name !== row.name || checked.output.start !== row.front_man ||
          checked.problems.some(problem => problem.rule === "instructions.missing")) {
        return withMessage(invalid("DEFINITION_INVALID"));
      }
      return {
        result: outcome.result,
        verified: { ...outcome.selection, start: checked.output.start, generation: approvalAtStart.generation,
          current: () => approval === approvalAtStart },
      };
    }
    const reason = outcome.reason === "ORIGIN_NOT_APPROVED" ? (lastDiscardReason ?? outcome.reason) : outcome.reason;
    return withMessage(reason === undefined ? outcome : { ...outcome, reason });
  }
}

// JSON metadata containing only a class name does not replace the chosen route.
export function changesModel(value) {
  if (value === null || typeof value !== "object") return false;
  return Object.entries(value).some(([key, item]) => {
    if (key === "llm_router") return true;
    if (key === "llm_config") return !item || typeof item !== "object" || Array.isArray(item) ||
      Object.keys(item).length !== 1 || typeof item.class !== "string";
    return changesModel(item);
  });
}
