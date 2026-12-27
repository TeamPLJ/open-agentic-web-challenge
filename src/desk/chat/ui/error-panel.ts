import { element, type Panel } from "./panel.ts";

const modelHints = {
  SETTINGS: "Check the destination, model and key. Keep the key out of messages.",
  REFUSED: "The provider refused access. Check the key and model permissions.",
  DIRECT: "A direct request failed. Browser access (CORS), a redirect or the network may be involved.",
  LIMIT: "The provider returned 429. Check its rate and usage limits before trying again.",
  PROVIDER: "The provider returned an error. Check its service status.",
  RESPONSE: "The provider did not return a usable chat completion.",
};

export const errorPanel: Panel = () => {
  const alert = element('[data-testid="chat-error"]');
  return (view) => {
    const { text: reason = "", code } = view.error ?? {};
    const failure = view.modelFailure;
    const text = failure ? `${reason} ${modelHints[failure.kind]}` : code ? `${reason} Code: ${code}` : reason;
    if (alert.textContent !== text) alert.textContent = text;
  };
};
