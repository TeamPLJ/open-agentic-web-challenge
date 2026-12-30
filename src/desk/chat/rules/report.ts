import { isPlainRecord } from "../../eligibility/check-eligibility.ts";
import type { ChatRule, Report } from "./contract.ts";
import { STOP } from "./stop.ts";

/** A public report is shown as received. Only that it is an object is checked here. */
export const reportRule: ChatRule = (fields) => {
  const report = fields["report"];
  if (fields["public"] !== true || report === undefined) return undefined;
  return isPlainRecord(report) ? { display: report as Report } : STOP();
};
