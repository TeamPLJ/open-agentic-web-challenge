import type { ChatSession, ChatView } from "../types.ts";

/** One part of the screen. `redraw` draws every part again from the session's view. */
export type Panel = (session: ChatSession, redraw: () => void) => (view: ChatView) => void;

export function element<T extends Element = HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing element ${selector}`);
  return found;
}
