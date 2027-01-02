import { onPauseRequest, decidingWithdrawal } from "../../decision.ts";
import { modelHints, shownInChat } from "./error-panel.ts";
import { publishResults, clearResults, progressSummary, type Recovery } from "./conversation-results.ts";
import { reportWindow } from "./report-window.ts";
import { bindPlan, bindWithdrawal, command } from "./lookup-command.ts";
import { bindProgress, type ProgressCheck } from "./scoped-reply.ts";
import { siteResume } from "./allowance-controls.ts";
import { clearBoard, paintSites, siteActivity } from "./case-board.ts";
import { caseProgress, comparisonMilestone, guideCase } from "./case-progress.ts";
import { lookupControls, showListCoverage } from "./lookup-controls.ts";
import { connectionControl } from "./connection-control.ts";
import type { LiveCase } from "./live-case.ts";
import { createPublicLookup, siteOrigin } from "../../executor/public-lookup.ts";
import type { ConnectionEnd } from "../../executor/demo-connections.ts";
import type { Desk, Propose } from "../../executor/bound-read.ts";
import { Blocked, createReadLedger, localLimits, type Limits } from "../../executor/read-ledger.ts";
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
  failure?: () => import("../types.ts").ChatView["modelFailure"];
  choose?: Parameters<Reads["step"]>[0];
  propose?: Propose;
  config?: Limits;
  ledger?: ReturnType<typeof createReadLedger>;
  openPeer?: (site: Site, origin: string) => boolean;
};

const names = { SOCIAL: "Weave", VIDEO: "Frame" } as const;

export function purpose(site: Site, scope: Consent["scope"]) {
  return (scope === "TARGETS" ? "Look up my confirmed names or posts on " :
    "Search public posts on ") +
    names[site] + " (" + siteOrigin(site) + ")";
}

function button(label: string, act: () => void, once = true) {
  const control = document.createElement("button");
  control.textContent = label;
  control.type = "button";
  control.addEventListener("click", () => { if (control.isConnected && !control.disabled) act(); }, { once });
  return control;
}

export function finishNotice(replan:boolean, remaining:boolean) {
  return replan ? "Investigation paused. No lookup result was available to finish with."
    : remaining ? "The planner proposed stopping. Unchecked sources remain available to resume."
    : "Public discovery ended. Review the checked and outstanding items below.";
}

export function discoveryControl(available:boolean, resume:()=>void) {
  return available ? command(button("Resume investigation", resume), "resume") : undefined;
}

export function reviewGrants(rows: readonly {site:Site}[], access:(site:Site)=>AbortSignal|undefined) {
  const signals: AbortSignal[] = [];
  for (const site of new Set(rows.map(row=>row.site))) {
    const signal=access(site);
    if (!signal || signal.aborted) return [];
    signals.push(signal);
  }
  return signals;
}

