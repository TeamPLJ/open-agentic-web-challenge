import { OUTCOMES } from "../../card/report.ts";
import { isOneOf } from "../../card/entry.ts";
import { isPlainRecord } from "../../eligibility/check-eligibility.ts";
import { handleChat } from "../handle-chat.ts";
import type { ChatStore, Report, ReportView } from "../types.ts";
import { showState } from "./show-state.ts";

const hasStrings = (value: unknown, keys: string[]) =>
  isPlainRecord(value) && keys.every((key) => typeof value[key] === "string");

/** Whether every value the screen reads is there. A report that is not is not shown in part. */
function isReadable({ items, receipts }: Report): boolean {
  return (
    Array.isArray(items) &&
    Array.isArray(receipts) &&
    items.every((item) => hasStrings(item, ["target", "outcome", "reasonCode"]) && isOneOf(OUTCOMES, item.outcome)) &&
    receipts.every((receipt) => hasStrings(receipt, ["site", "requestId", "code"]))
  );
}

/** Only a receipt number says the site received it. */
const isReceived = ({ code, receiptId }: Report["receipts"][number]) =>
  code !== "UNKNOWN_OUTCOME" && typeof receiptId === "string" && receiptId !== "";

function divide(received: Report): ReportView {
  const of = (outcome: string) => received.items.filter((item) => item.outcome === outcome);
  const receipts = received.receipts.filter(isReceived);
  return {
    received,
    investigated: received.items.length,
    excluded: of("EXCLUDED"),
    held: of("HELD"),
    ready: of("READY"),
    waiting: of("WAITING"),
    unavailable: of("UNAVAILABLE"),
    submitted: `${receipts.length} submitted`,
    receipts,
    unconfirmed: received.receipts.filter((receipt) => !isReceived(receipt)),
  };
}

/** Takes D13's `{ report, deletionVerified }`, or its `{ state, code? }` when there is no report. */
export function showReport(store: ChatStore, input: unknown): void {
  store.view.error = null;
  store.view.report = null;
  try {
    const { report, state, code } = isPlainRecord(input) ? input : {};
    if (report === undefined && state !== undefined) return showState(store, { state, code });
    const output = handleChat({ public: true, report });
    if (!("display" in output) || typeof output.display === "string") return showState(store, { state: "STOP" });
    // A copy: what is shown stays as it was received.
    const received = structuredClone(output.display);
    if (!isReadable(received)) return showState(store, { state: "STOP" });
    store.view.report = divide(received);
  } catch {
    showState(store, { state: "STOP" });
  }
}
