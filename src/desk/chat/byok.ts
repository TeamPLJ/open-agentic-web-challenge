import { bases, isLocal, isOtari, otariMode, type OtariMode, probeOnly, supportedEndpoint, validRecipient } from "../../runtime/router/model-profiles.ts";
import { localModels, sites } from "../../site-config.ts";
import { completionsUrl, type ModelFailure, type ProviderAddress } from "../../runtime/router/call-byok-model.ts";
import { connectRouter } from "./connect-router.ts";
import { createChatSession } from "./session.ts";
import type { ChatSession, RunAgent } from "./types.ts";

type Choice = Readonly<{
  provider: string;
  model: string;
  destination: string;
  recipient?: string;
  mode?: OtariMode;
  origin: ProviderAddress["origin"];
}>;

const reserved = new Set<string>(Object.values(sites).map(site => site.host));
// The release assembler checks that site-config exports an empty localModels.
export const developmentProviders = localModels.length > 0;
const publicBases = new Set<string>([bases.openai, bases.anthropic, bases.google, bases.otari, bases.eu]);

/** A base URL only. Never accept a desk, peer, MCP path, or query carrying credentials. */
export function deskDestination(provider: string, allowProbe = false): string | undefined {
  if (!developmentProviders && !publicBases.has(provider)) return;
  if (isLocal(provider)) return completionsUrl(provider);
  if (!/^https:\/\/[^/]/i.test(provider) || /[?#%\p{C}]/u.test(provider)) return;
  try {
    const destination = completionsUrl(provider);
    if (!destination || (!supportedEndpoint(destination) && !(allowProbe && isOtari(destination)))) return;
    const url = new URL(destination);
    const host = url.hostname.replace(/\.+$/, "");
    if (!host || reserved.has(host) || host === globalThis.location?.hostname ||
        /\/(mcp|chat\/completions)(\/|$)/i.test(new URL(provider).pathname)) return;
    return destination;
  } catch {
    return;
  }
}

/** Editing a form invalidates its preview. A save authorizes only the pair on that preview. */
export function createByokChat(runAgent: RunAgent) {
  let preview: Choice | undefined;
  let pending: Choice | undefined;
  let approved: Choice | undefined;
  let address: ProviderAddress | undefined;
  let failure: ModelFailure | undefined;
  const configureModel = connectRouter({ direct: provider => deskDestination(provider, true) !== undefined });
  const chat = createChatSession({
    runAgent, configureModel,
    modelAddress: route => approved && route.provider === approved.provider && route.model === approved.model
      ? address : undefined,
    // Keep the identity of one provider failure across redraws. A new
    // request gets a new notice even if the provider returns the same error.
    onModelFailure: result => { failure = Object.freeze({ ...result }); },
  });

  function invalidate() {
    preview = pending = approved = address = failure = undefined;
  }

  function review(provider: string, model: string, origin: Choice["origin"], entered = "", recipient?: string, mode?: OtariMode): Choice | undefined {
    invalidate();
    // Start a committed transition only after the visitor acts on a valid preview.
    chat.retire();
    preview=inspect(provider,model,origin,entered,recipient,mode);
    return preview;
  }

  function inspect(provider:string,model:string,origin:Choice["origin"],entered="",recipient?:string, mode?: OtariMode):Choice|undefined {
    const destination = deskDestination(provider, true);
    if (!destination || !model || !validRecipient(destination, model, recipient) || /[\s\p{C}]/u.test(model)) return;
    if (mode !== (isOtari(destination) ? otariMode(model) : undefined)) return;
    const token = entered.trim();
    if (token && [provider, destination, model, recipient ?? ""].some(value => value.includes(token))) return;
    return Object.freeze({ provider, model, origin, destination, ...(mode && { mode }), ...(recipient && { recipient }) });
  }

  async function save(choice: Choice | undefined, entered: string) {
    if (choice !== preview) return;
    const key = entered.trim();
    if (!choice || (!key && !isLocal(choice.provider)) || (key && (!/^[!-~]+$/.test(key) ||
        [choice.provider, choice.destination, choice.model, choice.recipient ?? ""].some(value => value.includes(key))))) {
      invalidate();
      const dropping = chat.saveKey("");
      chat.showState({ state: "SETUP" });
      return dropping;
    }
    await chat.saveSettings({ mode: isLocal(choice.provider) ? "LOCAL" : "BYOK", provider: choice.provider, model: choice.model }, key);
    if (preview !== choice) return;
    preview = undefined;
    if (chat.pendingChange()) pending = choice;
    else activate(choice);
  }

  function activate(choice: Choice) {
    const view = chat.view();
    if (!view.model?.ready || (isLocal(choice.provider) ? view.model.route !== "LOCAL" :
        view.model.route !== "BYOK" || !view.keyHeld)) return false;
    approved = choice;
    address = { ...(choice.mode && { otari: Object.freeze({ destination: choice.destination, model: choice.model, mode: choice.mode }) }),
      origin: choice.origin, recipient: choice.recipient, confirm: target => approved === choice && target === choice.destination };
    pending = undefined;
    return true;
  }

  function waiting() {
    return failure?.kind === "LIMIT" && !!failure.retryAt && failure.retryAt > Date.now();
  }

  function finish(choice: Choice) {
    if (approved !== choice || !failure) return;
    if (failure.kind === "REFUSED" || failure.kind === "DIRECT") {
      approved = address = undefined;
      chat.rejectKey();
    }
  }

  const session: ChatSession = {
    ...chat,
    clear() { invalidate(); chat.clear(); },
    pendingChange() {
      const change = chat.pendingChange();
      if (change && pending?.recipient) return { ...change, recipient: pending.recipient };
      if (!change || pending) return change;
      return { version: change.version, canConfirm: false };
    },
    async confirmChange(version) {
      const choice = pending;
      if (!choice || !await chat.confirmChange(version) || pending !== choice) return false;
      return activate(choice);
    },
    notePeerChange() { invalidate(); return chat.notePeerChange(); },
    saveSettings(settings) { invalidate(); return chat.saveSettings(settings); },
    saveKey(key) { invalidate(); return chat.saveKey(key); },
    view() {
      const view = chat.view();
      if (!approved && view.model?.ready) view.model = { route: "none", ready: false };
      if (approved) {
        view.caseAllowed = !probeOnly(approved.destination, approved.model);
        view.recipient = [approved.destination, approved.model, approved.recipient].filter(Boolean).join(" · ");
      }
      if (failure) view.modelFailure = failure;
      return view;
    },
    async askForLookup(messages, signal) {
      if (!approved || probeOnly(approved.destination, approved.model)) return { state: "SETUP", calls: 0 };
      if (waiting()) return { state: "STOP", calls: 0 };
      const current = approved;
      failure = undefined;
      const result = await chat.askForLookup(messages, signal);
      finish(current);
      return result;
    },
    async send(message, suggest, procedure, accepted, onStage) {
      if (waiting()) return false;
      const { model, keyHeld } = chat.view();
      if (!approved || probeOnly(approved.destination, approved.model) || !model?.ready ||
          (model.route !== "LOCAL" && (model.route !== "BYOK" || !keyHeld))) {
        chat.showState({ state: "SETUP" });
        return false;
      }
      const current = approved;
      failure = undefined;
      const taken = await chat.send(message, suggest, procedure, accepted, onStage);
      finish(current);
      return taken;
    },
  };
  // Connection checks have no access to the conversation, tools or investigation.
  async function testConnection(signal: AbortSignal) {
    if (!approved || signal.aborted || waiting()) return false;
    const current = approved;
    failure = undefined;
    const result = await chat.askForLookup([{ role: "user", content: "Reply with OK." }], signal);
    if (current !== approved || signal.aborted) return false;
    finish(current);
    return "reply" in result;
  }
  // The settings form has already obtained consent for this exact preview.
  // Never consume a replacement made by another save while configuration ran.
  async function saveAgreed(choice: Choice, entered: string, current: () => boolean) {
    if (!current() || preview !== choice) return false;
    await save(choice, entered);
    if (current() && pending === choice) {
      const change = session.pendingChange();
      if (change?.canConfirm) await session.confirmChange(change.version);
    }
    if (current() && approved === choice) return true;
    if (pending === choice || approved === choice) disconnect();
    return false;
  }
  function disconnect() { invalidate(); chat.retire(); }
  return { session, inspect, review, save, saveAgreed, disconnect, testConnection };
}

export type ByokChat = ReturnType<typeof createByokChat>;
