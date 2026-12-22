import type { ChatRule } from "../types.ts";
import { STOP } from "./stop.ts";

/** Ticket 02 shows the state. Until then it stops; a state never goes on to sending. */
export const stateRule: ChatRule = (fields) => (fields["state"] !== undefined ? STOP() : undefined);
