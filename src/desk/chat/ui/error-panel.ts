import { element, type Panel } from "./panel.ts";

export const modelHints = {
  INCOMPLETE: "The provider cut the answer short. No partial answer was used.",
  FILTERED: "The provider declined this request. No answer was used.",
  TIMEOUT: "The reply timed out after 60 seconds. Check the provider before trying again.",
  SETTINGS: "Check the destination, model and key. Keep the key out of messages.",
  REFUSED: "Your provider refused access. Check model permissions and enter your key again.",
  DIRECT: "A direct request failed. Browser access (CORS), a redirect or the network may be involved.",
  LIMIT: "Your provider reached a usage limit (429). Wait for the limit to reset, then try again with the same settings.",
  PROVIDER: "Your provider couldn’t complete this request. Try again later with the same settings.",
  RESPONSE: "The provider did not return a usable chat completion.",
};

export const errorPanel: Panel = () => {
  const alert = element('[data-testid="chat-error"]');
  return (view) => {
    const { text: reason = "", code } = view.error ?? {};
    const failure = view.modelFailure;
    const retry = failure?.retryAt && failure.retryAt > Date.now()
      ? " Try again after " + new Date(failure.retryAt).toLocaleString() + "." : "";
    const hint = reason === "Stopped." ? "I couldn’t complete this step. Check your message and model settings before trying again." : reason;
    const text = failure ? modelHints[failure.kind] + retry : code ? `${hint} Code: ${code}` : hint;
    if (alert.textContent !== text) alert.textContent = text;
  };
};