export function reviewCycle() {
  type Scope={site?:Site;decision:string};
  const completed=new Map<Site|undefined,{decision:string;grant:AbortSignal;reason?:string}>();
  function current(group:Scope) {
    const last=completed.get(group.site);
    if (last && last.decision===group.decision && !last.grant.aborted) return last;
  }
  return {
    offer<T extends Scope>(group:T|undefined) {
      return group && !current(group) ? group : undefined;
    },
    reason(group:Scope) { return current(group)?.reason; },
    complete(group:Scope,grant:AbortSignal,reason?:string) {
      completed.set(group.site,{decision:group.decision,grant,reason});
    },
    reset(group?:Scope) { if (group) completed.delete(group.site); else completed.clear(); },
  };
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
  let profilePermission=false;
  let choosing: {controller:AbortController; redraw:boolean; prepare:boolean} | undefined;
  const cycle = reviewCycle();
  let groupRetry = false;
  // Keep only the validated, anonymous decision, never text or ephemeral refs.
  // A failed follow-up question must not trigger a new classification.
  let pendingQuestion: {
    key:string; decision:string; grant:AbortSignal;
    plan:import("../case-model.ts").ReviewPlan;
    order?:import("../../eligibility/check-eligibility.ts").HarmType[];
  } | undefined;
  let offeredReview: (()=>boolean) | undefined;
  let groupLimit: Blocked["reason"] | undefined;
  function cancelGrouping() {
    pendingQuestion=undefined;
    choosing?.controller.abort();
    choosing = undefined;
  }
  const imageSelection = new Set(photos ? permissions.keys() : []);
  // Selection is only the default for the next explicit approval. It cannot
  // mint a grant or resurrect a reference from a previous authorization.
  const owners = new Map<Site, { account: string; space: number }>();
  const losses = new Map<Site, ConnectionEnd>();
  const cancelledLogins = new Set<Site>();
  const reminders = new Map<Site, ReturnType<typeof setTimeout>>();
  const needsPhotos = new Set<Site>();
  const imageGrants = new Map<Site, AbortController>();
  const registrations = new Map<Site, AbortSignal>();
  const registeredGrants = new WeakMap<AbortSignal, Map<Site, AbortSignal>>();
  type Renewal = {site:Site; grant:AbortSignal; images:AbortSignal; registration?:AbortSignal; plan:number};
  let confirmation:Renewal|undefined, renewing:Renewal|undefined;
  let cancelRenewal:AbortController|undefined;
  let registrationAdvance:Renewal|undefined;
  function releaseImages(site: Site) {
    if(confirmation?.site===site) confirmation=undefined;
    if(renewing?.site===site) cancelRenewal?.abort();
    imageGrants.get(site)?.abort();
    imageGrants.delete(site);
    registrations.delete(site);
    needsPhotos.delete(site);
  }
  function withdrawImages(site: Site) {
    if (ended || !permissions.has(site)) return;
    releaseImages(site);
    imageSelection.delete(site);
    reads.forgetChecks(site);
    if (links?.state(site) === "waiting") links.disconnect(site);
    draw();
  }
  function clearReminder(site: Site) {
    clearTimeout(reminders.get(site));
    reminders.delete(site);
  }
  // A module installed later does not inherit consent for image transfers.
  function refreshPhotos(available: boolean) {
    if (ended) return;
    if (!available) {
      imageSelection.clear();
      needsPhotos.clear();
      for (const site of permissions.keys()) {
        releaseImages(site);
        reads.forgetChecks(site);
        if (links?.state(site) === "waiting") links.disconnect(site);
      }
    }
    photos = available;
    draw();
  }
  const reads = createPublicLookup(desk, { ledger, onPeerChange: () => { forms.reset(); references.reset(); onPeerChange(); },
    initialPhoto:site=>links?.photoState?.(site)==="deferred" && imageSelection.has(site) &&
      permissions.has(site) && !ended && !decidingWithdrawal() ? registrations.get(site) : undefined,
    startPhoto:links?.startPhoto,
    onPhotoRejected: links?.rejectPhoto, canRenewPhoto: links?.canRenewPhoto, renewPhoto: links?.renewPhoto,
    photoScope: links ? links.photoScope : runtime?.photoScope, demoView: links?.demoView, onViewRejected: site => links?.disconnect(site, "rejected"),
    review: provider?.review,
    propose: runtime?.propose ?? (async (request, signal) => {
      if (!model || !provider) throw new Error("Model connection required");
      return provider.propose(request, signal);
    }) });
  summary?.track(ledger.purposes);
  for (const site of permissions.keys()) summary?.bind(site);
  const windowForReport = links && runtime?.drafts ? reportWindow(links, () => { references.refresh(); draw(); }) : undefined;
  const draftRuntime = links && runtime?.drafts && windowForReport ? {
    ...runtime.drafts, siteWindow:(site:Site)=>links.reportPeer(site) ?? windowForReport.peer(site)
  } : runtime?.drafts;
  const forms = draftPanel(desk, reads, ledger, resetSignal, sessions, draftRuntime, summary, () => {
    queueMicrotask(draw);
  }, progress, requestReview, provider?.relate ? {
    canReviewBio: ()=>profilePermission && model===provider.choose,
    bio: (text,signal)=>profilePermission && model===provider.choose
      ? provider.bio(text,signal) : Promise.resolve(false),
    relate:provider.relate, ready:()=>!ended && !choosing && !reads.pauseHeld() && canResume() && !!runtime?.ready?.(),
  }:undefined);
  const eligible = desk.eligibility();
  const references = referencePanel(element("#references"), eligible?.type === null ? undefined : eligible, sessions, ledger, resetSignal,
    windowForReport?.peer ?? runtime?.drafts?.siteWindow, runtime?.references, summary, links, permissions, windowForReport);
  let consentPending = !canResume();
  let lastModelNote = "";
  function modelNote() {
    if (!runtime?.useProvider || consentPending) return "";
    const failure = runtime.failure?.();
    if (failure) {
      if (shownInChat(failure)) return "";
      const hint = modelHints[failure.kind];
      // The chat alert can already own this exact failure.
      return document.querySelector('[data-testid="chat-error"]')?.textContent?.includes(hint) ? "" : hint;
    }
    if (runtime.ready?.() === false)
      return "AI checks are paused. Review your AI settings and confirm access for this case.";
    return "";
  }
  let revision = 0;
  let ended = false;
  let message = "";
  let viewing = false;
  let running = false;
  let progressCheck: ProgressCheck | undefined;
  let comparing: Site | undefined;
  let rerun = false;
  const waiting = new Set<Site>();
  const unwatchPhotos=links?.onPhotoChange?.(()=>queueMicrotask(draw));
  const unwatch = ledger.sites.subscribe(() => queueMicrotask(draw));

  function paused() { return viewing || reads.pauseHeld(); }

  const removed = new Map<Site,Consent>();
  let scopeRevision=0;
  const releasePlan=bindPlan(area,(source,add)=>{
    const site=source==="Weave" ? "SOCIAL" : "VIDEO";
    const choice=(add?removed:permissions).get(site);
    if (!choice || ended || desk.closed.aborted) return;
    const original=desk.access(site)?.signal, plan=scopeRevision, settings=revision;
    return ()=>{
      if (ended || desk.closed.aborted || settings!==revision || plan!==scopeRevision ||
          !canResume() || original?.aborted || desk.access(site)?.signal!==original ||
          (add?removed:permissions).get(site)!==choice) return false;
      if (!(add ? reads.include(site) : reads.exclude(site))) return false;
      scopeRevision++;
      confirmation=undefined;
      cancelRenewal?.abort();
      if (add) {
        removed.delete(site);
        permissions.set(site,choice);
        message=source+" is back in the plan. Connect it to authorize a fresh check.";
      } else {
        removed.set(site,choice);
        permissions.delete(site);
        waiting.delete(site);
        offsets.delete(site);
        clearReminder(site);
        if (links?.state(site)==="waiting") links.disconnect(site,"cancelled");
        forms.stop(site);
        references.reset(site);
        message=source+" is out of this search. Checks already sent may still cost money.";
      }
      cancelGrouping();
      groupRetry=false;
      groupLimit=undefined;
      cycle.reset();
      proceedWithConnected=false;
      if (!add && running && !paused()) rerun=true;
      draw();
      return true;
    };
  });

  // A pending popup has no lookup grant yet. Cancel it so that even after a
  // later resume it cannot spend another call or add a site in the background.
  function cancelPending() {
    confirmation=undefined;
    cancelRenewal?.abort();
    cancelGrouping();
    rerun = false;
    for (const site of permissions.keys()) {
      if (links?.state(site) === "waiting") links.disconnect(site);
    }
  }

  const releasePause = onPauseRequest(() => {
    if (ended || viewing) return;
    const registering = !!document.querySelector('#photo-checks fieldset[data-phase="reading"]');
    if ((running || rerun || registering) && !reads.pauseHeld()) reads.pause();
    cancelPending();
    draw();
  });

  function approve(site: Site, choice: Consent) {
    if (decidingWithdrawal() || permissions.get(site)!==choice || reads.pauseHeld() || !canResume() || (viewing && !owners.has(site))) return false;
    const login = sessions.get(site);
    if (login) {
      if (links && !links.demoView(site)) return false;
      const owner = owners.get(site);
      if ((owner && (owner.account !== login.account || owner.space !== login.space)) ||
          (summary && !summary.bind(site))) {
        message = "Return to the original account and demo space, or start a new case.";
        links?.disconnect(site, "mismatch");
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
      if (access && login && links) {
        owners.set(site, { account: login.account, space: login.space });
        if (imageSelection.has(site)) {
          const images = new AbortController();
          imageGrants.set(site, images);
          links.bindPhoto(site, access.grant.grant, AbortSignal.any([access.signal, images.signal]));
          if (losses.has(site) && photoAvailable(site)) needsPhotos.add(site);
        }
        losses.delete(site);
        clearReminder(site);
        const delay = login.expires - Date.now() - 60_000;
        if (delay > 0) reminders.set(site, setTimeout(() => {
          if (!ended && !access.signal.aborted) draw();
        }, delay));
      }
    } else waiting.add(site);
    return accepted;
  }
  for (const [site, choice] of permissions) approve(site, choice);
  const unsubscribe = links?.subscribe((site, state, purpose, reason) => {
    if (ended) return;
    if (state === "ended" && reason === "cancelled" && purpose === "lookup") cancelledLogins.add(site);
    else if (state !== "ended") cancelledLogins.delete(site);
    if (state === "ended") {
      windowForReport?.reset(site);
      clearReminder(site);
      if (purpose === "lookup" && reason !== "cancelled" && (reason !== "changed" || offsets.has(site))) {
        losses.set(site, reason ?? "withdrawn");
        releaseImages(site);
        if (reason !== "expired" && reason !== "changed") imageSelection.delete(site);
      }
      if (reason !== "cancelled") {
        offsets.delete(site);
        forms.stop(site);
        references.reset(site);
        reads.withdraw(site, reason === "expired");
        if (running && purpose === "lookup" && !paused()) rerun = true;
      }
    }
    const choice = permissions.get(site);
    if (state === "connected" && purpose === "lookup" && choice) {
      if (!approve(site, choice)) {
        if (links?.demoView(site)) links.disconnect(site, "rejected");
        return draw();
      }
      message = "";
      if (!viewing) return void advance();
    }
    draw();
  });

  function open(site: Site) {
    if (!links || ended || !permissions.has(site) || reads.pauseHeld() || !canResume() ||
        (viewing && !owners.has(site)) || links.state(site) === "waiting" || desk.publicScope(site)) return;
    const delegate = siteOrigin(site) + "/" + site;
    message = "";
    links.open(site, "lookup", imageSelection.has(site), send => {
      if (ended || !permissions.has(site) || reads.pauseHeld() || (viewing && !owners.has(site)) || !canResume()) return false;
      try {
        if (ledger.remote("space", site, delegate, send)) return true;
      } catch { /* Do not open another channel on a denied reservation. */ }
      message = names[site] + " could not start a connection within the remaining limits.";
      return false;
    }, owners.get(site));
  }

  // Protected details must be bound to this exact grant. A reauthentication
  // creates a new guard, even when the account and site have not changed.
  function reviewAccess(site: Site, kind: "post" | "photo" = "post") {
    if (ended || !permissions.has(site)) return;
    const access = desk.access(site);
    if (!access || access.workSignal.aborted) return;
    const grant = access.signal;
    let signal = grant;
    let expiresAt = access.context.expires;
    const registration = registrations.get(site);
    if (kind === "photo") {
      const photo = links?.photoScope(site);
      const images = imageGrants.get(site);
      if (!photo || photo.grant !== access.grant.grant || !images || !registration) return;
      expiresAt = Math.min(expiresAt, photo.expiresAt);
      signal = AbortSignal.any([grant, images.signal, registration]);
    }
    const current = () => !ended && permissions.has(site) && !access.workSignal.aborted && !signal.aborted && Date.now() < expiresAt &&
      desk.access(site)?.signal === grant && (!links || !!links.demoView(site)) &&
      (kind === "post" || (registrations.get(site) === registration && !!links?.photoScope(site)));
    if (current()) return { signal, expiresAt, current };
  }

  // A live site alone does not revalidate a previously rendered candidate.
  function reviewCandidate(site: Site, ref: string, version: number, kind: "post" | "photo" = "post") {
    const access = reviewAccess(site, kind);
    if (!access || !desk.candidateVersions().some(row => row.site === site && row.ref === ref &&
        row.version === version && !row.listedOnly)) return;
    const invalidated = new AbortController();
    desk.onDiscard(ref, version, () => invalidated.abort());
    const signal = AbortSignal.any([invalidated.signal, access.signal]);
    const current = () => !signal.aborted && access.current() && desk.candidate(ref)?.version === version;
    if (current()) return { signal, expiresAt: access.expiresAt, current };
  }

  // Capture the public signal before registration starts. A late registration
  // cannot satisfy a replacement grant, even for the same account.
  // Consent captures these site grants before loading models. If the
  // photo clock ran out during loading, retain only that same registration.
  function awaitingPhoto(site:Site) {
    const state=links?.photoState?.(site);
    return state==="deferred" || state==="starting";
  }
  function photoAvailable(site:Site) {
    return !!links?.photoScope(site) || awaitingPhoto(site);
  }
  function photoConnection(site:Site) {
    return photoAvailable(site) || links?.photoState?.(site)==="expired" ||
      (renewing?.site===site && renewing.grant===desk.access(site)?.signal && !renewing.images.aborted);
  }
  function photosReady(site: Site, grant: AbortSignal, registration: AbortSignal) {
    if (registration.aborted || grant.aborted || reviewAccess(site)?.signal !== grant ||
        !photoConnection(site) || !imageSelection.has(site)) return false;
    let original = registeredGrants.get(registration);
    if (!original) {
      original = new Map();
      for (const source of permissions.keys()) {
        const access = reviewAccess(source);
        if (access && photoConnection(source)) original.set(source, access.signal);
      }
      registeredGrants.set(registration, original);
    }
    if (original.get(site) !== grant) return false;
    if (registrations.get(site) === registration) return true;
    registrations.set(site, registration);
    needsPhotos.delete(site);
    registration.addEventListener("abort", () => {
      if (ended || registrations.get(site) !== registration) return;
      registrations.delete(site);
      if (!grant.aborted) needsPhotos.add(site);
      queueMicrotask(draw);
    }, { once: true, signal: grant });
    return true;
  }

  const photoObservers = new Set<() => void>();
  function observePhotos(update: () => void) {
    photoObservers.add(update);
    update();
    return () => photoObservers.delete(update);
  }

  function connectionStatus(site: Site) {
    if (ended || !permissions.has(site)) return;
    const access = reviewAccess(site);
    const photo = access && links?.photoScope(site);
    return { active: !!access, expiresAt: access?.expiresAt, reason: losses.get(site),
      imagesSelected: imageSelection.has(site), imagesAllowed: !!photo,
      ...(access && awaitingPhoto(site) && {photoDeferred:true}),
      photoExpiresAt: photo && access ? Math.min(photo.expiresAt,access.expiresAt) : undefined,
      needsPhotos: needsPhotos.has(site), previous: reads.previousChecks(site) };
  }

  function stop() {
    if (ended) return;
    const final = reads.finish("STOP");
    summary?.progress(reads.report(), final, true);
    const reached = final.coverage.map(c => names[c.site]+" · "+c.checked+" checked, "+c.held+" on hold.");
    const where = Array.from(permissions.keys(), site => names[site]).join(" and ");
    end();
    warning.textContent = "You ended the investigation on "+where+". "+(reached.join(" ") || final.investigated+" posts checked.")+
      " This is a partial review. To investigate again, start a new case.";
    showChecks(final, () => {});
  }

  function settled(preparing = false) {
    if (!runtime || ended || running || rerun || reads.pauseHeld() || !canResume()) return false;
    const state = reads.progress().state;
    // Viewing pauses discovery only. Existing results can be reviewed within
    // their grants while the investigation waits for an allowance decision.
    return state === "CHECKED" || state === "HOLD" || (state === "WAIT" && preparing) ||
      (viewing && (state==="CONTINUE" || state==="REPLAN"));
  }

  function validRenewal(item:Renewal) {
    const {site,grant,images,registration,plan}=item;
    return !ended && !running && !renewing && !decidingWithdrawal() && canResume() &&
      permissions.has(site) && imageSelection.has(site) && scopeRevision===plan &&
      reviewAccess(site)?.signal===grant && !grant.aborted && imageGrants.get(site)?.signal===images &&
      !images.aborted && registrations.get(site)===registration && !registration?.aborted &&
      links?.photoState?.(site)==="expired" && reads.canRenewPhoto(site);
  }
  async function renew(item:Renewal) {
    if (confirmation!==item || !validRenewal(item)) return draw();
    confirmation=undefined;
    renewing=item;
    const control=cancelRenewal=new AbortController();
    const {site,registration,grant,images}=item;
    const signal=AbortSignal.any([control.signal,grant,images,...(registration?[registration]:[])]);
    const pending=reads.renewPhoto(site,signal);
    draw();
    const ok=await pending;
    if(renewing!==item) return;
    const registeredDuringRenewal=registrationAdvance===item;
    registrationAdvance=undefined;
    renewing=undefined;
    cancelRenewal=undefined;
    if(ended || signal.aborted || !permissions.has(site) || (registration && registrations.get(site)!==registration) ||
        scopeRevision!==item.plan || desk.access(site)?.signal!==grant) return draw();
    if(!ok) {
      message=names[site]+" photo access could not be renewed. Your other results are still available.";
      return draw();
    }
    message="";
    if((registration || registeredDuringRenewal) && registrations.get(site) && !paused() && canResume() && !reads.continuation() && !reads.listRestart(site))
      return advance();
    draw();
  }

  function draw() { renderPanel(true); }
  function renderPanel(updateDrafts:boolean) {
    if (ended) return;
    if (choosing) choosing.redraw=true;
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
    if (updateDrafts) forms.draw(running);
    area.replaceChildren();
    const recoveries=new Map<Site,Recovery>();
    const notes = stats.warnings.map(item => names[item.site] + " — " + item.message);
    if (confirmation && !validRenewal(confirmation)) confirmation=undefined;
    if (renewing) {
      const busy=document.createElement("p");busy.className="photo-renewal-busy";
      busy.textContent="Requesting renewed photo access on "+names[renewing.site]+"…";
      area.append(busy);
    }
    if (confirmation) {
      const item=confirmation, name=names[item.site];
      const panel=document.createElement("div");panel.className="photo-renewal-confirm";
      const text=document.createElement("p");
      text.textContent="Renew photo access on "+name+" for up to 15 minutes, within your existing site permission? "+
        (item.registration && !paused() && !reads.listRestart(item.site) ?
          "Continue remaining approved checks. AI calls may cost extra. " :
          "Any pending investigation or comparison approval is still required. ")+
        "Existing limits apply. This does not send a report.";
      const yes=button("Allow renewed photo access on "+name,()=>void renew(item));
      yes.className="approve-photo-renewal";
      const no=button("Not now",()=>{if(confirmation===item) confirmation=undefined;draw();});
      no.className="cancel-photo-renewal";
      panel.append(text,yes,no);
      area.append(panel);
    }
    if (stats.hardLimit) notes.push("The shared service limit has been reached.");
    if (message) notes.push(message);
    for (const site of ["SOCIAL", "VIDEO"] as const) {
      if (!running && permissions.has(site)) siteResume(area, ledger.sites, site, draw);
      if (!removed.has(site)) continue;
      const line=document.createElement("p");
      const signal=desk.access(site)?.signal;
      line.textContent=names[site]+" excluded from this search. ";
      if (signal) {
        line.append("The connection is still authorized. ");
        const revoke=button("Withdraw "+names[site]+" permission",()=>{
          if (ended || signal.aborted || !removed.has(site) || signal!==desk.access(site)?.signal) return;
          if (links) links.disconnect(site);
          else reads.withdraw(site);
          draw();
        });
        bindWithdrawal(revoke,names[site],signal);
        line.append(revoke);
      }
      area.append(line);
    }
    for (const [site, choice] of permissions) {
      const active = desk.publicScope(site);
      const source = purpose(site, choice.scope);
      const registration=registrations.get(site), images=imageGrants.get(site)?.signal;
      const grant=desk.access(site)?.signal;
      const block=stats.photoBlocks.get(site);
      const state=links?.photoState?.(site);
      const scan=report.coverage.find(row=>row.site===site);
      const pending=!!block || !!scan?.moreUnknown || !!scan?.unchecked || !registration;
      const expired=state==="expired" && imageSelection.has(site) && active && pending;
      const reason=stats.hardLimit ? "LIMIT" : block==="BUDGET" ? "BUDGET" :
        losses.has(site) ? "SESSION_LOST" : undefined;
      const item=expired && grant && images ? {site,grant,images,registration,plan:scopeRevision} : undefined;
      const renewable=!!item && validRenewal(item);
      recoveries.set(site,{registration,renewable,
        ...(reason && {reasons:[reason]}),
        ...(expired ? {photo:"expired"} : block==="PHOTO_UNAVAILABLE" ? {photo:"unavailable"} : {})});
      if(item && renewable && !confirmation) {
        const request=command(button("Renew photo access on "+names[site],()=>{
          if(validRenewal(item)) confirmation=item;
          draw();
        }),site==="SOCIAL"?"renewPhoto:Weave":"renewPhoto:Frame");
        request.className="renew-photo";
        area.append(request);
      }
      if(expired && !block) notes.push(names[site]+" photo access expired.");
      const line = document.createElement("p");
      line.textContent = source + " ";
      line.dataset.lookupSite = names[site];
      line.dataset.access = source;
      line.dataset.connection = active ? "connected" : links?.state(site) ?? "new";
      line.dataset.images = String(active ? photoAvailable(site) : imageSelection.has(site));
      const recovery = viewing && owners.has(site) && !reads.paused();
      const loss = losses.get(site);
      const prior = reads.previousChecks(site);
      if (prior) line.append("Earlier checks on " + names[site] + ": " + prior.checked +
        " completed, " + prior.matches + " possible matches. Desk can skip unchanged posts only for the same checks and reference photos. ");
      if (!active && !consentPending && (!onHold || recovery) && links && links.state(site) !== "waiting") {
        if (cancelledLogins.has(site)) line.append("Login cancelled before permission was granted. ");
        if (loss === "expired") line.append(names[site] + " permission expired. Confirm access again for this case. ");
        else if (loss === "withdrawn") line.append("Permission withdrawn. New approval is required. ");
        else if (loss === "mismatch") line.append("Use the original account and space for this case. ");
        else if (loss) line.append("The site session changed or access was denied. Verify the original account. ");
        else if (links.state(site) !== "blocked" && !cancelledLogins.has(site)) line.append("Confirm the viewer account in this site’s window, then return to Desk. ");
      }
      if (consentPending) {
        line.append("Lookup is paused. Review the current case and confirm any pending AI settings before continuing. ");
      } else if (active) {
        const login = sessions.get(site);
        if (links && login) {
          const seconds = Math.ceil((login.expires - Date.now()) / 1000);
          line.append(names[site] + " connected as " + login.account + ". ");
          if (seconds <= 60) {
            const reminder = names[site] + " permission expires within one minute. Reconnect after expiry to continue.";
            line.append(reminder+" ");
            notes.push(reminder);
          }
          else line.append("Permission expires at " + new Date(login.expires).toLocaleTimeString("en-US") + ". ");
          const photo=links.photoScope(site);
          if(photo) line.append("Photo access expires at "+new Date(photo.expiresAt).toLocaleTimeString("en-US")+". ");
          if(state==="deferred") line.append("Photo access starts at the first comparison and lasts up to 15 minutes. ");
          else if(state==="starting") line.append("Starting photo access for this comparison. ");
          if(state==="unavailable" && imageSelection.has(site) && registration && block==="PHOTO_UNAVAILABLE")
            notes.push(names[site]+" could not start photo access. Withdraw this site's permission and reconnect to try again.");
          if (needsPhotos.has(site)) line.append("The old image permission ended. Select photos and allow comparison again. ");
        }
        const preparation = forms.preparationChoice(site, preparing=>{
          if (!choosing) return settled(preparing);
          // The user granted preparation during a review. Recheck the
          // grants after this slot is released before starting the work.
          choosing.prepare=true;
          choosing.redraw=true;
          return false;
        });
        if (preparation) {
          if (windowForReport && !draftRuntime?.siteWindow(site)) {
            const buttonForWindow=button("Open "+names[site]+" for preparation",()=>windowForReport.open(site));
            buttonForWindow.dataset.draftWindow=site;
            buttonForWindow.disabled=windowForReport.waiting(site);
            line.append(buttonForWindow);
            const checkbox=preparation.querySelector<HTMLInputElement>("input");
            if(checkbox) checkbox.setAttribute("aria-describedby","lookup-error");
          }
          line.append(preparation);
        }
        const signal = desk.access(site)?.signal;
        const revoke = button("Withdraw " + names[site] + " permission", () => {
          if (!signal || signal.aborted || desk.access(site)?.signal !== signal) return;
          if (links) links.disconnect(site);
          else { progress.reset(); forms.stop(site); reads.withdraw(site); }
          message = "";
          if (running && !paused()) rerun = true;
          draw();
        });
        if (signal) bindWithdrawal(revoke, names[site], signal);
        line.append(revoke);
      } else if (onHold && !recovery) {
        line.append("Resume the investigation before connecting another site.");
      } else if (links) {
        if (photos && links.state(site) !== "waiting") {
          const label = document.createElement("label");
          const check = document.createElement("input");
          check.type = "checkbox";
          check.checked = imageSelection.has(site);
          check.onchange = () => {
            if (!check.isConnected || ended || links.state(site) === "waiting" || desk.publicScope(site)) return;
            if (check.checked) imageSelection.add(site);
            else { imageSelection.delete(site); reads.forgetChecks(site); }
          };
          label.append(check, " Include images on " + names[site] + ". Connecting grants fresh access.");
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
      connected.some(row => photoAvailable(row.site)));
    area.toggleAttribute?.("data-single-site", singleSite && proceedWithConnected);
    for (const update of photoObservers) update();
    if (links && singleSite) {
      const site = connected[0].site;
      const single = document.createElement("p");
      if (proceedWithConnected) {
        single.textContent = "Using only " + names[site] + " for now. You can connect the other site above.";
      } else {
        const useOne = button("Use only the connected site for now", () => {
          if (ended || paused() || !canResume() || !desk.publicScope(site)) return;
          for (const other of permissions.keys()) {
            if (other !== site && links.state(other) === "waiting") links.disconnect(other);
          }
          proceedWithConnected = true;
          draw();
          const focus = photos && photoAvailable(site) ?
            document.querySelector<HTMLElement>("#photo-checks label:not([hidden]) input[type=file]:enabled") : undefined;
          (focus ?? document.querySelector<HTMLElement>("#case-board"))?.focus();
        });
        useOne.className = "use-one";
        single.append("You can connect the other site or continue with "+names[site]+" only. ",useOne);
      }
      area.append(single);
    }
    if (!running && reads.pauseHeld() && !reads.paused()) {
      const conflict = document.createElement("p");
      conflict.className = "pause-unconfirmed";
      conflict.textContent = "The investigation is paused. A request is unconfirmed and may still incur a charge. To protect against duplicate requests, withdraw the affected site’s permission or end the investigation.";
      area.append(conflict);
    }
    if (runtime && !viewing) lookupControls(area, reads, report, {
      running, canResume, draw, stop, onPause: cancelPending,
      advance: () => { viewing = false; message = ""; void advance(); },
    });
    lastModelNote = modelNote();
    if (lastModelNote) notes.push(lastModelNote);
    const waitingForPhotos = photos && connected.some(({ site }) =>
      imageSelection.has(site) && photoAvailable(site) && !registrations.has(site));
    const review = settled() && !choosing && desk.offerDiscoveryReview();
    if (review) {
      const explanation = document.createElement("p");
      explanation.textContent = "A resemblance alone is not evidence of harm. What concerns you about the matches? Unverified posts stay on hold. Nothing is sent.";
      const name = document.createElement("input");
      name.placeholder = "Name claimed in the public bio";
      name.autocomplete = "off";
      name.setAttribute("aria-label",name.placeholder);
      const details=document.createElement("details");
      const summary=document.createElement("summary");
      summary.textContent="Change the concern for individual posts before starting review";
      details.append(summary);
      const choices=review.targets.map(target=>{
        const label=document.createElement("label");
        label.textContent=target;
        const menu=document.createElement("select");
        for(const [value,text] of [["","Use selection below"],["SYNTHETIC","Possible alteration"],["NCII","Intimate image"],["IMPERSONATION","Possible impersonation"]])
          menu.add(new Option(text,value));
        label.append(menu);
        details.append(label);
        return menu;
      });
      const confirm = (type: "NCII"|"SYNTHETIC"|"IMPERSONATION") => {
        if (ended || choosing || !settled()) return;
        const overrides=choices.map(menu=>["SYNTHETIC","NCII","IMPERSONATION"].find(v=>v===menu.value) as typeof type | undefined);
        if (overrides.includes("IMPERSONATION") && !name.value.trim()) {
          operator.open=true;
          return name.focus();
        }
        if (review(type,name.value.trim(),overrides,area.dataset.reviewSite as Site | undefined)) message = "Confirm only what you know about each post. You can leave any post on hold.";
        draw();
      };
      const operator=document.createElement("details");
      const label=document.createElement("summary");
      label.textContent="Check possible impersonation";
      operator.append(label,name,button("Check the claimed identity",()=>{
        if (!name.value.trim()) return name.focus();
        confirm("IMPERSONATION");
      },false));
      const altered=button("Review possible alterations",()=>confirm("SYNTHETIC"),false);
      const intimate=button("Check for intimate images shared without consent",()=>confirm("NCII"),false);
      altered.dataset.concern="SYNTHETIC";
      intimate.dataset.concern="NCII";
      area.append(explanation, details, altered, intimate,operator);
    }
    const available = provider && !choosing && settled() ? forms.grouping() : undefined;
    const offerGroups = cycle.offer(available);
    const reason=available && cycle.reason(available);
    if (available && reason) showHeld(available,reason);
    offeredReview = offerGroups?.live;
    const extension = groupLimit && ledger.extension(groupLimit.limit);
    if (offerGroups && groupLimit && !extension) {
      const note = document.createElement("p");
      note.textContent = "Model review has reached its limit. You can continue with the current question.";
      area.append(note);
    } else if (offerGroups && extension) {
      const note = document.createElement("p");
      note.textContent = "Model review reached the shared investigation limit. Adding more will not call your model.";
      const grant = button("Allow "+extension.amount+" more "+(extension.limit==="agent"?"agent steps":extension.limit),()=>{
        if (ended || running || !settled() || !offerGroups.live()) return;
        if (ledger.extend(extension)) { groupLimit = undefined; message = ""; }
        draw();
      });
      grant.className = "group-model";
      area.append(note,grant);
    } else if (provider && offerGroups && groupRetry) {
      const notice=document.createElement("p");
      notice.textContent="Retry this review using the same public evidence and selected requests. Your provider may charge for this call.";
      const retry=reviewRetry(offerGroups.facts.length,()=>settled() &&
        !!model && !!runtime?.ready?.() && offerGroups.live(),()=>void prioritize(offerGroups));
      area.append(notice,retry);
    }
    const item = reads.continuation();
    // A paused plan is not a request for more allowance. Reuse the live
    // permissions and recheck them on click, including after a site is lost.
    // Withdrawing a site or changing photo material can retire the offer
    // while viewing results. Require a click even if no extension is needed.
    const resumeButton = discoveryControl(!reads.paused() && !running && !item && (viewing || reads.canResumeDiscovery() ||
        (report.state === "REPLAN" && !!(model || reads.hasPhotoCheck() || reads.nextList()))), () => {
      if (ended || running || !canResume() || reads.paused() || reads.continuation() ||
          (!reads.resumeDiscovery() && !viewing && reads.progress().state !== "REPLAN")) return draw();
      viewing = false;
      message = "";
      void advance();
    });
    if (resumeButton) {
      if (!message && !waitingForPhotos && !lastModelNote) notes.push("Investigation paused. You can resume the remaining checks.");
      area.append(resumeButton);
    }
    if (runtime && !reads.paused() && !running && !item && (viewing || report.state === "REPLAN" || report.state === "HOLD")) {
      area.append(command(button("End investigation", stop),"end"));
    }
    if (running) {
      const activity = document.createElement("p");
      activity.className = "working";
      if (progressCheck && !onHold && !consentPending) bindProgress(activity,progressCheck);
      const milestone = comparisonMilestone(report.performed);
      const activeSites = connected.map(({site})=>names[site]).join(" and ");
      activity.textContent = onHold ? "Pausing. No new investigation requests will start. A request already sent may finish and incur a charge." :
        comparing ? "Checking a post on " + names[comparing] + " for on-device image comparison…" :
          activeSites ? "Checking permitted public sources and planning the next checks on " + activeSites + "…" :
            "Checking the available investigation permissions…";
      if (milestone) activity.textContent += " At least " + milestone + " posts compared so far.";
      if (activity.textContent !== announced) {
        announced = activity.textContent;
        activity.setAttribute?.("role", "status");
      }
      guideCase("");
      area.append(activity);
    } else announced = "";
    const alert = notes.join("\n");
    if (warning.textContent !== alert) warning.textContent = alert;
    summary?.progress(stats, report, viewing || (!!message && report.state !== "CHECKED"));
    const checks = element("#checks");
    checks.dataset.viewing=String(viewing);
    checks.setAttribute?.("aria-live", running ? "off" : "polite");
    // A review occupies a ledger slot while the lookup itself is complete.
    // Keep its existing results navigable. Starting new work still uses settled().
    const reviewing=!!choosing && !choosing.controller.signal.aborted;
    publishResults(desk, report, running, settled(reviewing) || viewing, reviewAccess, reads.previousChecks, reads.reviewLocations, recoveries);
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
    if (renewing) {
      // A just-finished registration has its own explicit comparison consent.
      // Coalesce that advance with renewal without reviving a previous grant.
      if(!item && !renewing.registration && registrations.has(renewing.site)) registrationAdvance=renewing;
      return;
    }
    confirmation=undefined;
    if (decidingWithdrawal() || paused()) return draw();
    if (running) {
      rerun = true;
      draw();
      return;
    }
    // Setup authorizes this case. Only advance() can consume that permission.
    // Rendering, saving a key or opening a policy cannot dispatch a lookup.
    if (provider && runtime?.useProvider) {
      profilePermission=!!runtime.ready?.() && canResume();
      model=profilePermission ? provider.choose : undefined;
    }
    const active = revision;
    if (!item) draw();
    if (!runtime || ended || paused() || !canResume() || (runtime.useProvider && !model)) return;
    running = true;
    function pauseForPlan() {
      // An unverified plan must not consume a queued automatic run.
      rerun = false;
      const cause = runtime?.failure?.() ? "" :
        " I couldn’t verify the investigation plan against the allowed targets and actions.";
      message = "Investigation paused."+cause+" Completed checks are preserved.";
    }
    const valid = () => !decidingWithdrawal() && active === revision && !ended && !viewing && canResume() && !reads.paused() &&
      (!runtime.useProvider || !!runtime.ready?.());
    // Capture grants only on a visitor turn, never per post. A new run,
    // pause, changed target or renewed grant cannot inherit the old reply.
    const capture: ProgressCheck = () => {
      const plan = scopeRevision;
      const grants = Array.from(permissions, ([site, consent]) => {
        const images = imageSelection.has(site);
        if (images && awaitingPhoto(site)) {
          const siteAccess = reviewAccess(site);
          const registration = registrations.get(site);
          return () => permissions.get(site)===consent && imageSelection.has(site) && !!siteAccess?.current() &&
            !!registration && !registration.aborted && registrations.get(site)===registration && photoAvailable(site);
        }
        const access = reviewAccess(site,images ? "photo" : "post");
        return () => permissions.get(site) === consent && images === imageSelection.has(site) && !!access?.current();
      });
      const same = () => progressCheck === capture && valid() && !paused() &&
        !desk.closed.aborted && plan === scopeRevision && grants.length > 0 &&
        grants.length === permissions.size && grants.every(current => current());
      // A question asked during this run can use its final counters.
      // The next run replaces capture, even if its grants are identical.
      if (running && same()) return () => same() ? progressSummary(desk) : undefined;
    };
    progressCheck = capture;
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
          pauseForPlan();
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
        comparing = reads.photoSite();
        const step = reads.step(model);
        draw();
        const reply = await step;
        if (!valid()) break;
        if ("finishProposed" in reply) {
          message = finishNotice(reply.state === "REPLAN", reads.canResumeDiscovery());
          break;
        }
        if ("plannerFailed" in reply) {
          pauseForPlan();
          break;
        }
        if (reply.state === "STOP") {
          if (page && !desk.publicScope(page)) continue;
          pauseForPlan();
          break;
        }
        if (!["MATCH", "REPLAN", "CHECKED_LOCAL", "RATE_LIMIT", "END_CLUE", "CHANGED"].includes(reply.state)) break;
      }
    } catch {
      if (valid()) message = "Investigation paused because the next step could not be verified.";
    } finally {
      if (active === revision) { running = false; comparing = undefined; }
      if (progressCheck===capture && (!valid() || !settled())) progressCheck=undefined;
      if (active === revision && !ended) draw();
      if (rerun && valid()) {
        rerun = false;
        void advance();
      } else if (valid() && settled()) {
        forms.prepareAllowed();
        requestReview();
      }
    }
  }

  function showHeld(group:NonNullable<ReturnType<typeof forms.grouping>>,reason:string) {
    const note=document.createElement("p");
    note.dataset.reviewHold="";
    note.textContent=reason;
    const retry=button("Ask my model to review again",()=>{
      if (choosing || !settled() || !group.live() || !runtime?.ready?.()) return;
      cycle.reset(group);
      void prioritize(group);
    },false);
    retry.className="group-model";
    area.append(note,retry);
  }

  function requestReview(restart = false) {
    if (ended || choosing || !provider || !settled()) return;
    // A redraw after approval, correction or switching sites offers the next review.
    if (!restart && forms.awaitingApproval()) return;
    if (restart) {
      pendingQuestion=undefined;
      cycle.reset();
      offeredReview=undefined;
    }
    const group=cycle.offer(forms.grouping());
    if (!group?.live()) return;
    // A local preparation or edit can finish after the lookup panel drew.
    // Re-render a failed review for this field without changing model permissions.
    if (!model || groupRetry) {
      if (!offeredReview?.()) draw();
      return;
    }
    void prioritize(group);
  }

  async function prioritize(group: NonNullable<ReturnType<typeof forms.grouping>>) {
    if (!provider || !runtime || choosing || !cycle.offer(group) || !settled() || !group.live()) return;
    const owner = new AbortController();
    choosing={controller:owner,redraw:false,prepare:false};
    // A concern on another site can predate this slot. Keep navigation,
    // but never acknowledge a choice that confirm() cannot apply yet.
    const concerns=Array.from(area.querySelectorAll<HTMLButtonElement>("button[data-concern]"));
    for (const control of concerns) control.disabled=true;
    const input = element<HTMLTextAreaElement>("#chat-message");
    const stop = () => owner.abort();
    input.addEventListener("input",stop,{once:true});
    const grants = reviewGrants(group.coverage,site=>desk.access(site)?.signal);
    if (grants.length) grants.push(...group.preparation);
    for (const signal of grants) signal.addEventListener("abort",stop,{once:true});
    // A redraw reissues random labels. Map by equivalent options only under
    // the same local evidence identity, never across a correction.
    function current() {
      if (group.live()) return group;
      const next=forms.grouping();
      const shape=(rows:typeof group.facts)=>JSON.stringify(rows.map(({ref,...fact})=>fact));
      if (next?.key===group.key && next.site===group.site && next.decision===group.decision && next.live() && shape(group.facts)===shape(next.facts)) return next;
    }
    const permitted = (ownSlot=false) => choosing?.controller===owner && !owner.signal.aborted && !ended && settled(ownSlot) &&
      grants.length > 0 && grants.every(s=>!s.aborted) && !!runtime.ready?.();
    const valid = (ownSlot = false) => permitted(ownSlot) && !!current();
    const progressNote = document.createElement("p");
    progressNote.setAttribute("role","status");
    try {
      if (!valid()) return;
      groupRetry = true;
      message = "";
      groupLimit = undefined;
      const visible = area.querySelector<HTMLButtonElement>(".group-model");
      if (visible) visible.disabled = true;
      progressNote.textContent = "Reviewing the available posts…";
      area.append(progressNote);
      const goal=runtime.drafts?.reviewRequest?.();
      if (pendingQuestion?.grant.aborted || pendingQuestion?.key!==group.key ||
          pendingQuestion?.decision!==group.decision) pendingQuestion=undefined;
      if (!pendingQuestion) {
        const selection = await ledger.run(owner.signal,async()=>{
          if (!valid(true)) return;
          ledger.internal("planning","Normalizer");
          return provider.prioritize(group.facts,goal,owner.signal,group.coverage,true,true);
        });
        if (!permitted() || (!current() && !group.away())) return;
        if (!selection || !("plan" in selection) || !selection.plan) throw new Error("Incomplete review");
        pendingQuestion={key:group.key,decision:group.decision,grant:AbortSignal.any(grants),
          plan:selection.plan,order:"ref" in selection ? selection.order : undefined};
      }
      // An already issued call can finish on its own site. Never start
      // a new one for a site the visitor has left.
      if (!current()) return;
      const saved=pendingQuestion;
      const plan=saved.plan;
      const first=plan.find(row=>row.action==="ASK");
      const clarify=plan.some(row=>row.action==="FACT");
      const context=plan.some(row=>row.checkContext);
      const picked=(first || clarify || context) ? await ledger.run(owner.signal,async()=>{
        if (!valid(true)) return;
        // Planner resumes its own turn after the Normalizer delegate returns.
        ledger.internal("planning");
        return provider.postQuestion(group.facts,plan,goal,owner.signal);
      }) : undefined;
      if (!permitted()) return;
      const active=current() ?? (group.away() ? group : undefined);
      if (!active) return;
      const order=first && picked && group.facts[first.choice-1]?.ref===picked.ref ? saved.order : undefined;
      const index=group.facts.findIndex(f=>f.ref===picked?.ref);
      if (picked?.ref && index<0) throw new Error("Expired option");
      const grant=AbortSignal.any(grants);
      const reviewed=context && picked ? plan.map(row=>row.checkContext && row.choice===index+1
        ? {...row,action:"FACT" as const} : row) : plan;
      if (!active.apply(index<0 ? "" : active.facts[index].ref,order,grant,reviewed,picked?.question))
        throw new Error("Expired review");
      area.querySelector("[data-review-hold]")?.remove();
      if (visible) visible.remove();
      pendingQuestion=undefined;
      groupRetry = false;
      const reason=picked ? undefined : reviewHoldReason(context ? "CONTEXT" : clarify ? "FACT" : plan[0]?.action);
      cycle.complete(group,grant,reason);
      if (group.away()) queueMicrotask(requestReview);
      else if (reason) showHeld(current() ?? active,reason);
    } catch (error) {
      if (valid()) {
        if (error instanceof Blocked) groupLimit = error.reason;
        message = error instanceof Blocked ? "Model review stopped at the investigation limit."
          : pendingQuestion ? "The review is saved for these posts. Retry the question or keep the current one."
          : "Your model could not verify the review plan. You can retry or keep the current question.";
        warning.textContent = message;
      }
    } finally {
      progressNote.remove();
      input.removeEventListener("input",stop);
      for (const signal of grants) signal.removeEventListener("abort",stop);
      if (choosing?.controller === owner) {
        const {redraw,prepare}=choosing;
        choosing = undefined;
        if (!redraw) for (const control of concerns) control.disabled=false;
        if (groupRetry && !ended && !input.value && grants.some(signal=>signal.aborted)) {
          groupRetry=false;
          queueMicrotask(requestReview);
        }
        if (groupRetry && !ended && !input.value && !owner.signal.aborted) {
          const next=forms.grouping();
          if (!current() || (next && next.key!==group.key)) {
            groupRetry=false;
            queueMicrotask(requestReview);
          }
        }
        if (groupRetry && !ended) {
          // A cancelled model call must not wipe the visitor's draft.
          const control = area.querySelector<HTMLButtonElement>(".group-model");
          if (control) control.disabled = false;
          if (!redraw && !input.value && group.live()) draw();
        }
        // Restore controls hidden during the call without replacing a
        // different site's active form or its unconfirmed input.
        if (redraw) renderPanel(false);
        if (prepare && settled()) forms.prepareAllowed();
      }
    }
  }

  function changeSettings() {
    pendingQuestion=undefined;
    windowForReport?.reset();
    clearResults();
    cancelGrouping();
    cycle.reset();
    groupRetry = false;
    groupLimit = undefined;
    if (ended) return;
    revision++;
    comparing = undefined;
    viewing = false;
    running = false;
    rerun = false;
    waiting.clear();
    offsets.clear();
    progress.reset();
    proceedWithConnected = false;
    profilePermission=false;
    if (provider) model = undefined;
    imageSelection.clear();
    needsPhotos.clear();
    losses.clear();
    for (const site of imageGrants.keys()) releaseImages(site);
    for (const site of reminders.keys()) clearReminder(site);
    summary?.pause(reads.progress());
    references.reset();
    forms.reset();
    reads.changeSettings();
    message = "Settings changed. Previous permissions have ended. Completed calls are still counted.";
    draw();
  }

  function end() {
    cancelGrouping();
    if (ended) return;
    revision++;
    pendingQuestion=undefined;
    ended = true;
    releasePause();
    releasePlan();
    removed.clear();
    windowForReport?.reset();
    clearResults();
    for (const site of imageGrants.keys()) releaseImages(site);
    for (const site of reminders.keys()) clearReminder(site);
    owners.clear();
    photoObservers.clear();
    losses.clear();
    imageSelection.clear();
    needsPhotos.clear();
    unsubscribe?.();
    unwatchPhotos?.();
    unwatch();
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
    if (consentPending !== pending || lastModelNote !== modelNote()) draw();
  }

  return { reviewAccess, reviewCandidate, connectionStatus, reconnect: open,
    photosReady, withdrawImages, observePhotos,
    advance, changeSettings, refreshConsent, refreshPhotos, refreshStatement: draw, end, usage: ledger.purposes };
}

export function reviewRetry(count:number,current:()=>boolean,run:()=>void) {
  const retry=button(reviewButton(count),()=>{ if(current()) run(); },false);
  retry.className="group-model";
  return retry;
}

export function reviewButton(count:number) {
  return count===1 ? "Review this question with my model" : "Let my model prioritize groups";
}

export function reviewHoldReason(code?:string) {
  const reason = code==="CONTEXT" ? "The public post alone doesn’t give me enough information." :
    code==="GOAL" ? "I can’t tell how this post relates to your request." :
    code==="FACT" ? "I need a detail only you can confirm." : "I couldn’t choose a post to review.";
  return reason + " Review is on hold. You can check the held posts or ask for another review. Neither sends a report.";
}
