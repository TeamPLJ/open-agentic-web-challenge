import { element, type Panel } from "./panel.ts";

const CLEARED = "Cleared from this tab. Copies held by your model provider are not deleted.";

export function clearTab(session: Parameters<Panel>[0], redraw: () => void) {
  session.clear();
  // Form resets also dispose the investigation, site connections and restore view.
  document.querySelectorAll("form").forEach(form => form.reset());
  redraw();
}

/** Clears the tab on withdrawal, at the end of a session, and when going back restores the page. */
export const lifecycle: Panel = (session, redraw) => {
  const status = element("#clear-status");

  function clear(): void {
    clearTab(session, redraw);
    status.textContent = CLEARED;
  }

  // Only the explicit end action clears a tab. The two withdrawal entry
  // points first open a reversible decision in the view.
  element("#end-session").addEventListener("click", clear);
  window.addEventListener("pagehide", clear, { capture: true });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) clear();
  });

  return (view) => {
    // Once something is held again, the line is no longer true.
    if (view.replies.length || view.error || view.report || view.model || view.keyHeld) status.textContent = "";
  };
};
