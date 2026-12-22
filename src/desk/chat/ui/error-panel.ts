import { element, type Panel } from "./panel.ts";

export const errorPanel: Panel = () => {
  const alert = element('[data-testid="chat-error"]');
  return (view) => {
    const { text: reason = "", code } = view.error ?? {};
    const text = code ? `${reason} Code: ${code}` : reason;
    if (alert.textContent !== text) alert.textContent = text;
  };
};
