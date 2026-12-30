const STOP_TEXT: Record<string, string> = {
  SETUP: "Set up a model to continue.",
  RESET: "Model settings changed. Set up and consent again.",
  STOP: "Stopped.",
  INVALID: "That response could not be used.",
  DELEGATION_DENIED: "The desk was not allowed to pass this request to Planner. No site was contacted.",
  INTAKE_FAILED: "I couldn’t interpret the AI’s answer. No site was contacted for this message. Check your text and try again.",
  PLANNER_FAILED: "I couldn’t finish planning. No site was contacted for this message. Check your text and try again.",
  OVER_BUDGET: "Run limit reached.",
  CYCLE: "Stopped: the agents would have looped.",
  REPLAN: "Nothing found. Try another clue.",
  REJECTED: "The site rejected the request.",
  VERIFY_ACCOUNT: "Check which account is signed in.",
  RETRY_CHECK: "Status check failed. You can try again.",
};

/** English text for a stop code. An unknown code reads as stopped. */
export function stopText(display: string): string {
  return (Object.hasOwn(STOP_TEXT, display) && STOP_TEXT[display]) || "Stopped.";
}
