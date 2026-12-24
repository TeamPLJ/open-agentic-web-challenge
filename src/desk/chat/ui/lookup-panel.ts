import type { LiveCase } from "./live-case.ts";
import { createPublicLookup, siteOrigin } from "../../executor/public-lookup.ts";
import type { Desk, Propose } from "../../executor/bound-read.ts";
import { createReadLedger, localLimits, type Limits } from "../../executor/read-ledger.ts";
import type { Consent } from "../../investigation/investigation.ts";
import type { Site } from "../../investigation/intake.ts";
import { element } from "./panel.ts";
import { draftPanel, type DraftRuntime } from "./draft-panel.ts";
import { referencePanel } from "./reference-panel.ts";
import { showChecks } from "./checks-panel.ts";

type Reads = ReturnType<typeof createPublicLookup>;
export type Runtime = {
  drafts?: DraftRuntime;
  references?: import("../../write/reference-flow.ts").Device;
  photoScope?: import("../../executor/receive-photo.ts").ScopeReader;
  choose: Parameters<Reads["step"]>[0];
  propose: Propose;
  config?: Limits;
  openPeer?: (site: Site, origin: string) => boolean;
};

const names = { SOCIAL: "Weave", VIDEO: "Frame" };

export function purpose(site: Site, scope: Consent["scope"]) {
  return (scope === "TARGETS" ? "Look up my confirmed names or posts on " :
    "Allow additional exploration of public posts beyond my supplied locations on ") +
    names[site] + " (" + siteOrigin(site) + ")";
}

function button(label: string, act: () => void) {
  const control = document.createElement("button");
  control.textContent = label;
  control.type = "button";
  control.addEventListener("click", act, { once: true });
  return control;
}

