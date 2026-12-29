import type { DeskNetwork } from "../../executor/desk-network.ts";
import type { ChatSession, ChatView } from "../types.ts";

/** One part of the screen. `redraw` draws every part again from the session's view. */
export type Panel = (session: ChatSession, redraw: () => void, network?: DeskNetwork) => (view: ChatView) => void;

export function element<T extends Element = HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing element ${selector}`);
  return found;
}

export function caseReady(view: ChatView) {
  return !!view.model?.ready && view.caseAllowed !== false && (view.keyHeld || view.model.route === "LOCAL");
}
