import { element, type Panel } from "./panel.ts";

export const errorPanel: Panel = () => {
  const alert = element('[data-testid="chat-error"]');
  return (view) => {
    const text = view.error?.text ?? "";
    if (alert.textContent !== text) alert.textContent = text;
  };
};
