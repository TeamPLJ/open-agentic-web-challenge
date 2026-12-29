import { element } from "./panel.ts";

// The intake now shows several steps together. Navigation only moves focus
// within an available screen. It must never submit or reinstate an old grant.
const steps = [
  ["setup", "Model setup", "#model-settings"],
  ["compose", "First reply", "#consultation"],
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

export function caseTravel(main: HTMLElement) {
  const bar = element("#case-travel");
  const back = element<HTMLButtonElement>("#step-back");
  const next = element<HTMLButtonElement>("#step-forward");
  const jump = element<HTMLSelectElement>("#case-jump");
  const intake = element("#intake");
  const sites = element("#site-access");
  const photos = element("#photo-checks");
  const edit = element<HTMLButtonElement>("#edit-intake");
  const entries = new Map<string, number>();
  const visited = new Set<number>();
  let current = -1;
  for (const [name, label] of steps) jump.add(new Option(label, name));

  function available(index: number) {
    if (index < 0 || index >= steps.length || main.dataset.home === "true") return false;
    const name = steps[index][0];
    if (name === "setup") return !element("#model-settings").hidden;
    if (name === "compose") return !element("#consultation").hidden && !element("#chat-form").hidden;
    if (!intake.hidden) {
      if (main.dataset.writing === "true") return false;
      return element("#eligibility-help").hidden || name === "eligibility" || name === "region";
    }
    if (name === "permission") return !!sites.childElementCount;
    if (name === "comparison") return !!photos.childElementCount;
    if (name === "accounts" && !element("#case-exclusions").hidden) return true;
    // Let "Back to answers" handle the pre-connection transition explicitly.
    return !edit.hidden;
  }
  function adjacent(delta: number) {
    for (let i = current + delta; i >= 0 && i < steps.length; i += delta) {
      if (available(i)) return i;
    }
    return -1;
  }
  function refresh() {
    bar.hidden = main.dataset.home === "true" ||
      (intake.hidden && !sites.childElementCount && !photos.childElementCount);
    if (bar.hidden) return;
    if (!available(current)) current = steps.findIndex((_, i) => available(i));
    if (current < 0) { bar.hidden = true; return; }
    visited.add(current);
    back.disabled = adjacent(-1) < 0;
    next.disabled = adjacent(1) < 0;
    jump.selectedIndex = current;
    steps.forEach(([, label], i) => {
      const option = jump.options[i];
      option.disabled = !available(i);
      const title = (visited.has(i) ? "✓ " : "") + label;
      if (option.text !== title) option.text = title;
    });
  }
  function remember(index: number, replace: boolean) {
    const turn = crypto.randomUUID();
    entries.set(turn, index);
    const state = { deskView: "open", turn };
    if (replace) history.replaceState(state, "");
    else history.pushState(state, "");
  }
  function move(index: number, replay = false) {
    if (bar.hidden || !available(index)) return refresh();
    const [name, , selector] = steps[index];
    const before = current;
    if (intake.hidden && index >= 2 && index < 9 &&
        !(name === "accounts" && !element("#case-exclusions").hidden)) {
      // Keep a changed comparison choice or a selected file until the
      // visitor explicitly uses Back to answers. History only moves focus.
      if (replay || photos.querySelector('[data-phase="skipped"]') ||
          sites.querySelector('input[type=checkbox]:not(:checked)') || Array.from(photos.querySelectorAll<HTMLInputElement>('input[type="file"]')).some(input => input.files?.length)) {
        edit.focus();
        return refresh();
      }
      edit.click();
      if (intake.hidden) return refresh();
    }
    if ((name === "clues" || name === "harm") && element("#clues").hidden) element("#edit-clues").click();
    const section = Array.from(main.querySelectorAll<HTMLElement>(selector))
      .find(node => !node.closest("[hidden]") && (!intake.hidden || !intake.contains(node)));
    if (!section) return refresh();
    const details = section.id === "model-settings" ? element<HTMLDetailsElement>("#setup") : section;
    if (details instanceof HTMLDetailsElement) details.open = true;
    const focus = section.matches("input,select,textarea") ? section :
      Array.from(section.querySelectorAll<HTMLElement>("summary, input:enabled, select:enabled, textarea:enabled, button:enabled"))
        .find(node => !node.closest("[hidden]"));
    if (!focus) section.tabIndex = -1;
    (focus ?? section).focus({ preventScroll: true });
    (focus ?? section).scrollIntoView({ block: "center" });
    current = index;
    refresh();
    if (!replay && current !== before && history.state?.deskView === "open") {
      remember(before, true);
      remember(current, false);
    }
  }
  back.onclick = () => move(adjacent(-1));
  next.onclick = () => move(adjacent(1));
  jump.onchange = () => move(jump.selectedIndex);
  main.addEventListener("focusin", event => {
    if (!(event.target instanceof Element)) return;
    const target = event.target;
    const index = steps.findIndex(([, , selector]) => !!target.closest(selector));
    if (available(index)) { current = index; refresh(); }
  });
  // A permission click can lock previous answers without redrawing the chat.
  const observer = new MutationObserver(refresh);
  observer.observe(edit, { attributes: true, attributeFilter: ["hidden"] });
  observer.observe(photos, { childList: true });
  observer.observe(sites, { childList: true });
  return {
    refresh,
    restore(state: { turn?: string } | null) {
      const index = entries.get(state?.turn ?? "");
      if (index === undefined) return false;
      move(index, true);
      return true;
    },
    reset() {
      current = -1;
      entries.clear();
      visited.clear();
      bar.hidden = true;
    },
  };
}

// Only point to controls which their owning panel made available. In
// particular, moving to a draft or a limit must never activate its button.
export function caseActions() {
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
      [access, ".allow-model:enabled", "Review model access"],
      [drafts, ".prepare-report:enabled", "Review preparation"],
    ] as const;
    for (const [area, selector, label] of candidates) {
      if (area.hidden || (area === photos && !access.hasAttribute("data-photo-ready")) ||
          (selector === ".connect-site:enabled" && access.hasAttribute("data-single-site"))) continue;
      const node = area.querySelector<HTMLElement>(selector);
      if (node && !node.closest("[hidden],details:not([open])")) return { node, label };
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
