import { element, type Panel } from "./panel.ts";

const CLEARED = "Cleared from this tab. Copies held by your model provider are not deleted.";

/** Clears the tab on withdrawal, at the end of a session, and when going back restores the page. */
export const lifecycle: Panel = (session, redraw) => {
  const status = element("#clear-status");

  function clear(): void {
    session.clear();
    // What was typed is not in the view; each panel also hears the reset.
    document.querySelectorAll("form").forEach((form) => form.reset());
    redraw();
    status.textContent = CLEARED;
  }

  for (const id of ["#withdraw", "#end-session"]) element(id).addEventListener("click", clear);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) clear();
  });

  return (view) => {
    // Once something is held again, the line is no longer true.
    if (view.replies.length || view.error || view.report || view.model || view.keyHeld) status.textContent = "";
  };
};
