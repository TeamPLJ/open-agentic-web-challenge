import { localModels } from "../../site-config.ts";

export const bases = {
  openai: "https://api.openai.com/v1",
  google: "https://generativelanguage.googleapis.com/v1beta/openai",
  anthropic: "https://api.anthropic.com/v1",
  otari: "https://api.otari.ai/api/v1",
  eu: "https://eu.api.otari.ai/api/v1",
  router: "https://openrouter.ai/api/v1",
} as const;

export const isLocal = (provider: string) => localModels.includes(provider);
export const otariFixedModel = "deepinfra:deepseek-ai/DeepSeek-V4-Flash-0731";
export const otariAutoModel = "alibaba/qwen3-32b";
export function profile(destination: string) {
  return Object.entries(bases).find(([, base]) => destination === base + "/chat/completions")?.[0];
}

export const isOtari = (destination: string) => destination === bases.otari + "/chat/completions" ||
  destination === bases.eu + "/chat/completions";

export type OtariMode = "fixed" | "auto";
export function otariMode(model: string): OtariMode | undefined {
  if (/^[a-z0-9][\w.-]*:\w[\w.@+-]*(?:[/:]\w[\w.@+-]*)*$/.test(model)) return "fixed";
  if (/^\w[\w.-]*(?:\/\w[\w.@+-]*)+$/.test(model)) return "auto";
}

export const probeOnly = (destination: string, model = "") => isOtari(destination) && !otariMode(model);

// Only exact API endpoints receive provider-specific options. In particular,
// an unrecognized path on a known relay must not skip recipient checks.
export const router = bases.router + "/chat/completions";
export const anthropic = bases.anthropic + "/chat/completions";

export function supportedEndpoint(destination: string) {
  const url = new URL(destination);
  const host = url.hostname;
  if (host.endsWith(".") || (url.protocol === "https:" &&
      /^(?:localhost|.*\.localhost|.*\.local|\[.*\]|[\d.]+)$/i.test(host))) return false;
  if (/(^|\.)openrouter\.ai$/.test(host)) return destination === router;
  if (/(^|\.)anthropic\.com$/.test(host)) return destination === anthropic;
  // No general-guidance-only mode in this Desk. Do not silently send case
  // messages to an intermediary without a way to name the upstream provider.
  return !/(^|\.)otari\.ai$/.test(host);
}

export function validRecipient(destination: string, model: string, recipient?: string) {
  if (destination !== router) return !recipient;
  return !!recipient && /^[a-zA-Z0-9][\w.-]*(?:\/[\w.-]+)?$/.test(recipient) &&
    /^[\w.-]+\/[\w.-]+$/.test(model) && !/^openrouter\//i.test(model);
}
