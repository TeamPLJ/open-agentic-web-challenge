import { command } from "./lookup-command.ts";
import type { createPublicLookup } from "../../executor/public-lookup.ts";

type Reads = ReturnType<typeof createPublicLookup>;
type Report = ReturnType<Reads["progress"]>;
type Actions = {
  running: boolean;
  canResume: () => boolean;
  draw: () => void;
  advance: () => void;
  stop: () => void;
  onPause?: () => void;
};
const names = { SOCIAL: "Weave", VIDEO: "Frame" };

function note(area: HTMLElement, text: string) {
  const line = area.ownerDocument.createElement("p");
  line.textContent = text;
  area.append(line);
}

function button(area: HTMLElement, label: string, act: () => void) {
  const control = area.ownerDocument.createElement("button");
  control.type = "button";
  control.textContent = label;
  control.addEventListener("click", () => {
    if (control.isConnected) act();
  }, { once: true });
  area.append(control);
  return control;
}

export function lookupHint(report: Pick<Report, "state" | "unchecked">) {
  if (report.state === "HOLD" && report.unchecked.some(row => row.reason === "LIST_ONLY"))
    return "The public list provides only post locations. These posts have not been checked individually.";
  if (report.state === "REPLAN" && report.unchecked.some(row => row.reason === "PENDING"))
    return "Individual post and account checks are waiting for a verified model connection.";
}

/** Also usable with the final report after the live controls have gone away. */
export function showListCoverage(area: HTMLElement, report: Report) {
  for (const scan of report.coverage) {
    const { site, known, checked, held, unchecked, missing, moreUnknown } = scan;
    note(area, names[site] + " public list — " + known + " known posts. Checked: " + checked +
      ". On hold: " + held + ". Unchecked: " + unchecked +
      ". Previously listed posts still unconfirmed (included in unchecked): " + missing + "." +
      (moreUnknown ? " More pages may remain. The number of additional posts is unknown." : ""));
  }
}

/** Append after rebuilding the site controls. Only a fresh click on the
 * original decision can release a pause or authorize a new scan. */
export function lookupControls(area: HTMLElement, reads: Reads, report: Report, actions: Actions) {

  const { running, canResume, draw, advance, stop } = actions;
  const paused = reads.paused();
  if (paused) {
    note(area, running ? "Pausing after the current request. It may still finish and incur a charge. No new investigation requests will start." :
      "Investigation paused. Resume uses only the remaining allowance and permissions that are still active.");
    if (!running) {
      if (canResume()) command(button(area, "Resume investigation", () => {
        if (canResume() && reads.resumePaused(paused)) advance();
        else draw();
      }), "resume", true).className = "resume-paused";
      command(button(area, "End investigation", stop), "end");
    }
    return;
  }
  if (!canResume()) return;
  if (running) {
    const pause = button(area, "Pause investigation", () => {
      if (reads.pause()) actions.onPause?.();
      draw();
    });
    command(pause,"pause");
    pause.className = "pause-investigation";
    return;
  }
  if (!report.coverage.length) return;
  const { remaining } = reads.report();
  if (!remaining && report.state === "HOLD") note(area, "No further investigation calls are available.");
  for (const { site, cursorRejected } of report.coverage) {
    if (!cursorRejected) continue;
    const item = reads.listRestart(site);
    if (!item) {
      note(area, names[site] + " cannot restart within the available permissions and limits.");
      continue;
    }
    note(area, "A new scan starts at the first public page on " + names[site] + ". " +
      "Earlier checks count again once the site confirms those posts are unchanged. " +
      "Existing call limits still apply. Further AI calls may cost extra.");
    const restart = button(area, "Allow a new public list scan on " + names[site], () => {
      if (canResume() && reads.restartList(item, { lookup: true, scope: "LIST", explore: true })) advance();
      else draw();
    });
    command(restart,site==="SOCIAL" ? "restartList:Weave" : "restartList:Frame");
    restart.className = "restart-list";
  }
}
