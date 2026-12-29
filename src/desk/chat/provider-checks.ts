/** What the screen can tell about a provider address before any call is made. */

import { completionsUrl } from "../../runtime/router/call-byok-model.ts";

/**
 * Whether a key may be sent to `provider` from the browser: HTTPS, or HTTP on this machine.
 * It does not show that the provider allows the call (CORS); only a call does.
 */
export function canCallDirectly(provider: string): boolean {
  try {
    return completionsUrl(provider) !== undefined;
  } catch {
    return false;
  }
}

/** What to tell the visitor about a provider that needs browser access allowed, or "". */
export function providerNote(provider: string): string {
  const address = provider.trim();
  const url = address.includes("://") ? address : `https://${address}`;
  if (!URL.canParse(url)) return "";
  const hostname = new URL(url).hostname.replace(/\.+$/, "");
  if (/(^|\.)otari\.ai$/.test(hostname)) return "Otari does not support a fixed recipient here. Choose a direct provider for this case.";
  if (/(^|\.)openrouter\.ai$/.test(hostname)) return "Use https://openrouter.ai/api/v1 with a publisher/model ID and one provider slug. OpenRouter and that provider can receive messages. Fallbacks are disabled.";
  if (hostname !== "anthropic.com" && !hostname.endsWith(".anthropic.com")) return "";
  return "Use https://api.anthropic.com/v1. Desk requests direct browser access for Anthropic. Your organization's settings may block it.";
}

/** Add a pair only after a real browser call and reply have been verified. */
export type ProviderPreset = Readonly<{ name: string; provider: string; model: string }>;
export const verifiedPresets: readonly ProviderPreset[] = [
  // Local Chrome + live Chat Completions, 2026-12-28 (17e49e6, b7c970a).
  { name: "OpenAI · GPT-6 Luna", provider: "https://api.openai.com/v1", model: "gpt-6-luna" },
];
