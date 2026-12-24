import { exact, positive, record, serviceAt, validId, type Site } from "../../platform/common.ts";
import { requestNumber } from "../../platform/draft/index.ts";
import type { StatusReply } from "../recover/types.ts";

const located = ["site", "requestId", "code"];
const receipt = [...located, "receiptId", "revision"];

/** P10 REPORT responses only. D13 checks the receipt and revision against the live card. */
export function isReportReply(raw: unknown, site: Site, id: string): raw is StatusReply {
  if (!record(raw)) return false;
  if (raw.code === "LOOKUP_FAILED" || raw.code === "NOT_FOUND") return exact(raw, ["code"]);
  if (raw.site !== site || raw.requestId !== id) return false;
  if (raw.code === "RECEIVING" || raw.code === "NOT_ACCEPTED_FINAL") return exact(raw, located);
  if (raw.code === "AWAITING_CLOSE") return exact(raw, [...located, "expiresAt"]) && positive(raw.expiresAt);
  if (!requestNumber(raw.receiptId) || !positive(raw.revision)) return false;
  if (raw.code === "NEED_INFO") {
    return exact(raw, [...receipt, "service", "postId", "missing"]) && raw.revision >= 2 &&
      serviceAt(site, raw.service) && validId(raw.postId) && Array.isArray(raw.missing) &&
      raw.missing.length > 0 && new Set(raw.missing).size === raw.missing.length &&
      Array.from(raw.missing).every(item => typeof item === "string" && item.trim() !== "");
  }
  return exact(raw, receipt) && (raw.code === "PENDING" || raw.code === "RESOLVED" ||
    raw.code === "DECLINED" || raw.code === "NO_ACTION");
}
