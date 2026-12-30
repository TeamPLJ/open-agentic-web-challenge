import type { ChatRule } from "./contract.ts";
import { STOP } from "./stop.ts";

export const replyRule: ChatRule = ({ public: isPublic, reply }) => {
  if (reply === undefined) return undefined;
  return isPublic === true && typeof reply === "string" && reply.trim() ? { display: reply } : STOP();
};
