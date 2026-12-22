import type { ChatRule } from "../types.ts";
import { STOP } from "./stop.ts";

/** Ticket 04 shows the report. Until then a public report stops. */
export const reportRule: ChatRule = (fields) =>
  fields["public"] === true && fields["report"] !== undefined ? STOP() : undefined;
