import type { startInvestigation } from "../../investigation/investigation.ts";
import { element } from "./panel.ts";

type Investigation = Extract<ReturnType<typeof startInvestigation>, { finish: unknown }>;
type Report = ReturnType<Investigation["finish"]>;

const reasons = {
  NOT_READY: "module unavailable", NO_CONSENT: "permission missing or withdrawn",
  MATERIAL: "reference material missing or expired", CHANGED: "target changed",
  UNKNOWN: "incomplete check or unknown failure", BUDGET: "additional allowance required",
  LIMIT: "limit reached", PENDING: "not yet checked", RUNNING: "not finished",
  EMPTY: "no public result", DENIED: "lookup denied", UNSUPPORTED: "unsupported lookup",
  LOOKUP_FAILED: "lookup failed",
  WITHDRAWN: "site permission withdrawn", SESSION_LOST: "site session ended or changed",
  LIST_PENDING: "public list not checked", NO_SESSION: "no verified site session",
};

/** D17 displays only the confirmed scope and outstanding work. Never render model text as a result. */
export function showChecks(report: Report, choose: (choice: "CONTINUE" | "VIEW" | "STOP") => void) {
  const area = element("#checks");
  const summary = document.createElement("p");
  summary.textContent = "Public posts checked: " + report.investigated + ". Local checks performed: " +
    report.performed.length + ". Not checked: " + report.skipped.length + ".";
  area.replaceChildren(summary);
  const counts = new Map<string, number>();
  for (const item of report.unchecked) {
    const reason = (item.site === "SOCIAL" ? "Weave" : "Frame") + " — " + reasons[item.reason];
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  for (const item of report.skipped) {
    const reason = (item.kind === "COPY" ? "Copy" : "Face") + " — " + reasons[item.reason];
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  for (const [reason, count] of counts) {
    const line = document.createElement("p");
    line.textContent = reason + " (" + count + ")";
    area.append(line);
  }
  if (report.state !== "CONTINUE") return;
  for (const [value, label] of [["CONTINUE", "Continue"], ["VIEW", "View current results"], ["STOP", "Stop"]] as const) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", () => {
      area.replaceChildren();
      choose(value);
    }, { once: true });
    area.append(button);
  }
}
