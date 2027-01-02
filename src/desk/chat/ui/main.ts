import { beginWithdrawal, finishDecision, decidingWithdrawal, requestInvestigationPause } from "../../decision.ts";
import { permissionGuide } from "./permission-guide.ts";
import { guidedReplies } from "./guided-replies.ts";
import { phaseStrip } from "./phase-strip.ts";
import { caseReady } from "./panel.ts";
import { caseActions, caseTravel, type CaseView } from "./case-travel.ts";
import { installGuide } from "./demo-guide.ts";
import { localLimits } from "../../executor/read-ledger.ts";
import { savedModels } from "../../investigation/public-models.ts";
import { createDemoConnections } from "../../executor/demo-connections.ts";
import { pageNetwork, previewNetwork } from "../../executor/desk-network.ts";
import { createByokChat } from "../byok.ts";
import { publicAgent } from "../run-agent.ts";
import { consultation, type Suggest } from "./chat-panel.ts";
import { errorPanel } from "./error-panel.ts";
import { lifecycle } from "./lifecycle.ts";
import { investigationPanel } from "./investigation-panel.ts";
import { reportPanel } from "./report-panel.ts";
import { settingsPanel } from "./settings-panel.ts";
import { submissionDevice } from "../../write/submission-device.ts";
import { approvedDevice } from "../../../match/cores.ts";


