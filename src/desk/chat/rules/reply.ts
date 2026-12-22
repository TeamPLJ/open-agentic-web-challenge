import type { ChatRule } from "../types.ts";
import { STOP } from "./stop.ts";

export const replyRule: ChatRule = (fields) => (fields["reply"] !== undefined ? STOP() : undefined);
