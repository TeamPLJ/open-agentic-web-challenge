import { bases, profile, otariMode, otariFixedModel } from "../../runtime/router/model-profiles.ts";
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
  if (/(^|\.)otari\.ai$/.test(hostname)) return "Use the listed Otari region and select provider routing before sending case data.";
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
  { name: "Google · Gemini", provider: bases.google, model: "gemini-helium" },
  { name: "Anthropic · Claude", provider: bases.anthropic, model: "claude-haiku-5-5" },
  { name: "Mozilla Otari", provider: bases.otari, model: otariFixedModel },
  { name: "Mozilla Otari · EU", provider: bases.eu, model: otariFixedModel },
  { name: "OpenRouter", provider: bases.router, model: "openai/gpt-5.4-mini" },
  ...localModels.slice(0, 2).map((provider, i) => ({
    name: (i === 0 ? "Ollama" : "LM Studio") + " · Local", provider, model: "",
  })),
];
type Policy = { main:string; detail:string; sources:[string,string][] };
export const policyDate = "2026-12-31";
// Select the notice by the normalized request destination, never the menu label.
export function providerPolicy(destination:string, recipient?:string, model = ""):Policy {
  switch (profile(destination)) {
    case "openai": return {
      main:"OpenAI API. Inputs and replies are excluded from training by default. Abuse logs may contain them for up to 30 days. Authorized staff or contractors may review stored content for limited purposes.",
      detail:"Data sharing is opt-in. Legal obligations or safety requirements can extend retention. Modified abuse monitoring and zero retention require approval. Employees may handle support, abuse and legal issues. Contractors may review abuse. Check project access and data controls.",
      sources:[["OpenAI · Data controls","https://developers.openai.com/api/docs/guides/your-data/"],["Enterprise privacy at OpenAI","https://openai.com/enterprise-privacy/"]],
    };
    case "google": return {
      main:"Google Gemini API. Developers aged 18+ in supported regions, for work or business only. No consumer use or services for minors. Unpaid inputs and outputs may improve products and models and undergo human review. Never send personal, sensitive or confidential information. Paid content is excluded from product improvement. Abuse monitoring retains prompts, context and output for 55 days. Flagged content may be reviewed by staff. Your billing status is unverified.",
      detail:"A paid API project needs active Cloud Billing. Clients in the EEA, UK or Switzerland require Paid Services. Paid data terms apply there even to free quota. Abuse monitoring can support enforcement models. Verify eligibility, region and your project before use.",
      sources:[["Gemini API Additional Terms of Service","https://ai.google.dev/gemini-api/terms"],["Google · Abuse monitoring","https://ai.google.dev/gemini-api/docs/usage-policies"]],
    };
    case "anthropic": return {
      main:"Anthropic API. Commercial terms exclude customer content from model training. Inputs and replies are normally deleted within 30 days. Safety review and longer retention can apply. Human access for this account is unverified.",
      detail:"Contract and feature exceptions apply. Covered models require some retention and review. For policy flags, content can be kept up to 2 years and safety scores up to 7 years. Legal holds may last longer. Verify your commercial terms and direct browser access.",
      sources:[["Anthropic · Commercial Terms of Service","https://www.anthropic.com/legal/commercial-terms"],["How long do you store my organization’s data?","https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data"]],
    };
    case "router": return {
      main:"OpenRouter relays messages to "+(recipient || "one provider you must specify")+". No fallback. OpenRouter records request metadata. Content logging and product improvement are opt-in. Safety checks may lead to retention and human review. Upstream training, retention period, human access and location are unverified.",
      detail:"Use one provider slug and a publisher/model ID. Check both parties’ policies. Private logs can be visible to organization admins. Safety Retention endpoints and suspected child sexual abuse material can trigger preservation, review or reporting. Log duration is unverified.",
      sources:[["OpenRouter · Data Collection","https://openrouter.ai/docs/guides/privacy/data-collection"],["OpenRouter · Provider Routing","https://openrouter.ai/docs/guides/routing/provider-selection"]],
    };
    case "otari": case "eu": return {
      main:"Mozilla Otari"+(profile(destination)==="eu"?" EU":" default")+" · "+
        (otariMode(model)==="fixed" ? "Requested provider: "+model.split(":")[0]+". Desk will not retry with another provider." :
         otariMode(model)==="auto" ? "Otari selects a provider. Different companies may receive successive requests, even for the same model." :
         "Connection test only. Only “Reply with OK.” can be sent. No chat or case data.")+
        " Request metadata may be logged. Further processing, location, training, retention and human review are unverified.",
      detail:"The gateway can route to another company. Its notice distinguishes request metadata from content handled by the upstream provider. An EU address alone cannot establish every processing location.",
      sources:[["Mozilla AI Otari Privacy Notice","https://otari.ai/privacy"]],
    };
    default: {
      const index=localModels.findIndex(base=>completionsUrl(base)===destination);
      return {
        main:(index===0?"Ollama local address. ":index===1?"LM Studio local address. ":"Custom server. ")+
          "Operator, forwarding, final recipient, training or improvement, log purpose and duration, location and human review are unverified.",
        detail:index>=0?"Enter an installed model ID. Check server logs, cloud forwarding and browser access (CORS). Use a token only if required.":"Check the operator’s policy and every forwarding destination. Desk has no verified source for this server.",
        sources:index===0?[["Ollama · Local FAQ","https://docs.ollama.com/faq"]]:index===1?[["LM Studio as a Local LLM API Server","https://lmstudio.ai/docs/developer/core/server"]]:[],
      };
    }
  }
}

export const dataScope="Chat sends each whole message, including sensitive details you type. For this case your AI may automatically reuse original requests it selects for review and follow-up. It may receive topics, the current step, its question about the current post, sites, comparison method, available actions, counts, hold and receipt status, public handles, profile excerpts, post IDs, excerpts including names, candidate states and grouping labels. Photos, device comparison values and separate private answers stay off the model route.";