function investigationScreen(connected: boolean, register: (receive: Suggest) => void) {
  if (connected) {
    const links = createDemoConnections();
    const config = localLimits();
    return investigationPanel(links.sessions, { links, config, drafts: { siteWindow: links.siteWindow },
      photoDevice: approvedDevice(), references: submissionDevice(), useProvider: true, register });
  }
  // The standalone HTTP chat has no verified HTTPS peers.
  const investigation = investigationPanel(new Map());
  return investigation;
}
const network = await pageNetwork(location).catch(() => null);
const guideNetwork = network === undefined ? await previewNetwork(location).catch(() => null) : network;
const main = document.querySelector("main")!;
if (network === null || !guideNetwork) {
  main.textContent = "Desk configuration could not be verified. Reload to try again.";
} else {
  const end = document.querySelector<HTMLTimeElement>("#demo-end")!;
  end.textContent = new Date(end.dateTime).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "long" });
  permissionGuide(document.querySelector("#permission-guide")!, end.dateTime);
  const chat = createByokChat(publicAgent(guideNetwork));
  const { session } = chat;
  let receive: Suggest | undefined;
  const investigation = investigationScreen(!!network, callback => { receive = callback; });
  const assistant = consultation((message, types, search, questions, prompt, proposedName) => {
    receive?.(message, types, search, questions);
    if (proposedName) guide.offerName(proposedName);
    const applied = !search || guide.proposeSearch(search) !== false;
    if (questions) guide.planQuestions(questions, applied ? prompt : undefined);
  }, event => guide.procedure(event));
  const draws = [assistant, errorPanel, settingsPanel(chat), reportPanel, investigation, lifecycle]
    .map(panel => panel(session, redraw, network));

  installGuide();
  const setup = document.querySelector<HTMLDetailsElement>("#setup")!;
  const form = document.querySelector<HTMLFormElement>("#chat-form")!;
  const title = document.getElementById("conversation-title")!;
  const welcome = document.getElementById("welcome")!;
  const intake = document.querySelector<HTMLFormElement>("#intake")!;
  const input = document.querySelector<HTMLTextAreaElement>("#chat-message")!;
  const start = document.getElementById("start-intake")!;
  const home = document.getElementById("back-home")!;
  const homeDialog = document.querySelector<HTMLDialogElement>("#home-dialog")!;


  const endSession = document.getElementById("end-session")!;
  const log = document.querySelector<HTMLElement>('[role="log"]')!;
  const protection = document.getElementById("protection")!;
  const sites = document.getElementById("site-access")!;
  let turns = 0;
  let ready = false;
  let manual: false | "private" = false;
  let directQuestions = false;
  let opened = false;
  if (network) setup.open = false;
  const manageReason = document.getElementById("manage-reason")!;
  const routes = document.getElementById("case-actions")!;
  const retention = document.querySelector<HTMLDialogElement>("#retention")!;
  const withdrawal = document.querySelector<HTMLDialogElement>("#withdraw-dialog")!;
  const cancelWithdrawal = document.getElementById("cancel-withdraw")!;
  const withdrawalState = document.getElementById("withdraw-state")!;
  const withdraw = document.getElementById("withdraw")!;
  const fromData = document.getElementById("data-withdraw")!;
  let origin: HTMLElement | undefined;
  const pauseStatus = () => {
    if (!decidingWithdrawal()) return;
    const state = sites.querySelector(".working") ? "Requesting a pause. You can end the session now." :
      sites.querySelector(".pause-unconfirmed") ? "The investigation is paused with an unconfirmed request." :
      sites.querySelector(".resume-paused") ? "The investigation is paused. Cancel keeps it paused. Use Resume investigation to continue." :
      "New automatic requests are blocked while you decide.";
    if (state !== withdrawalState.textContent) withdrawalState.textContent = state;
  };
  const watchPause = new MutationObserver(pauseStatus);
  function askWithdrawal(source: HTMLElement) {
    if (decidingWithdrawal() || withdrawal.open) return;
    origin = source;
    if (retention.open) retention.close();
    beginWithdrawal();
    watchPause.observe(sites,{childList:true,subtree:true});
    pauseStatus();
    withdrawal.showModal();
    cancelWithdrawal.focus({preventScroll:true});
  }
  function releaseWithdrawal() {
    watchPause.disconnect();
    finishDecision();
    const back = origin;
    origin = undefined;
    if (back === fromData && !fromData.hidden) retention.showModal();
    if (back?.isConnected && back.checkVisibility()) back.focus({preventScroll:true});
  }
  withdrawal.addEventListener("close", () => {
    if (!withdrawal.open && decidingWithdrawal()) releaseWithdrawal();
  });
  cancelWithdrawal.onclick = () => withdrawal.close();
  window.addEventListener("pagehide", () => {
    origin = undefined;
    withdrawal.close();
    releaseWithdrawal();
  });
  const restore = document.getElementById("restore-intake")!;
  const manage = document.querySelector<HTMLButtonElement>("#manage-protection")!;
  const resume = document.getElementById("resume-case")!;
  let resting = false;
  let scroll = 0;
  let lastFocus: HTMLElement | null = null;
  // History carries a view marker only. Returning here cannot recover an
  // ended case, credentials or any approvals from another tab or page load.
  function markOpen() {
    if (network && history.state?.deskView !== "open") {
      history.pushState({ deskView: "open" }, "");
      // Case transitions restore their own position after the form is drawn.
      history.scrollRestoration = "manual";
    }
  }
  // Leaving the chat for a form keeps the unsent message, selection and place
  // in this tab only. A changed connection or an ended case discards it.
  let kept: { text: string; start: number; end: number; scroll: number; focus: Element | null } | undefined;
  const changed = new Set<string>();
  intake.addEventListener("sites-cleared", () => {
    // A later clue edit removed the pending site choice before returning to chat.
    changed.delete("SOCIAL");
    changed.delete("VIDEO");
  });
  session.onReset(() => { kept = undefined; });
  function change(view: CaseView) {
    if (view === "chat") {
      manual = false;
      // Names only. The conversation can recheck these answers on the device.
      if (changed.size) intake.dispatchEvent(new CustomEvent("details-returned", { detail: { fields: [...changed] } }));
      changed.clear();
      redraw();
      if (kept && !input.value && kept.text) {
        input.value = kept.text;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return;
    }
    kept ??= { text: input.value, start: input.selectionStart, end: input.selectionEnd,
      scroll: window.scrollY, focus: document.activeElement };

    redraw();
  }
  function focusChat() {
    const before = kept;
    kept = undefined;
    if (!ready) {
      setup.open = true;
      document.getElementById("provider-choice")!.focus();
      return;
    }
    if (before) window.scrollTo(0, before.scroll);
    requestAnimationFrame(() => {
      const current = document.getElementById("local-reply")!;
      if (ready && !resting && !manual && !current.hidden && current.checkVisibility() &&
          current.getBoundingClientRect().bottom > form.getBoundingClientRect().top)
        current.scrollIntoView({block:"nearest"});
    });
    const origin = before?.focus;
    if (origin instanceof HTMLElement && origin !== input && origin.checkVisibility() && origin.closest("#consultation")) {
      origin.focus({ preventScroll: true });
      return;
    }
    input.focus({ preventScroll: !!before });
    if (before && input.value === before.text) input.setSelectionRange(before.start, before.end);
  }
  const finished = () => {
    kept = undefined;
    changed.clear();
    travel.reset();
    resting = false;
    lastFocus = null;
    opened = manual = false;
    if (network) setup.open = false;
    origin = undefined;
    if (withdrawal.open) withdrawal.close();
    releaseWithdrawal();
    homeDialog.close();
    retention.close();
    redraw();
    start.focus();
  };
  const parkedNote = document.getElementById("parked-note")!;
  function describeParked() {
    parkedNote.hidden = !resting;
    if (!resting) { parkedNote.textContent = ""; return; }
    const pausing = sites.querySelector(".working");
    const paused = sites.querySelector(".resume-paused, .pause-unconfirmed");
    parkedNote.textContent = "You have an open case." + (pausing ? " A pause was requested. Requests already sent may finish and incur charges." :
      paused ? " Your investigation is paused. Returning won’t restart it." : "");
  }
  new MutationObserver(() => { if (resting) describeParked(); }).observe(sites, {childList:true,subtree:true});
  document.getElementById("park-case")!.onclick = () => {
    if (!homeDialog.open || resting) return;
    requestInvestigationPause();
    homeDialog.close();
    resting = true;
    redraw();
    resume.focus();
    window.scrollTo(0, 0);
  };
  resume.onclick = () => {
    resting = false;
    markOpen();
    redraw();
    (lastFocus?.isConnected ? lastFocus : home).focus({ preventScroll: true });
    window.scrollTo(0, scroll);
  };
  window.addEventListener("popstate", event => {
    if (!network || !opened) return;
    if (resting && event.state?.deskView === "open") { resume.click(); return; }
    if (resting) return;
    const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
    if (dialog) {
      dialog.close();
      markOpen();
      return;
    }
    if (travel.restore(event.state)) return;
    // Back to the outer home view uses the same three choices as the logo.
    // Keep the case marker if the visitor decides to stay.
    markOpen();
    home.click();
  });
  main.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !(event.target instanceof Element) || event.target.closest("dialog,option,select:not(#case-jump)")) return;
    const details = event.target.closest<HTMLDetailsElement>("details[open]");
    if (!details || event.target.matches("#case-jump:open")) return;
    event.preventDefault();
    details.open = false;
    details.querySelector("summary")?.focus();
  });
  home.onclick = () => {
    scroll = window.scrollY;
    lastFocus = document.activeElement as HTMLElement | null;
    if (viewHasWork() || opened || form.inert) {
      if (!homeDialog.open && !resting) homeDialog.showModal();
    } else endFromHome();
  };
  function viewHasWork() {
    const view = session.view();
    return view.keyHeld || caseReady(view) || view.replies.length || !!input.value ||
      !!document.querySelector<HTMLInputElement>("#model-key")?.value ||
      !!document.querySelector("#site-access:not(:empty), #references:not([hidden]), #protection:not([hidden]), #drafts article, #intake input:checked, #intake select:valid[required]") ||
      Array.from(intake.querySelectorAll<HTMLInputElement>("textarea, input:not([type=checkbox])")).some(el => el.value);
  }
  let homeEnd = false;
  function endFromHome() {
    homeEnd = true;
    try { endSession.click(); } finally { homeEnd = false; }
  }
  document.getElementById("leave-case")!.onclick = () => { if (homeDialog.open) endFromHome(); };
  endSession.addEventListener("click", event => {
    if (!homeEnd && (!withdrawal.open || !decidingWithdrawal())) event.stopImmediatePropagation();
  }, { capture:true });
  endSession.addEventListener("click", finished);
  withdraw.onclick = () => askWithdrawal(withdraw);
  const storage = document.getElementById("downloaded-models")!;
  const storageStatus = document.getElementById("model-storage-status")!;
  const removeModels = document.querySelector<HTMLButtonElement>("#remove-models")!;
  let inspection = 0;
  let removing = false;
  async function inspectModels(removed = false) {
    const turn = ++inspection;
    const current = () => turn===inspection && retention.open && main.dataset.home==="true" && !resting;
    storage.hidden = !current();
    removeModels.hidden = true;
    removeModels.onclick = null;
    if (storage.hidden) return;
    storageStatus.textContent = removing ? "Removing downloaded files…" : "Checking this browser…";
    if (removing) return;
    try {
      const snapshot = await savedModels();
      if (!current()) return;
      if (!snapshot.count || !snapshot.remove) {
        storageStatus.textContent = removed ? "Downloaded models removed. The next comparison will download the files it needs." :
          "No comparison models saved for this version in this browser.";
        return;
      }
      const remove = snapshot.remove;
      const size = Math.ceil(snapshot.bytes / 1048576);
      storageStatus.textContent = size+" MiB saved in this browser. Ending a session keeps these files for future comparisons.";
      removeModels.hidden = false;
      removeModels.onclick = async () => {
        if (!current() || removing || !window.confirm("Remove the downloaded comparison models for this site? The next comparison will download them again. Close other Desk tabs first.")) return;
        removing = true;
        removeModels.hidden = true;
        storageStatus.textContent = "Removing downloaded files…";
        try { await remove(); }
        catch {
          storageStatus.textContent = "Some files could not be removed. Close other Desk tabs and reopen Your data to retry.";
          return;
        } finally { removing = false; }
        await inspectModels(true);
      };
    } catch { if (current()) storageStatus.textContent = "This browser’s saved model files could not be checked."; }
  }
  document.getElementById("data-link")!.onclick = () => {
    retention.showModal();
    void inspectModels();
  };
  document.getElementById("return-data")!.onclick = () => retention.close();
  fromData.onclick = () => askWithdrawal(fromData);
  restore.addEventListener("click", event => {
    if (network && viewHasWork() && !window.confirm("Open a saved report instead? Save the current file first. This will end your case and clear your key and unfinished work.")) {
      event.stopImmediatePropagation();
    }
  }, { capture: true });
  for (const el of [start, restore, manage]) {
    el.addEventListener("click", () => {
      if (homeDialog.open) return;
      if (el === manage && opened && !resting) {
        // Keep the unsent message when protection opens over an active case.
        kept ??= { text: input.value, start: input.selectionStart, end: input.selectionEnd,
          scroll: window.scrollY, focus: document.activeElement };
        travel.close();
      } else {
        kept = undefined;
        changed.clear();
        travel.reset();
      }
      resting = false;
      document.getElementById("clear-status")!.textContent = "";
      opened = true;
      markOpen();
      manual = el === start ? false : "private";
      redraw();
      if (el === start) (setup.open ? document.getElementById("provider-choice") : input)?.focus();
      if (el === manage) protection.scrollIntoView({ block: "start" });
    });
  }
  const guide = guidedReplies(() => directQuestions);
  session.onReset(guide.clearDrafts);
  document.getElementById("fix-eligibility")!.onclick = () => {
    guide.openDevice(intake.querySelector<HTMLSelectElement>('[name="subject"]')?.value === "OTHER" ? "subject" : "region");
  };
  // Resizing or zooming can wrap a focused answer underneath the composer.
  // Follow only that control, never a reader elsewhere in the transcript.
  function revealControl() {
    const control = document.activeElement;
    if (!(control instanceof HTMLElement) || !control.closest("#local-reply,#investigation,#case-report") ||
        control.closest("dialog") || form.hidden || getComputedStyle(form).position !== "sticky") return;
    const rect = control.getBoundingClientRect();
    const clipped = rect.bottom + 8 - form.getBoundingClientRect().top;
    if (clipped > 0 && rect.top >= 0 && rect.top < innerHeight)
      window.scrollBy(0, Math.min(clipped, Math.max(0, rect.top - 96)));
  }
  main.addEventListener("focusin", () => requestAnimationFrame(revealControl));
  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--composer", form.offsetHeight + "px");
    requestAnimationFrame(revealControl);
  }).observe(form);
  const updatePhase = phaseStrip(() => ({ start: ready, access: travel.completed("permission") }));
  const travel: ReturnType<typeof caseTravel> = caseTravel(main, {
    mode() {
      if (main.dataset.home === "true" || form.inert) return "all";
      if (!network && travel.view() === "chat") return "all";
      if (!document.getElementById("eligibility-help")!.hidden && !intake.hidden) return "ineligible";
      return manual === "private" && !protection.hidden ? "protection" : "views";
    },
    connected: () => ready,
    editItem: guide.openDevice, closeItem: guide.closeDevice,
    started: () => !document.getElementById("suggested")!.hidden || !!sites.childElementCount,
    canReturn: () => manual !== "private" || !intake.hidden || !!sites.childElementCount || !!session.view().replies.length,
    change, focusChat, drawn: updatePhase,
  });
  caseActions(view => travel.open(view));
  document.getElementById("return-board")!.onclick = () => { travel.open("details"); };
  for (const type of ["input", "change", "click"]) intake.addEventListener(type, event => {
    const field = event.target;
    // Checkbox .click() also generates input/change. Only a visitor click counts as a scope edit.
    const scope = field instanceof HTMLInputElement && ["SOCIAL","VIDEO","face","copy"].includes(field.name);
    if (scope ? type !== "click" || !event.isTrusted : type === "click") return;
    if (travel.view() !== "chat" && (field instanceof HTMLInputElement || field instanceof HTMLSelectElement ||
        field instanceof HTMLTextAreaElement) && field.name) changed.add(field.name);
  });
  function redraw(): void {
    const view = session.view();
    for (const draw of draws) draw(view);
    const next = caseReady(view) && !session.pendingChange();
    // Connecting from Model setup continues in the same conversation.
    const joined = next && !ready && travel.view() === "setup";
    if (joined) {
      travel.close();
      manual = false;
      kept = undefined;
    }
    title.hidden = form.hidden = !next;
    // Keep follow-up questions next to the answer, including on narrow screens.
    form.classList.toggle("follow-up", !!view.replies.length);
    title.textContent = view.replies.length ? "Your conversation" : "What happened?";
    if (turns !== view.replies.length) {
      turns = view.replies.length;
      if (log.scrollHeight - log.clientHeight - log.scrollTop < 72 || turns <= 1) {
        log.scrollTop = log.scrollHeight;
      }
    }
    document.getElementById("story-help")!.hidden = !next || !!turns;
    const atHome = resting || !opened && !next && !view.keyHeld && !caseReady(view) && !view.replies.length && intake.hidden;
    const managing = manual === "private" && !protection.hidden && intake.hidden &&
      document.getElementById("references")!.hidden && !view.replies.length;
    const ineligible = !document.getElementById("eligibility-help")!.hidden;
    const privateRoute = form.inert || managing || ineligible;
    if (managing) {
      title.hidden = form.hidden = true;
      document.getElementById("story-help")!.hidden = true;
    }
    document.getElementById("consultation")!.hidden = form.inert || resting;
    main.dataset.home = String(atHome);
    main.dataset.resting = String(resting);
    resume.hidden = !resting;
    describeParked();
    home.hidden = atHome;
    document.getElementById("home-brand")!.hidden = !atHome;
    if (atHome && welcome.nextElementSibling !== routes) welcome.after(routes);
    if (!atHome && routes.previousElementSibling?.id !== "case-report") document.getElementById("case-report")!.after(routes);
    routes.hidden = !atHome && privateRoute || (!atHome && !document.querySelector("#references:not([hidden]), #drafts:not([hidden]), #case-report:not(:empty)"));
    document.getElementById("model-settings")!.hidden = form.inert || resting || ineligible || !!network && atHome;
    document.getElementById("home-help")!.hidden = !atHome;
    document.getElementById("case-bar")!.hidden = atHome;
    document.getElementById("case-phases")!.hidden = atHome || managing || form.inert;
    fromData.hidden = atHome && !resting;
    start.textContent = resting ? "Start a new case" : "Get started";
    start.setAttribute("aria-label", resting ? start.textContent : "Get started with model setup");
    manageReason.hidden = !resting;
    const writing = !!network && !ineligible && !manual && document.getElementById("suggested")!.hidden && !intake.hidden;
    document.getElementById("assistant-shell")!.hidden = resting || form.inert ||
      (!!network && atHome);
    document.getElementById("desk-intro")!.hidden = !!manual || !!turns || next;
    main.dataset.writing = String(writing);
    if (resting) {
      manage.disabled = true;
      manage.title = "Return to your case or end the session to manage protection.";
    } else if (manage.title) {
      manage.disabled = form.inert;
      manage.title = "";
    }
    input.setAttribute("placeholder", view.replies.length
      ? "Add a clue or ask a question…"
      : "Tell me what happened…");
    welcome.hidden = !atHome;

    if (ready !== next) {
      setup.open = !next && (!network || !atHome);
      if (next && !resting && !privateRoute && !manual && travel.view() === "chat" &&
          (joined || !view.replies.length)) requestAnimationFrame(() => {
        if (ready && !manual && travel.view() === "chat" && !document.querySelector("dialog[open]")) input.focus();
      });
    }
    ready = next;
    const canAsk = !atHome && !privateRoute && next && manual !== "private";
    // A verified standalone preview has chat, but no connected investigation.
    // Keep manual details and preview questions outside the guided answer handler.
    directQuestions = canAsk && !network && !!guideNetwork?.preview && !manual;
    main.dataset.thread = String(!!network && canAsk && !manual);
    guide.refresh();
    travel.refresh();
    // The sample guide needs no model or case permission.
    const guideView = travel.view();
    document.getElementById("show-guide")!.hidden = privateRoute || !!manual ||
      (guideView !== "chat" && guideView !== "setup");
    updatePhase();
  }
  redraw();
}
main.inert = false;
