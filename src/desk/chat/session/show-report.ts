import { OUTCOMES, PURPOSES, type SendCounts } from "../../card/report.ts";
import { isOneOf } from "../../card/entry.ts";
import { isPlainRecord } from "../../eligibility/check-eligibility.ts";
import { handleChat } from "../handle-chat.ts";
import type { ChatStore, Report, ReportView } from "../types.ts";
import { showState } from "./show-state.ts";

const hasStrings = (value: unknown, keys: string[]) =>
  isPlainRecord(value) && keys.every((key) => typeof value[key] === "string");

const SEND_LABELS = { REPORT: "Reports", HASH: "Hash submissions", PROTECT: "Protection requests", CANCEL: "Cancellations" };

const COUNT_KEYS = ["sent", "confirmed", "rejected", "unknown"] as const satisfies readonly (keyof SendCounts)[];

const hasCounts = (value: unknown) => isPlainRecord(value) && COUNT_KEYS.every((key) => Number.isSafeInteger(value[key]) && (value[key] as number) >= 0);

/** Whether every value the screen reads is there. A report that is not is not shown in part. */
function isReadable({ items, receipts, sends }: Report): boolean {
  return (
    (sends === undefined || (isPlainRecord(sends) && Object.values(sends).every(row =>
      hasCounts(row) && row.sent === row.confirmed + row.rejected + row.unknown))) &&
    Array.isArray(items) &&
    Array.isArray(receipts) &&
    items.every((item) => hasStrings(item, ["target", "outcome", "reasonCode"]) && isOneOf(OUTCOMES, item.outcome)) &&
    receipts.every((receipt) => hasStrings(receipt, ["site", "requestId", "code"]))
  );
}

/** Only a receipt number says the site received it. */
const isReceived = ({ code, receiptId }: Report["receipts"][number]) =>
  code !== "UNKNOWN_OUTCOME" && code !== "REJECTED" && typeof receiptId === "string" && receiptId !== "";

function sendLines({ sends = {} }: Report): string[] {
  return PURPOSES.flatMap((purpose) => {
    const counts = sends[purpose];
    if (!counts) return [];
    const { sent, confirmed, rejected, unknown } = counts;
    return [`${SEND_LABELS[purpose]}: ${sent} sent, ${confirmed} confirmed, ${rejected} rejected, ${unknown} unknown`];
  });
}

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
    sends: sendLines(received),
    rejected: received.receipts.filter(receipt => receipt.code === "REJECTED"),
    unconfirmed: received.receipts.filter(receipt => receipt.code !== "REJECTED" && !isReceived(receipt)),
  };
}

// Shared by chat and the live, tab-owned report. No model or remote calls.
export function reportView(report: unknown): ReportView | null {
  try {
    const output = handleChat({ public: true, report });
    if (!("display" in output) || typeof output.display === "string") return null;
    const received = structuredClone(output.display);
    return isReadable(received) ? divide(received) : null;
  } catch { return null; }
}

/** Takes D13's `{ report, deletionVerified }`, or its `{ state, code? }` when there is no report. */
export function showReport(store: ChatStore, input: unknown): void {
  store.view.error = null;
  store.view.report = null;
  try {
    const { report, state, code } = isPlainRecord(input) ? input : {};
    if (report === undefined && state !== undefined) return showState(store, { state, code });
    store.view.report = reportView(report);
    if (!store.view.report) showState(store, { state: "STOP" });
  } catch {
    showState(store, { state: "STOP" });
  }
}
