import type { ModelFailure } from "../../../runtime/router/call-byok-model.ts";
import { element, type Panel } from "./panel.ts";

export const modelHints = {
  INCOMPLETE: "The provider cut the answer short. No partial answer was used.",
  FILTERED: "The provider declined this request. No answer was used.",
  TIMEOUT: "The AI reply timed out after 60 seconds. The provider may still charge for the request.",
  SETTINGS: "Check the destination, model and key. Keep the key out of messages.",
  REFUSED: "Your provider refused access. Check model permissions and enter your key again.",
  DIRECT: "The browser couldn’t read a response from your AI provider. Check that your key is still valid, your connection is working and your provider allows browser access. The request may have reached the provider.",
  LIMIT: "Your provider reached a usage limit (429). Wait for the limit to reset, then try again with the same settings.",
  PROVIDER: "Your provider couldn’t complete this request. Try again later with the same settings.",
  TOOL: "Your AI requested an unavailable action. That action was blocked.",
  RESPONSE: "Your AI provider replied, but the answer was in an unexpected format. No answer was used.",
};

// Only the specific error shown on the failed chat turn is claimed.
// Connection tests, lookups, and later failures retain their own notices.
const explained = new WeakSet<ModelFailure>();
export function shownInChat(failure: ModelFailure) {
  return explained.has(failure);
}

function providerNotice(failure: ModelFailure) {
  const retry = failure.retryAt && failure.retryAt > Date.now()
    ? " Try again after " + new Date(failure.retryAt).toLocaleString("en-US") + "." : "";
  return modelHints[failure.kind] + retry;
}

export function explainInChat(failure: ModelFailure) {
  explained.add(failure);
  return providerNotice(failure);
}

export const errorPanel: Panel = () => {
  const alert = element('[data-testid="chat-error"]');
  return (view) => {
    const { text: reason = "", code } = view.error ?? {};
    const failure = view.modelFailure;
    // The failed message owns these recoverable notices and its actions.
    const inline = view.error?.inChat || view.error?.display === "INTAKE_FAILED" || view.error?.display === "PLANNER_FAILED";
    const hint = reason === "Stopped." ? "I couldn’t complete this step. Check your message and model settings before trying again." : reason;
    const explainedHere = failure && (view.error?.display === "STOP" || view.error?.display === "SETUP");
    const text = failure && !shownInChat(failure) ? providerNotice(failure) :
      code ? `${hint} Code: ${code}` : inline || explainedHere ? "" : hint;
    if (alert.textContent !== text) alert.textContent = text;
  };
};
