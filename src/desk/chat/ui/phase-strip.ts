import { element } from "./panel.ts";

// The strip describes the current task. A visit or a delivery attempt alone
// cannot complete a stage or confirm a receipt.
export function phaseStrip(completed: () => { start: boolean; access: boolean }) {
  const strip = element("#case-phases");
  const steps = Array.from(strip.querySelectorAll("li"));
  const drafts = element("#drafts");
  const sites = element("#site-access");
  const intake = element("#intake");
  const pause = element<HTMLButtonElement>("#quick-pause");
  const pauseControl = () => sites.querySelector<HTMLButtonElement>(".pause-investigation");
  pause.onclick = () => pauseControl()?.click();

  const main = element("main");
  const mainTaskIsReview = () => /^(?:change-|answer|matches)/.test(main.dataset.task ?? "");
  function stage() {
    if (!intake.hidden) {
      if (main.dataset.writing === "true") return element("#chat-form").hidden ? 0 : 1;
      return document.activeElement?.closest("#scope") ? 2 : 1;
    }
    if (sites.querySelector(".working") || pauseControl()) return 2;
    if (main.dataset.task==="delivery" && drafts.querySelector('[data-confirmed="true"]')) return 4;
    if (mainTaskIsReview()) return 3;
    if (!drafts.hidden) {
      if (drafts.querySelector(".approve-report")) return 3;
      if (drafts.querySelector('[data-confirmed="true"]')) return 4;
      if (drafts.querySelector("article[data-request], article[data-target], form")) return 3;
    }
    return 2;
  }
  function done() {
    const { start, access } = completed();
    const receipt = !drafts.hidden && !!drafts.querySelector('[data-confirmed="true"]');
    // Reviewing one report doesn't finish the stage while another still waits.
    const review = receipt && !drafts.querySelector(".approve-report, :scope > form, article[data-target]:not([data-request])");
    return [start, intake.hidden && !!sites.childElementCount, access, review, receipt];
  }
  function update() {
    pause.hidden = !pauseControl();
    if (strip.hidden) return;
    const current = stage();
    const complete = done();
    steps.forEach((step, i) => {
      if (i === current) step.setAttribute("aria-current", "step");
      else step.removeAttribute("aria-current");
      step.classList.toggle("done", complete[i]);
    });
  }
  const observer = new MutationObserver(update);
  for (const panel of [sites, drafts]) observer.observe(panel, {
    childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "data-confirmed"],
  });
  observer.observe(main, { attributes:true, attributeFilter:["data-task"] });
  intake.addEventListener("focusin", update);
  return update;
}
