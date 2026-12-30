import { chatLink } from "../suggestions.ts";
import { stage } from "./case-view.ts";
import { withdrawal } from "./lookup-command.ts";
import { element } from "./panel.ts";

// Each point opens on its own. Navigation must never submit, change an answer
// or reinstate an old grant.
const steps = [
  ["setup", "Model setup", "#model-settings"],
  ["compose", "AI chat", "#consultation"],
  ["eligibility", "About you", '#intake [name="subject"]'],
  ["region", "Location", '#intake [name="region"]'],
  ["harm", "Issues", "#reasons"],
  ["privacy", "Privacy", '#intake [name="intimate"]'],
  ["clues", "Links", '#intake [name="addresses"], #capture-area, #account-review'],
  ["accounts", "Exclusions", "#exclusions, #case-exclusions"],
  ["statement", "Statement", "#statement"],
  ["permission", "Sites", "#lookup-options, #site-access"],
  ["comparison", "Photos", '#scope [name="copy"], #scope [name="face"], #photo-checks'],
] as const;

export type Step = Exclude<typeof steps[number][0], "compose">;
/** "chat" is the conversation. "details" is the overview after answers are reviewed. */
export type CaseView = "chat" | "details" | Step;

const privateItems: Partial<Record<CaseView, string>> = {
  eligibility: "subject", region: "region", harm: "reason", privacy: "intimate", clues: "addresses", statement: "statement",
};
const extras: Partial<Record<CaseView, string>> = {
  setup: '[data-testid="chat-error"], #consultation > [role="status"]',
  eligibility: "#answers-note",
  region: "#answers-note",
  harm: "#clarify-type",
  privacy: "#answers-note",
  permission: "#route-hint, #scope-note, #scope > details, #work-intro",
  comparison: "#scope > .face-notice, #photo-note",
  details: "#case-board, #checks, #drafts, #references, #protection, #case-report, #case-actions",
};
const continuing = "#edit-intake, #case-guidance, #case-next, #return-board";

type Host = {
  /** all: unmanaged screens, such as home or restoring a file. */
  mode(): "all" | "views" | "protection" | "ineligible";
  connected(): boolean;
  started(): boolean;
  editItem(name: string): boolean;
  closeItem(): void;
  canReturn(): boolean;
  /** Redraw for this view. The host preserves the unsent message. */
  change(view: CaseView): void;
  /** Return focus after closing a view. */
  focusChat(): void;
  drawn(): void;
};

