import { caseReady } from "./panel.ts";
import { caseActions, caseTravel } from "./case-travel.ts";
import { installGuide } from "./demo-guide.ts";
import { localLimits } from "../../executor/read-ledger.ts";
import { createDemoConnections } from "../../executor/demo-connections.ts";
import { pageNetwork } from "../../executor/desk-network.ts";
import { createByokChat } from "../byok.ts";
import { publicAgent, runAgent } from "../run-agent.ts";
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
const main = document.querySelector("main")!;
if (network === null) {
  main.textContent = "Desk configuration could not be verified. Reload to try again.";
} else {
  const end = document.querySelector<HTMLTimeElement>("#demo-end")!;
  end.textContent = new Date(end.dateTime).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "long" });
  const chat = createByokChat(network ? publicAgent(network) : runAgent);
  const { session } = chat;
  let receive: Suggest | undefined;
  const investigation = investigationScreen(!!network, callback => { receive = callback; });
  const assistant = consultation((message, types) => receive?.(message, types));
  const draws = [assistant, errorPanel, settingsPanel(chat), reportPanel, investigation, lifecycle]
    .map(panel => panel(session, redraw, network));

  installGuide();
  const setup = document.querySelector<HTMLDetailsElement>("#setup")!;
  const form = document.querySelector<HTMLFormElement>("#chat-form")!;
  const title = document.getElementById("conversation-title")!;
  const welcome = document.getElementById("welcome")!;
  const intake = document.querySelector<HTMLFormElement>("#intake")!;
  const input = document.getElementById("chat-message")!;
  const start = document.getElementById("start-intake")!;
  const home = document.getElementById("back-home")!;
  const homeDialog = document.querySelector<HTMLDialogElement>("#home-dialog")!;
  const direct = document.getElementById("private-entry")!;

  const endSession = document.getElementById("end-session")!;
  const log = document.querySelector<HTMLElement>('[role="log"]')!;
  let turns = 0;
  let ready = false;
  let manual = false;
  let opened = false;
  if (network) setup.open = false;
  const parked = document.getElementById("start-slot")!;
  const restart = document.getElementById("restart-slot")!;
  const routes = document.getElementById("case-actions")!;
  const retention = document.getElementById("retention")!;
  const restore = document.getElementById("restore-intake")!;
  const manage = document.querySelector<HTMLButtonElement>("#manage-protection")!;
  const resume = document.getElementById("resume-case")!;
  let resting = false;
  let scroll = 0;
  let lastFocus: HTMLElement | null = null;
  // History carries a view marker only. Returning here cannot recover an
  // ended case, credentials or any approvals from another tab or page load.
  function markOpen() {
    if (network && history.state?.deskView !== "open") history.pushState({ deskView: "open" }, "");
  }
  const finished = () => {
    travel.reset();
    resting = false;
    lastFocus = null;
    opened = manual = false;
    if (network) setup.open = false;
    homeDialog.close();
    redraw();
    start.focus();
  };
  document.getElementById("park-case")!.onclick = () => {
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
    scroll = window.scrollY;
    lastFocus = document.activeElement as HTMLElement | null;
    document.getElementById("park-case")!.click();
  });
  main.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !(event.target instanceof Element) || event.target.closest("dialog")) return;
    const details = event.target.closest<HTMLDetailsElement>("details[open]");
    if (!details) return;
    event.preventDefault();
    details.open = false;
    details.querySelector("summary")?.focus();
  });
  home.onclick = () => {
    scroll = window.scrollY;
    lastFocus = document.activeElement as HTMLElement | null;
    if (viewHasWork() || opened || form.inert) {
      homeDialog.showModal();
    } else endSession.click();
  };
  function viewHasWork() {
    const view = session.view();
    return view.keyHeld || caseReady(view) || view.replies.length || !!document.querySelector("#site-access:not(:empty), #references:not([hidden]), #protection:not([hidden])") ||
      Array.from(intake.querySelectorAll<HTMLInputElement>("textarea, input:not([type=checkbox])")).some(el => el.value);
  }
  document.getElementById("leave-case")!.onclick = () => endSession.click();
  endSession.addEventListener("click", finished);
  document.getElementById("withdraw")!.addEventListener("click", finished);
  document.getElementById("data-link")!.onclick = () => {
    retention.hidden = false;
    retention.scrollIntoView({ block: "start" });
    document.getElementById("return-data")!.focus({ preventScroll: true });
  };
  document.getElementById("return-data")!.onclick = () => {
    document.getElementById("data-link")!.focus();
    if (main.dataset.home === "true") document.getElementById("retention")!.hidden = true;
  };
  restore.addEventListener("click", event => {
    if (network && viewHasWork() && !window.confirm("Open a saved report instead? Save the current file first. This will end your case and clear your key and unfinished work.")) {
      event.stopImmediatePropagation();
    }
  }, { capture: true });
  for (const el of [start, restore, manage]) {
    el.addEventListener("click", () => {
      if (homeDialog.open) return;
      resting = false;
      travel.reset();
      opened = true;
      markOpen();
      manual = false;
      redraw();
      if (el === start) (setup.open ? document.getElementById("provider-choice") : input)?.focus();
      if (el === manage) document.getElementById("protection")!.scrollIntoView({ block: "start" });
    });
  }
  direct.onclick = () => {
    manual = true;
    redraw();
    intake.scrollIntoView({ block: "start" });
  };


  const travel = caseTravel(main);
  caseActions();
  document.getElementById("return-board")!.onclick = () => {
    const board = document.getElementById("case-board")!;
    board.focus({ preventScroll: true });
    board.scrollIntoView({ block: "start" });
  };

  function redraw(): void {
    const view = session.view();
    for (const draw of draws) draw(view);
    const next = caseReady(view) && !session.pendingChange();
    title.hidden = form.hidden = !next;
    // Keep follow-up questions next to the answer, including on narrow screens.
    form.classList.toggle("follow-up", !!view.replies.length);
    title.textContent = view.replies.length ? "Your conversation" : "What happened?";
    if (turns !== view.replies.length) {
      turns = view.replies.length;
      log.scrollTop = log.scrollHeight;
    }
    document.getElementById("story-help")!.hidden = !next || !!turns;
    const atHome = resting || !opened && !next && !view.keyHeld && !caseReady(view) && !view.replies.length && intake.hidden;
    const managing = !document.getElementById("protection")!.hidden && intake.hidden &&
      document.getElementById("references")!.hidden && !view.replies.length;
    const ineligible = !document.getElementById("eligibility-help")!.hidden;
    const privateRoute = form.inert || managing || ineligible;
    if (managing) {
      title.hidden = form.hidden = true;
      document.getElementById("story-help")!.hidden = true;
    }
    document.getElementById("consultation")!.hidden = form.inert || resting || ineligible;
    main.dataset.home = String(atHome);
    main.dataset.resting = String(resting);
    resume.hidden = !resting;
    home.hidden = atHome;
    if (atHome && welcome.nextElementSibling !== routes) welcome.after(routes);
    if (!atHome && retention.previousElementSibling !== routes) retention.before(routes);
    routes.hidden = !atHome && privateRoute || (!atHome && !document.querySelector("#references:not([hidden]), #drafts:not([hidden]), #case-report:not(:empty)"));
    document.getElementById("model-settings")!.hidden = form.inert || resting || ineligible || !!network && atHome;
    retention.hidden = atHome;
    const slot = atHome ? parked : restart;
    if (start.parentElement !== slot) slot.append(start);
    const writing = !!network && !ineligible && !manual && !view.replies.length && !intake.hidden;
    direct.hidden = !writing;
    main.dataset.writing = String(writing);
    if (resting) {
      manage.disabled = true;
      manage.title = "Resume or end your current case to manage protection.";
    } else if (manage.title) {
      manage.disabled = form.inert;
      manage.title = "";
    }
    input.setAttribute("placeholder", view.replies.length
      ? "Add a clue or ask a question…"
      : document.documentElement.dataset.feed === "expanded" ? "Someone used my face in an ad. I don’t have a link."
      : "Someone shared my private image without permission.");
    welcome.hidden = !atHome;

    if (ready !== next) {
      setup.open = !next && (!network || !atHome);
      if (next && !resting && !privateRoute && !view.replies.length) input.focus();
    }
    ready = next;
    travel.refresh();
  }
  redraw();
}
main.inert = false;
