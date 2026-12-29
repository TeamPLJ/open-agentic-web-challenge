import { clearBoard, paintSites, siteActivity } from "./case-board.ts";
import { caseProgress, comparisonMilestone, guideCase } from "./case-progress.ts";
import { lookupControls, showListCoverage } from "./lookup-controls.ts";
import { connectionControl } from "./connection-control.ts";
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
  links?: import("../../executor/demo-connections.ts").DemoConnections;
  useProvider?: boolean;
  provider?: ReturnType<typeof import("../case-model.ts").caseModel>;
  ready?: () => boolean;
  choose?: Parameters<Reads["step"]>[0];
  propose?: Propose;
  config?: Limits;
  ledger?: ReturnType<typeof createReadLedger>;
  openPeer?: (site: Site, origin: string) => boolean;
};

const names = { SOCIAL: "Weave", VIDEO: "Frame" };

export function purpose(site: Site, scope: Consent["scope"]) {
  return (scope === "TARGETS" ? "Look up my confirmed names or posts on " :
    "Search public posts on ") +
    names[site] + " (" + siteOrigin(site) + ")";
}

function button(label: string, act: () => void) {
  const control = document.createElement("button");
  control.textContent = label;
  control.type = "button";
  control.addEventListener("click", () => { if (control.isConnected) act(); }, { once: true });
  return control;
}

