import type { startInvestigation } from "../../investigation/investigation.ts";
import type { createPublicLookup } from "../../executor/public-lookup.ts";
import { element } from "./panel.ts";

type Investigation = Extract<ReturnType<typeof startInvestigation>, { finish: unknown }>;
type Report = ReturnType<Investigation["finish"]>;
type Reads = ReturnType<typeof createPublicLookup>;
type Offer = NonNullable<ReturnType<Reads["continuation"]>> & {
  stats: ReturnType<Reads["report"]>; viewing: boolean;
};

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
export function showChecks(report: Report, choose: (choice: "CONTINUE" | "VIEW" | "STOP") => void, offer?: Offer) {
  const area = element("#checks");
  const summary = document.createElement("p");
  summary.textContent = "Public posts checked: " + report.investigated + ". Local checks performed: " +
    report.performed.length + ". Not checked: " + report.skipped.length + ".";
  area.replaceChildren(summary);
  const counts = new Map<string, number>();
  for (const item of report.unchecked) {
    const detail = item.reason === "BUDGET" && report.state === "HOLD" ? "lookup paused" : reasons[item.reason];
    const reason = (item.site === "SOCIAL" ? "Weave" : "Frame") + " — " + detail;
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
  if (offer) {
    const { change, site, completed, next, remainingWork, stats } = offer;
    const label = { seconds: "seconds of execution", remote: "remote calls", agent: "agent calls" }[change.limit];
    const detail = document.createElement("p");
    detail.textContent = "Used " + change.used + " of " + change.cap + " " + label + ". " +
      "Remote calls so far: " + stats.used.remote + ". Agent calls: " + stats.used.agent +
      ". Active time: " + stats.used.seconds + " seconds. " + (site === "VIDEO" ? "Frame" : "Weave") +
      " setup completed: " + (completed.join(", ") || "none") + ". " +
      (next === "on-device check" ? "Unfinished local checks: " : "Unfinished lookups: ") +
      remainingWork + ". Next step: " + next + ". " +
      "Continue allows up to " + change.amount + " more " + label + ". Your AI provider may charge extra.";
    area.append(detail);
  }
  for (const [value, label] of [["CONTINUE", "Continue"], ["VIEW", "View current results"], ["STOP", "Stop"]] as const) {
    if (value === "VIEW" && offer?.viewing) continue;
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