export function caseTravel(main: HTMLElement, host: Host) {
  const bar = element("#case-travel");
  const back = element<HTMLButtonElement>("#step-back");
  const next = element<HTMLButtonElement>("#step-forward");
  const jump = element<HTMLSelectElement>("#case-jump");
  const intake = element<HTMLFormElement>("#intake");
  const sites = element("#site-access");
  const photos = element("#photo-checks");
  const edit = element<HTMLButtonElement>("#edit-intake");
  const heading = element("#step-heading");
  const title = element("#step-title");
  const purpose = element("#step-purpose");
  const leave = element<HTMLButtonElement>("#return-chat");
  const problem = element("#lookup-error");
  const question = element("#local-question");
  const entries = new Map<string, CaseView>();
  const visited = new Set<string>();
  let opened: Exclude<CaseView, "chat"> | undefined;
  for (const [name, label] of steps) jump.add(new Option(label, name));

  const view = (): CaseView => opened ?? "chat";
  const asView = (index: number): CaseView => {
    const name = steps[index][0];
    return name === "compose" ? "chat" : name;
  };
  function position() {
    if (opened === "details") return 8.5; // Between private answers and site access.
    if (opened) return steps.findIndex(([name]) => name === opened);
    return host.connected() ? 1 : 0;
  }

  function available(index: number) {
    if (index < 0 || index >= steps.length || main.dataset.home === "true") return false;
    const name = steps[index][0];
    if (name === "setup") return !element("#model-settings").hidden;
    if (name === "compose") return !element("#consultation").hidden && !element("#chat-form").hidden;
    if (!host.connected() || !host.started() || !element("#eligibility-help").hidden) return false;
    if (!intake.hidden) return true;
    if (name === "permission") return !!sites.childElementCount;
    if (name === "comparison") return !!photos.childElementCount;
    if (name === "accounts" && !element("#case-exclusions").hidden) return true;
    // Let "Back to answers" handle the pre-connection transition explicitly.
    return false;
  }
  function reachable(target: CaseView) {
    if (main.dataset.home === "true") return false;
    if (target === "chat") return true;
    if (target === "details") return intake.hidden;
    return available(steps.findIndex(([name]) => name === target));
  }
  function adjacent(delta: 1 | -1) {
    const from = position();
    for (let i = delta > 0 ? Math.floor(from) + 1 : Math.ceil(from) - 1; i >= 0 && i < steps.length; i += delta) {
      if (available(i)) return i;
    }
    return -1;
  }

  // Completion follows current answers and grants, never a visit. Connecting
  // clears private text from the form, so keep only yes/no facts after review.
  const answered = new Set<string>();
  function checkAnswers() {
    if (intake.hidden) return;
    const value = (name: string) =>
      intake.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[name="' + name + '"]')?.value.trim() ?? "";
    const checked = (name: string) => !!intake.querySelector('[name="' + name + '"]:checked');
    const links = value("addresses").split(/\r?\n/).filter(line => line.trim());
    const facts: Record<string, boolean> = {
      eligibility: value("subject") === "SELF_ADULT",
      region: value("region") === "US",
      harm: checked("reason"),
      privacy: !!value("intimate"),
      clues: links.length ? links.every(line => "clue" in chatLink(line.trim())) : checked("confirmed"),
      statement: !!(value("creationStatement") || value("change") || value("identity")),
    };
    for (const [name, done] of Object.entries(facts)) {
      if (done) answered.add(name);
      else answered.delete(name);
    }
  }
  function completed(name: string) {
    switch (name) {
      case "setup": return host.connected();
      case "compose": return !!element('[role="log"]').childElementCount;
      case "accounts": return !!element("#excluded-list").childElementCount;
      case "permission": return intake.hidden && !sites.querySelector(".connect-site:enabled") &&
        !!(withdrawal(sites, "Weave") || withdrawal(sites, "Frame"));
      case "comparison": return !!photos.querySelector('[data-phase="ready"]') &&
        !photos.querySelector('[data-phase="choose"], [data-phase="reading"]');
      default: return answered.has(name);
    }
  }

  const all = (selector: string) => Array.from(main.querySelectorAll<HTMLElement>(selector));
  function conversationAreas() {
    const task = main.dataset.task;
    const areas = [element("#assistant-shell"), ...all("#investigation [data-in-chat]")];
    // Only the button on a report can send it, so keep that report here.
    if (task === "approval" || task === "delivery") areas.push(element("#drafts"));
    if (task === "delivery") areas.push(element("#case-report"));
    if (!intake.hidden) areas.push(element("#investigation-status"));
    if (problem.textContent && !question.textContent?.includes(problem.textContent)) areas.push(problem);
    return areas;
  }
  function areasFor(target: Exclude<CaseView, "chat">) {
    if (privateItems[target]) return [element("#device-edit")];
    const selector = steps.find(([name]) => name === target)?.[2];
    const areas = selector ? all(selector).map(node =>
      node.matches("input,select,textarea") ? node.closest<HTMLElement>("label") ?? node : node) : [];
    const more = extras[target];
    if (more) areas.push(...all(more));
    if (target !== "setup") {
      areas.push(element("#investigation-status"), problem);
      if (intake.hidden) areas.push(...all(continuing).filter(node => target !== "details" || node.id !== "return-board"));
    }
    return areas;
  }
  function draw() {
    const mode = host.mode();
    const controlled = ["assistant-shell", "investigation", "case-report", "case-actions"];
    const fixed = Array.from(main.children).filter(node => !controlled.includes(node.id));
    const currentView = mode === "views" ? view() : mode;
    if (main.dataset.view !== currentView) main.dataset.view = currentView;
    if (mode === "all") stage(main);
    else stage(main, [...fixed, ...(
      mode === "ineligible" ? all("#eligibility-help, #fix-eligibility, #device-edit") :
      mode === "protection" ? all("#protection, #investigation-status, #lookup-error") :
      opened ? areasFor(opened) : conversationAreas())]);
    heading.hidden = mode !== "protection" && (mode !== "views" || !opened);
    if (heading.hidden) return;
    title.textContent = mode === "protection" ? "Manage protection" :
      opened === "details" ? "Case details" : steps.find(([name]) => name === opened)?.[1] ?? "";
    purpose.textContent = opened === "setup" ? "Choose who receives your chat messages." :
      "What you enter here isn’t sent as chat. Your conversation and unsent message are kept.";
    leave.hidden = !host.canReturn();
    leave.textContent = host.connected() ? "Back to AI chat" : "Connect AI instead";
  }

  function refresh() {
    checkAnswers();
    const mode = host.mode();
    if (mode === "views") {
      if (opened && !reachable(opened)) {
        const fallback = intake.hidden ? "details" : "permission";
        opened = reachable(fallback) ? fallback : undefined;
      }
    }
    bar.hidden = main.dataset.home === "true" || mode === "protection" || mode === "ineligible" ||
      (intake.hidden && !sites.childElementCount && !photos.childElementCount) || !steps.some((_, i) => available(i));
    if (!bar.hidden) {
      if (opened) visited.add(opened);
      else visited.add(host.connected() ? "compose" : "setup");
      back.disabled = adjacent(-1) < 0;
      next.disabled = adjacent(1) < 0;
      steps.forEach(([name, label], i) => {
        const option = jump.options[i];
        option.disabled = !available(i);
        // The browser marks the current option. Words avoid a second check mark.
        const here = position() === i;
        const text = label + (completed(name) ? " · Done" : visited.has(name) ? " · Visited" : "");
        if (here) option.setAttribute?.("aria-current", "step");
        else option.removeAttribute?.("aria-current");
        if (option.text !== text) option.text = text;
      });
      jump.selectedIndex = opened === "details" ? -1 : position();
    }
    draw();
    host.drawn();
  }

  function remember(target: CaseView, replace: boolean) {
    const turn = crypto.randomUUID();
    entries.set(turn, target);
    const state = { deskView: "open", turn };
    if (replace) history.replaceState(state, "");
    else history.pushState(state, "");
  }
  function focusView(target: Exclude<CaseView, "chat">) {
    const selector = target === "details" ? "#case-board" : steps.find(([name]) => name === target)![2];
    const section = all(selector).find(node => !node.closest("[hidden]") && (!intake.hidden || !intake.contains(node)));
    const details = target === "setup" ? element<HTMLDetailsElement>("#setup") : section;
    if (details instanceof HTMLDetailsElement) details.open = true;
    const control = !section || target === "details" ? undefined :
      section.matches("input,select,textarea") ? section :
      Array.from(section.querySelectorAll<HTMLElement>("summary, input:enabled, select:enabled, textarea:enabled, button:enabled"))
        .find(node => !node.closest("[hidden]"));
    const focus = control ?? section ?? title;
    if (!control) focus.tabIndex = -1;
    heading.scrollIntoView({ block: "nearest" });
    focus.focus({ preventScroll: true });
    focus.scrollIntoView({ block: "nearest" });
  }
  function move(target: CaseView, replay = false): boolean {
    if (!reachable(target)) { refresh(); return false; }
    const before = view();
    const field = privateItems[target];
    if (field && !host.editItem(field)) { refresh(); return false; }
    if (!field) host.closeItem();
    opened = target === "chat" ? undefined : target;
    host.change(target);
    if (field) {
      const editor = element("#device-field");
      editor.focus({ preventScroll:true });
      editor.scrollIntoView({ block:"nearest" });
    } else if (opened) focusView(opened);
    else host.focusChat();
    if (!replay && target !== before && history.state?.deskView === "open") {
      remember(before, true);
      remember(target, false);
    }
    return true;
  }
  const moveTo = (index: number) => { if (index >= 0) move(asView(index)); };
  back.onclick = () => moveTo(adjacent(-1));
  next.onclick = () => moveTo(adjacent(1));
  jump.onchange = () => moveTo(jump.selectedIndex);
  leave.onclick = () => { move("chat"); };
  intake.addEventListener("device-closed", () => {
    if (opened && privateItems[opened]) move("chat");
  });

  // The browser can only focus an invalid field that is on screen.
  let locating = false;
  intake.addEventListener("invalid", event => {
    if (locating || host.mode() !== "views" || !(event.target instanceof Element)) return;
    const field = event.target;
    const index = steps.findIndex(([, , selector]) => field.matches(selector));
    if (index < 0) return;
    locating = true;
    setTimeout(() => { locating = false; });
    moveTo(index);
  }, true);
  // Registered after the investigation panel, so its result is already known.
  intake.addEventListener("submit", () => {
    if (!opened || host.mode() !== "views" || privateItems[opened]) return;
    if (intake.hidden) {
      move("chat");
      return;
    }
    const checked = (name: string) => !!intake.querySelector('[name="' + name + '"]:checked');
    const faceOnly = checked("face") && !checked("copy") &&
      !element<HTMLTextAreaElement>('#intake [name="addresses"]').value.trim() &&
      !!intake.querySelector('#lookup-options input[value="LIST"]:checked');
    if (!element("#clarify-type").hidden || (!checked("reason") && !faceOnly)) move("harm");
    else if (!element("#exclusion-editor").hidden) move("accounts");
    else if (!element("#account-review").hidden) move("clues");
  });
  for (const type of ["input", "change"]) intake.addEventListener(type, refresh);

  // A permission click can lock previous answers without redrawing the chat.
  const observer = new MutationObserver(refresh);
  observer.observe(edit, { attributes: true, attributeFilter: ["hidden"] });
  observer.observe(photos, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-phase"] });
  observer.observe(sites, { childList: true, subtree: true });
  observer.observe(problem, { childList: true });
  observer.observe(question, { childList: true });
  observer.observe(main, { attributes: true, attributeFilter: ["data-task"] });
  observer.observe(element("#investigation"), { subtree: true, attributes: true, attributeFilter: ["data-in-chat"] });
  observer.observe(element("#drafts"), { childList:true });
  return {
    refresh, view, completed,
    open: (target: CaseView) => move(target),
    /** Forget the opened view without redrawing. The caller redraws. */
    close() { opened = undefined; },
    restore(state: { turn?: string } | null) {
      const target = entries.get(state?.turn ?? "");
      if (!target) return false;
      move(target, true);
      return true;
    },
    reset() {
      opened = undefined;
      entries.clear();
      visited.clear();
      element<HTMLDetailsElement>("#steps-menu").open = false;
      answered.clear();
      bar.hidden = heading.hidden = true;
    },
  };
}

// Only point to controls which their owning panel made available. In
// particular, moving to a draft or a limit must never activate its button.
export function caseActions(open: (view: CaseView) => void) {
  const next = element<HTMLButtonElement>("#case-next");
  const access = element("#site-access");
  const photos = element("#photo-checks");
  const drafts = element("#drafts");
  const checks = element("#checks");
  function find() {
    if (!access.childElementCount) return;
    const candidates = [
      [checks, "button", "Review limits"],
      [drafts, "form", "Go to questions"],
      [drafts, ".approve-report:enabled", "View draft"],
      [drafts, "article[data-request]", "View delivery status"],
      [access, ".connect-site:enabled", "Review site choices"],
      [photos, 'label:not([hidden]) input[type="file"]:enabled', "Choose photos"],
      [drafts, ".prepare-report:enabled", "Review preparation"],
    ] as const;
    for (const [area, selector, label] of candidates) {
      if (area.hidden || (area === photos && !access.hasAttribute("data-photo-ready")) ||
          (selector === ".connect-site:enabled" && access.hasAttribute("data-single-site"))) continue;
      const node = area.querySelector<HTMLElement>(selector);
      const view: CaseView = area === access ? "permission" : area === photos ? "comparison" : "details";
      if (node && !node.closest("[hidden],details:not([open])")) return { node, label, view };
    }
  }
  function refresh() {
    const action = find();
    next.hidden = !action;
    if (action && next.textContent !== action.label) next.textContent = action.label;
  }
  next.onclick = () => {
    const action = find();
    if (!action || action.label !== next.textContent) return refresh();
    open(action.view);
    if (!action.node.isConnected) return;
    const target = action.node.closest<HTMLElement>("article,fieldset") ?? action.node;
    if (!target.matches("button,input,select")) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "center" });
  };
  const observer = new MutationObserver(refresh);
  for (const area of [access, photos, drafts, checks]) {
    observer.observe(area, { childList: true, subtree: true, attributes: true,
      attributeFilter: ["hidden", "disabled", "data-photo-ready", "data-single-site"] });
  }
  refresh();
}
