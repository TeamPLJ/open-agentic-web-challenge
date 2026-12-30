import type { Prompt } from "./scoped-reply.ts";

// Bind a model choice, never parse the visitor’s words here.
export function proposedAnswer(task:Prompt, value:unknown, offered:readonly string[]) {
  if (typeof value!=="string" || !offered.includes(value) || task.buttonOnly?.includes(value)) return;
  const options=task.choices?.filter(([name])=>name===value);
  if (options?.length===1) return options[0][1];
}
