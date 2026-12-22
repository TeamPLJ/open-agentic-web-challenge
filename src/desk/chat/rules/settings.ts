import type { ChatRule } from "../types.ts";
import { STOP } from "./stop.ts";

/** Ticket 03 checks the settings. Until then they stop. */
export const settingsRule: ChatRule = (fields) => (fields["settings"] !== undefined ? STOP() : undefined);
