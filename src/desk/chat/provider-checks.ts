import { bases, isLocal, profile } from "../../runtime/router/model-profiles.ts";
import { localModels } from "../../site-config.ts";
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
  { name: "OpenAI · GPT-6 Luna", provider: bases.openai, model: "gpt-6-luna" },
];

// Editable settings examples are separate from the list with live browser verification.
export const candidates: readonly ProviderPreset[] = [
  ...verifiedPresets,
  { name: "OpenAI · GPT-5.4 mini", provider: bases.openai, model: "gpt-5.4-mini" },
  { name: "Google · Gemini", provider: bases.google, model: "gemini-3.8-flash" },
  { name: "Anthropic · Claude", provider: bases.anthropic, model: "claude-opus-5-6" },
  { name: "Mozilla Otari", provider: bases.otari, model: "alibaba/qwen3.8-flash" },
  { name: "Mozilla Otari · EU", provider: bases.eu, model: "alibaba/qwen3.8-flash" },
  { name: "OpenRouter", provider: bases.router, model: "openai/gpt-5.4-mini" },
  ...localModels.slice(0, 2).map((provider, i) => ({
    name: (i === 0 ? "Ollama" : "LM Studio") + " · Local", provider, model: "",
  })),
];
export function disclosure(base: string) {
  if (!base) return "";
  if (isLocal(base)) return "Local server. Enter an installed model ID. Leave the token blank unless your server requires it. Allow this desk’s origin in CORS. Check server logs and disable cloud forwarding before using case assistance.";
  let dest: string | undefined;
  try { dest = completionsUrl(base); } catch { return ""; }
  switch (dest && profile(dest)) {
    case "google": return "Google Gemini API. Check account, age, region and commercial use requirements. Check whether your plan permits human review of inputs. Never send personal, confidential or sensitive data.";
    case "openai": return "OpenAI API. Check your project’s Chat Completions permission, billing limit and data controls. Use a temporary key.";
    case "anthropic": return providerNote(base) + " Check your Anthropic commercial terms and retention settings.";
    case "router": return "OpenRouter forwards to the provider you specify. Enter its provider slug. Only that provider is requested, without fallback. Check both providers’ location and retention policies.";
    case "otari": case "eu": return "Mozilla Otari can forward requests to other providers. Processing locations and retention vary. Only the fixed connection test is available. No conversation or case data can be sent.";
    default: return providerNote(base) || "Custom service. Confirm who operates it, where it forwards requests and how long it keeps them. Do not enable case assistance unless you trust every recipient.";
  }
}