/** D17 owns the controls. The model cannot grant permission, approve more calls or open a window. */
export function lookupPanel(desk: Desk, permissions: Map<Site, Consent>, onPeerChange: () => void,
  resetSignal: () => import("../../write/send-write.ts").ResetSignal, sessions: import("../../restore/status-channel.ts").LoginMap, runtime?: Runtime, summary?: LiveCase, photos = false,
  canResume: () => boolean = () => true) {
  const area = element("#site-access");
  const progress = caseProgress(guideCase);
  const offsets = new Map<Site, { reads: number; decisions: number }>();
  let proceedWithConnected = false;
  let announced = "";
  const warning = element("#lookup-error");
  const ledger = runtime?.ledger ?? createReadLedger(runtime?.config ?? localLimits(), 12);
  const links = runtime?.links;
  const provider = runtime?.provider;
  let model = runtime?.propose && runtime.choose;
  const photoConsent = new Set(photos ? permissions.keys() : []);
  // A module installed later does not inherit consent for image transfers.
  function refreshPhotos(available: boolean) {
    if (ended) return;
    if (!available) photoConsent.clear();
    photos = available;
    draw();
  }
  const reads = createPublicLookup(desk, { ledger, onPeerChange: () => { forms.reset(); references.reset(); onPeerChange(); },
    photoScope: links ? links.photoScope : runtime?.photoScope, demoView: links?.demoView, onViewRejected: links?.disconnect,
    review: provider?.review,
    propose: runtime?.propose ?? (async (request, signal) => {
      if (!model || !provider) throw new Error("Model connection required");
      return provider.propose(request, signal);
    }) });
  summary?.track(ledger.purposes);
  for (const site of permissions.keys()) summary?.bind(site);
  const forms = draftPanel(desk, reads, ledger, resetSignal, sessions, runtime?.drafts, summary, () => {
    queueMicrotask(draw);
  }, progress);
  const references = referencePanel(element("#references"), desk.eligibility(), sessions, ledger, resetSignal,
    runtime?.drafts?.siteWindow, runtime?.references, summary, links, permissions);
  let consentPending = !canResume();
  let revision = 0;
  let ended = false;
  let message = "";
  let viewing = false;
  let running = false;
  let rerun = false;
  const waiting = new Set<Site>();

  function paused() { return viewing || !!reads.paused(); }

  // A pending popup has no lookup grant yet. Cancel it so that even after a
  // later resume it cannot spend another call or add a site in the background.
  function cancelPending() {
    rerun = false;
    for (const site of permissions.keys()) {
      if (links?.state(site) === "waiting") links.disconnect(site);
    }
  }

  function approve(site: Site, choice: Consent) {
    if (paused() || !canResume()) return false;
    if (sessions.has(site)) {
      if (links && !links.demoView(site)) return false;
      if (summary && !summary.bind(site)) {
        message = "Return to the original account and demo space, or start a new case.";
        links?.disconnect(site);
        return false;
      }
    }
    const accepted = reads.approve(site, siteOrigin(site), choice, forms.occupied);
    if (accepted) {
      summary?.bind(site);
      waiting.delete(site);
      const { attempts, decisions } = reads.report();
      offsets.set(site, { reads: attempts.length, decisions: decisions.length });
      const access = desk.access(site);
      if (access && photoConsent.has(site)) links?.bindPhoto(site, access.grant.grant, access.signal);
    } else waiting.add(site);
    return accepted;
  }
  for (const [site, choice] of permissions) approve(site, choice);
  const unsubscribe = links?.subscribe((site, state, purpose) => {
    if (ended) return;
    if (state === "ended") {
      progress.reset();
      proceedWithConnected = false;
      offsets.delete(site);
      if (purpose === "lookup") photoConsent.delete(site);
      forms.stop(site);
      references.reset(site);
      reads.withdraw(site);
      if (running && purpose === "lookup" && !paused()) rerun = true;
    }
    const choice = permissions.get(site);
    if (state === "connected" && purpose === "lookup" && choice && approve(site, choice)) {
      message = "";
      void advance();
    } else draw();
  });

  function open(site: Site) {
    if (!links || ended || paused() || !canResume()) return;
    const delegate = siteOrigin(site) + "/" + site;
    message = "";
    links.open(site, "lookup", photoConsent.has(site), send => {
      if (ended || paused() || !canResume()) return false;
      try {
        if (ledger.remote("space", site, delegate, send)) return true;
      } catch { /* Do not open another channel on a denied reservation. */ }
      message = names[site] + " could not start a connection within the remaining limits.";
      return false;
    });
  }

  function stop() {
    if (ended) return;
    const final = reads.finish("STOP");
    summary?.progress(reads.report(), final, true);
    end();
    showChecks(final, () => {});
  }

  function settled(preparing = false) {
    if (!runtime || ended || running || rerun || paused() || !canResume()) return false;
    const state = reads.progress().state;
    // A held item does not block another site's ready reports. Paused plans,
    // in-flight reads and allowance decisions still belong to the lookup.
    return state === "CHECKED" || state === "HOLD" || (state === "WAIT" && preparing);
  }

  function draw() {
    if (ended) return;
    consentPending = !canResume();
    const stats = reads.report();
    const onHold = paused();
    const report = reads.progress();
    const sites: Parameters<typeof paintSites>[0] = [];
    for (const site of permissions.keys()) {
      const start = offsets.get(site);
      sites.push({ site, activity: desk.publicScope(site) && start && !consentPending ?
        siteActivity(site, stats.attempts.slice(start.reads), stats.decisions.slice(start.decisions)) : undefined });
    }
    const connected = sites.filter(row => row.activity);
    if (connected.length && !consentPending && !running && report.state === "REPLAN" && !onHold) {
      guideCase("Review the remaining checks below. No additional permissions are granted automatically.");
    } else if (connected.length && !consentPending) progress.search({
      investigated: report.investigated, outstanding: report.unchecked.length + report.skipped.length,
      running, state: onHold ? "PAUSED" : report.state,
    });
    paintSites(sites);
    // Pause discovery without locking separate, user-initiated report actions.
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
      if (consentPending) {
        line.append("Confirm the new model before allowing further lookup. ");
        if (links && !onHold && !sessions.has(site)) line.append(connectionControl(links, site));
      } else if (active) {
        if (links) line.append(names[site] + " connected as " + sessions.get(site)?.account + ". ");
        const preparation = forms.preparationChoice(site, settled);
        if (preparation) line.append(preparation);
        line.append(button("Withdraw " + names[site] + " permission", () => {
          if (links) links.disconnect(site);
          else { progress.reset(); forms.stop(site); reads.withdraw(site); }
          message = "";
          if (running && !paused()) rerun = true;
          draw();
        }));
      } else if (onHold) {
        line.append("Resume the investigation before connecting another site.");
      } else if (links) {
        if (photos && links.state(site) !== "waiting") {
          const label = document.createElement("label");
          const check = document.createElement("input");
          check.type = "checkbox";
          check.checked = photoConsent.has(site);
          check.onchange = () => {
            if (check.checked) photoConsent.add(site);
            else photoConsent.delete(site);
          };
          label.append(check, " Allow image comparison on " + names[site]);
          line.append(label);
        }
        line.append(connectionControl(links, site, () => open(site)));
      } else {
        line.append(button("Approve " + names[site] + " lookup", () => {
          if (approve(site, choice)) {
            message = "";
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
    const singleSite = !!links && !onHold && !consentPending && connected.length === 1 && sites.length > 1;
    area.toggleAttribute?.("data-photo-ready", photos && !onHold &&
      connected.some(row => !!links?.photoScope(row.site)));
    area.toggleAttribute?.("data-single-site", singleSite && proceedWithConnected);
    if (links && singleSite) {
      const site = connected[0].site;
      const single = document.createElement("p");
      if (proceedWithConnected) {
        single.textContent = "Using only " + names[site] + " for now. You can connect the other site above.";
      } else {
        single.append(button("Use only the connected site for now", () => {
          if (ended || paused() || !canResume() || !desk.publicScope(site)) return;
          for (const other of permissions.keys()) {
            if (other !== site && links.state(other) === "waiting") links.disconnect(other);
          }
          proceedWithConnected = true;
          draw();
          const focus = photos && links.photoScope(site) ?
            document.querySelector<HTMLElement>("#photo-checks label:not([hidden]) input[type=file]:enabled") : undefined;
          (focus ?? document.querySelector<HTMLElement>("#case-board"))?.focus();
        }));
      }
      area.append(single);
    }
    if (runtime && !viewing) lookupControls(area, reads, report, {
      running, canResume, draw, stop, onPause: cancelPending,
      advance: () => { viewing = false; message = ""; void advance(); },
    });
    if (!model && !running && report.state === "REPLAN" && report.unchecked.some(row => row.reason === "PENDING" || row.reason === "LIST_ONLY"))
      notes.push("Individual post and account checks are waiting for a verified model connection.");
    if (provider && !model && !onHold && !consentPending && !running && report.state === "REPLAN") {
      const notice = document.createElement("p");
      notice.textContent = "Allow your selected model to plan the remaining checks for this case. " +
        "It receives site names, temporary clue references, confirmed public handles or post identifiers, " +
        "and lookup outcomes. No photos or private statements. Provider charges may apply.";
      const grantModel = button("Allow model for this investigation", () => {
        if (ended || paused() || running || model) return;
        if (!runtime?.ready?.()) {
          message = "Set up your model and key, then allow the remaining checks.";
          draw();
          return;
        }
        model = provider.choose;
        message = "";
        void advance();
      });
      grantModel.className = "allow-model";
      area.append(notice, grantModel);
    }
    const item = reads.continuation();
    // A paused plan is not a request for more allowance. Reuse the live
    // permissions and recheck them on click, including after a site is lost.
    // Withdrawing a site or changing photo material can retire the offer
    // while viewing results. Require a click even if no extension is needed.
    if (!reads.paused() && !running && !item && (viewing ||
        (report.state === "REPLAN" && (model || reads.hasPhotoCheck() || reads.nextList())))) {
      if (!message) notes.push("Investigation paused. You can resume the remaining checks.");
      area.append(button("Resume investigation", () => {
        if (ended || running || !canResume() || reads.paused() || reads.continuation() ||
            (!viewing && reads.progress().state !== "REPLAN")) return draw();
        viewing = false;
        message = "";
        void advance();
      }));
    }
    if (runtime && !reads.paused() && !running && !item && (viewing || report.state === "REPLAN" || report.state === "HOLD")) {
      area.append(button("End investigation", stop));
    }
    if (running) {
      const activity = document.createElement("p");
      activity.className = "working";
      const milestone = comparisonMilestone(report.performed);
      activity.textContent = onHold ? "Pausing after the current check…" :
        reads.hasPhotoCheck() || milestone ? "Comparing images on this device…" : "Checking the sites you allowed…";
      if (milestone) activity.textContent += " At least " + milestone + " posts compared so far.";
      if (activity.textContent !== announced) {
        announced = activity.textContent;
        activity.setAttribute?.("role", "status");
      }
      guideCase("");
      area.append(activity);
    } else announced = "";
    warning.textContent = notes.join("\n");
    summary?.progress(stats, report, viewing || (!!message && report.state !== "CHECKED"));
    const checks = element("#checks");
    checks.setAttribute?.("aria-live", running ? "off" : "polite");
    showChecks(report, choice => {
      if (ended) return;
      if (choice === "STOP") {
        stop();
      } else if (choice === "VIEW") {
        viewing = true;
        cancelPending();
        message = "Showing current results. Automatic lookup is paused. You can still review and approve reports.";
        draw();
      } else if (item && runtime) {
        if (!canResume() || item !== reads.continuation()) return draw();
        viewing = false;
        message = "";
        void advance(item);
      }
    }, runtime && item && !reads.paused() ? { ...item, stats, viewing } : undefined);
    if (report.coverage.length) {
      const details = document.createElement("details");
      const label = document.createElement("summary");
      label.textContent = "What was checked on each site";
      details.append(label);
      showListCoverage(details, report);
      element("#checks").append(details);
    }
  }

  async function advance(item?: NonNullable<ReturnType<Reads["continuation"]>>) {
    if (ended) return;
    if (paused()) return draw();
    if (running) {
      rerun = true;
      draw();
      return;
    }
    const active = revision;
    if (!item) draw();
    if (!runtime || ended || paused() || !canResume()) return;
    running = true;
    const valid = () => active === revision && !ended && !viewing && canResume() && !reads.paused();
    try {
      // Preparation and discovery share a read ledger. If a second site
      // connects during a preview, do not mistake that call for a stalled plan.
      const preparing = forms.pending();
      if (preparing) {
        draw();
        await preparing;
        if (!valid()) return;
      }
      if (item) {
        // Consume the tab's one-use decision before drawing. A second click
        // must never replace the current loop or display a stale offer.
        const resuming = reads.resume(item);
        draw();
        const resumed = await resuming;
        if (!valid()) return;
        if ("plannerFailed" in resumed) {
          rerun = false;
          message = "Investigation paused. The model did not return a usable next step.";
          return;
        }
        if (resumed.state === "STOP") {
          message = "Investigation paused. The previous step is no longer available.";
          return;
        }
      }
      while (valid() && reads.progress().state === "REPLAN") {
        const photo = !model && reads.hasPhotoCheck();
        const page = model || photo ? undefined : reads.nextList();
        if (!model && !photo && !page) break;
        const step = reads.step(model);
        draw();
        const reply = await step;
        if (!valid()) break;
        if ("finishProposed" in reply) {
          message = reply.state === "REPLAN" ? "Investigation paused. No lookup result was available to finish with."
            : "Public discovery ended. Review the checked and outstanding items below.";
          break;
        }
        if ("plannerFailed" in reply) {
          rerun = false;
          message = "Investigation paused. The model did not return a usable next step.";
          break;
        }
        if (reply.state === "STOP") {
          if (page && !desk.publicScope(page)) continue;
          message = "Investigation paused. The proposed step could not be verified against the allowed targets and tools.";
          break;
        }
        if (!["MATCH", "REPLAN", "CHECKED_LOCAL", "RATE_LIMIT", "END_CLUE", "CHANGED"].includes(reply.state)) break;
      }
    } catch {
      if (valid()) message = "Investigation paused because the next step could not be verified.";
    } finally {
      if (active === revision) running = false;
      if (active === revision && !ended) draw();
      if (rerun && valid()) {
        rerun = false;
        void advance();
      } else if (valid() && settled()) forms.prepareAllowed();
    }
  }

  function changeSettings() {
    if (ended) return;
    revision++;
    viewing = false;
    running = false;
    rerun = false;
    waiting.clear();
    offsets.clear();
    progress.reset();
    proceedWithConnected = false;
    if (provider) model = undefined;
    photoConsent.clear();
    summary?.pause(reads.progress());
    references.reset();
    forms.reset();
    reads.changeSettings();
    message = "Settings changed. Previous permissions have ended. Completed calls are still counted.";
    draw();
  }

  function end() {
    if (ended) return;
    revision++;
    ended = true;
    unsubscribe?.();
    links?.reset();
    references.close();
    forms.close();
    desk.close();
    warning.textContent = "";
    area.replaceChildren();
    area.removeAttribute?.("data-photo-ready");
    area.removeAttribute?.("data-single-site");
    clearBoard();
    progress.reset();
  }

  function refreshConsent() {
    const pending = !canResume();
    if (consentPending !== pending) draw();
  }

  return { advance, changeSettings, refreshConsent, refreshPhotos, refreshStatement: draw, end, usage: ledger.purposes };
}
