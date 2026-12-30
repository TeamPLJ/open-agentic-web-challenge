import type { ChatRule } from "./contract.ts";
import { STOP } from "./stop.ts";

/** The last rule: whatever no other rule took is sent to Intake, or stops. */
export const sendRule: ChatRule = ({ public: isPublic, start, message }) => {
  if (isPublic !== true || start !== true || typeof message !== "string" || !message.trim()) return STOP();
  return { agent: "Intake", message: message.trim() };
};
