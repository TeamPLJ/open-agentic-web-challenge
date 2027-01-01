import { command } from "./lookup-command.ts";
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
  HOLD: "comparison inconclusive", ERROR: "comparison failed",
  NOT_READY: "module unavailable", NO_CONSENT: "permission missing or withdrawn",
  MATERIAL: "reference material missing or expired", CHANGED: "target changed",
  UNKNOWN: "incomplete check or unknown failure", BUDGET: "additional allowance required",
  LIMIT: "limit reached", PENDING: "not yet checked", RUNNING: "not finished",
  EMPTY: "no public result", DENIED: "lookup denied", UNSUPPORTED: "unsupported lookup",
  LOOKUP_FAILED: "lookup failed",
  WITHDRAWN: "site permission withdrawn", SESSION_LOST: "site session ended or changed",
  LIST_PENDING: "public list not checked", NO_SESSION: "no verified site session",
  LIST_REJECTED: "the next page could not be verified. A new scan needs permission",
  LIST_ONLY: "only the location is known, post details not checked",
};

/** D17 displays only the confirmed scope and outstanding work. Never render model text as a result. */
export function showChecks(report: Report, choose: (choice: "CONTINUE" | "VIEW" | "STOP") => void, offer?: Offer) {
  const area = element("#checks");
  const summary = document.createElement("p");
  const listed = report.unchecked.filter(item => item.reason === "LIST_ONLY").length;
  summary.textContent = "Public posts checked: " + report.investigated +
    (listed ? ". Locations awaiting review: " + listed : "") + ". Local checks performed: " +
    report.performed.length + ". Local checks outstanding: " + report.skipped.length + ".";
  const heading = document.createElement("h2");
  heading.textContent = "Investigation";
  area.replaceChildren(heading, summary);
  const total = report.performed.length + report.skipped.length;
  if (total) {
    const meter = document.createElement("progress");
    meter.max = total;
    meter.value = report.performed.length;
    meter.setAttribute("aria-label", "Local photo checks completed");
    area.append(meter);
  }
  for (const site of report.emptyLists) {
    const note = document.createElement("p");
    note.textContent = "No related posts were found in the public list checked on " +
      (site === "SOCIAL" ? "Weave" : "Frame") + ".";
    area.append(note);
  }
  const matched = new Set(report.performed.filter(item => item.result === "MATCH").map(item => item.candidateRef));
  const recheck = report.performed.filter(item => item.kind === "FACE_PAST" && item.finding?.recheck).length +
    report.skipped.filter(item => item.kind === "FACE_PAST").length;
  // An image PDQ already matched did not need SSCD.
  const partial = report.performed.filter(item => item.finding?.missing === "SSCD" && item.result !== "MATCH").length +
    report.skipped.filter(item => item.missing === "SSCD").length;
  if (partial) {
    const note = document.createElement("p");
    const details = document.createElement("details");
    const label = document.createElement("summary");
    label.textContent = "Edited or cropped copies may be missed.";
    note.textContent = "PDQ checked " + partial + " image(s) without SSCD.";
    details.append(label, note);
    area.append(details);
  }
  if (report.performed.length || report.skipped.length) {
    const counts = document.createElement("p");
    counts.textContent = "Possible matches: " + matched.size + ". Face checks still needed: " + recheck +
      ". A similarity alone does not establish harm.";
    area.append(counts);
    if (report.performed.length && !matched.size && !recheck && !report.skipped.length &&
        !report.unchecked.length && report.performed.every(item => item.result === "NO_MATCH")) {
      const note = document.createElement("p");
      note.textContent = "No related posts were found in the material checked.";
      area.append(note);
    }
  }
  if (report.representativeOnly) {
    const frame = document.createElement("p");
    frame.textContent = "Frame image checks cover representative images only. Video footage remains unchecked.";
    area.append(frame);
  }
  for (const code of ["NO_FACE", "NO_MATCH"] as const) {
    const total = report.performed.filter(item => item.result === code).length;
    if (total) {
      const line = document.createElement("p");
      line.textContent = (code === "NO_FACE" ? "No face detected" : "No match") + " (" + total + ")";
      area.append(line);
    }
  }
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
    detail.className = "allowance-change";
    detail.textContent = "Used " + change.used + " of " + change.cap + " " + label + ". " +
      "Remote calls so far: " + stats.used.remote + ". Agent calls: " + stats.used.agent +
      ". Active time: " + stats.used.seconds + " seconds. " + (site === "VIDEO" ? "Frame" : "Weave") +
      " setup completed: " + (completed.join(", ") || "none") + ". " +
      "Known unfinished tasks: " +
      remainingWork + ". Next step: " + next + ". " +
      "Continuing allows up to " + change.amount + " more " + label + ". Your AI provider may charge extra.";
    area.append(detail);
  }
  for (const [value, label] of [["CONTINUE", "Continue"], ["VIEW", "View current results"], ["STOP", "Stop"]] as const) {
    if (value === "VIEW" && offer?.viewing) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    if (value === "VIEW") command(button, "results");
    if (value === "CONTINUE") button.className = "extend-investigation";
    button.addEventListener("click", () => {
      area.replaceChildren();
      choose(value);
    }, { once: true });
    area.append(button);
  }
}