/** D17 owns the controls. The model cannot grant permission, approve more calls or open a window. */
export function lookupPanel(desk: Desk, permissions: Map<Site, Consent>, onPeerChange: () => void,
  resetSignal: () => import("../../write/send-write.ts").ResetSignal, sessions: import("../../restore/status-channel.ts").LoginMap, runtime?: Runtime, summary?: LiveCase) {
  const area = element("#site-access");
  const warning = element("#lookup-error");
  const ledger = createReadLedger(runtime?.config ?? localLimits(), 12);
  const reads = createPublicLookup(desk, { ledger, onPeerChange: () => { forms.reset(); references.reset(); onPeerChange(); }, photoScope: runtime?.photoScope,
    propose: runtime?.propose ?? (async () => { throw new Error("Model connection required"); }) });
  summary?.track(ledger.purposes);
  for (const site of permissions.keys()) summary?.bind(site);
  const forms = draftPanel(desk, reads, ledger, resetSignal, sessions, runtime?.drafts, summary);
  const references = referencePanel(element("#references"), desk.eligibility(), sessions, ledger, resetSignal,
    runtime?.drafts?.siteWindow, runtime?.references, summary);
  let revision = 0;
  let ended = false;
  let message = "";
  let viewing = false;
  let running = false;
  let rerun = false;
  const waiting = new Set<Site>();

  function approve(site: Site, choice: Consent) {
    const accepted = reads.approve(site, siteOrigin(site), choice);
    if (accepted) { summary?.bind(site); waiting.delete(site); }
    else waiting.add(site);
    return accepted;
  }
  for (const [site, choice] of permissions) approve(site, choice);

  function stop() {
    if (ended) return;
    const final = reads.finish("STOP");
    summary?.progress(reads.report(), final, true);
    end();
    showChecks(final, () => {});
  }

  function draw() {
    if (ended) return;
    const stats = reads.report();
    forms.draw(running);
    area.replaceChildren();
    const notes = stats.warnings.map(item => names[item.site] + " — " + item.message);
    if (stats.hardLimit) notes.push("The shared service limit has been reached.");
    if (message) notes.push(message);
    for (const [site, choice] of permissions) {
      const active = desk.publicScope(site);
      const source = purpose(site, choice.scope);
      const line = document.createElement("p");
      line.textContent = source + " ";
      if (active) {
        line.append(button("Withdraw " + names[site] + " permission", () => {
          forms.stop();
          reads.withdraw(site);
          message = "";
          if (running) rerun = true;
          draw();
        }));
      } else {
        line.append(button("Approve " + names[site] + " lookup", () => {
          if (approve(site, choice)) {
            message = "";
            viewing = false;
            void advance();
          } else draw();
        }));
        if (waiting.has(site)) {
          notes.push(names[site] + " is waiting for a verified site session.");
          if (runtime?.openPeer) line.append(button("Open " + names[site] + " window", () => {
            let opened = false;
            try { opened = runtime.openPeer!(site, siteOrigin(site)); } catch { /* blocked by browser */ }
            message = opened ? "Confirm the site session before approving lookup." :
              "Window blocked. You can open it again. No lookup started.";
            draw();
          }));
        }
      }
      area.append(line);
    }
    if (permissions.size && !runtime && !waiting.size) notes.push("Waiting for a verified model connection.");
    const report = reads.progress();
    const item = reads.continuation();
    // A paused plan is not a request for more allowance. Reuse the live
    // permissions and recheck them on click, including after a site is lost.
    if (runtime && !running && report.state === "REPLAN" && !item) {
      if (!message) notes.push("Investigation paused. You can resume the remaining checks.");
      area.append(button("Resume investigation", () => {
        if (ended || running || reads.progress().state !== "REPLAN") return draw();
        viewing = false;
        message = "";
        void advance();
      }));
    }
    if (runtime && !running && !item && (report.state === "REPLAN" || report.state === "HOLD")) {
      area.append(button("End investigation", stop));
    }
    warning.textContent = notes.join("\n");
    summary?.progress(stats, report, viewing || (!!message && report.state !== "CHECKED"));
    showChecks(report, choice => {
      if (ended) return;
      if (choice === "STOP") {
        stop();
      } else if (choice === "VIEW") {
        viewing = true;
        message = "Showing current results. Further calls are paused.";
        draw();
      } else if (item && runtime) {
        viewing = false;
        message = "";
        void advance(item);
      }
    }, runtime && item ? { ...item, stats, viewing } : undefined);
  }

  async function advance(item?: NonNullable<ReturnType<Reads["continuation"]>>) {
    if (running) {
      rerun = true;
      draw();
      return;
    }
    const active = revision;
    if (!item) draw();
    if (!runtime || ended || viewing) return;
    running = true;
    const valid = () => active === revision && !ended && !viewing;
    try {
      if (item) {
        // Consume the tab's one-use decision before drawing. A second click
        // must never replace the current loop or display a stale offer.
        const resuming = reads.resume(item);
        draw();
        const resumed = await resuming;
        if (!valid()) return;
        if (resumed.state === "STOP") {
          message = "Investigation paused. The previous step is no longer available.";
          return;
        }
      }
      while (valid() && reads.progress().state === "REPLAN") {
        const step = reads.step(runtime.choose);
        draw();
        const reply = await step;
        if (!valid()) break;
        if ("finishProposed" in reply) {
          message = reply.state === "REPLAN" ? "Investigation paused. No lookup result was available to finish with."
            : "Public discovery ended. Review the checked and outstanding items below.";
          break;
        }
        if ("plannerFailed" in reply) {
          message = "Investigation paused. The model did not return a usable next step.";
          break;
        }
        if (reply.state === "STOP") {
          message = "Investigation paused. The proposed step could not be verified against the allowed targets and tools.";
          break;
        }
        if (!["MATCH", "REPLAN", "CHECKED_LOCAL", "RATE_LIMIT", "END_CLUE", "CHANGED"].includes(reply.state)) break;
      }
    } catch {
      if (valid()) message = "Investigation paused because the next step could not be verified.";
    } finally {
      running = false;
      if (valid()) draw();
      if (rerun && !ended && !viewing) {
        rerun = false;
        void advance();
      }
    }
  }

  function changeSettings() {
    if (ended) return;
    revision++;
    rerun = false;
    waiting.clear();
    references.reset();
    forms.stop();
    reads.changeSettings();
    message = "Settings changed. Previous permissions have ended. Completed calls are still counted.";
    draw();
  }

  function end() {
    if (ended) return;
    revision++;
    ended = true;
    references.close();
    forms.close();
    desk.close();
    warning.textContent = "";
    area.replaceChildren();
  }

  return { advance, changeSettings, end, usage: ledger.purposes };
}
