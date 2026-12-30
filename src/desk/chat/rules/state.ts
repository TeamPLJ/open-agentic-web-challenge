import type { ChatRule } from "./contract.ts";
import { STOP } from "./stop.ts";

const WITH_CODE = ["REJECTED", "VERIFY_ACCOUNT", "RETRY_CHECK"];

/** A state is shown, known or not. It never goes on to sending. */
export const stateRule: ChatRule = ({ public: isPublic, state, code }) => {
  if (state === undefined) return undefined;
  if (isPublic !== true || typeof state !== "string") return STOP();
  return WITH_CODE.includes(state) && typeof code === "string" ? { display: state, code } : { display: state };
};
