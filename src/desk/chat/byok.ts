import { isLocal, probeOnly, supportedEndpoint, validRecipient } from "../../runtime/router/model-profiles.ts";
import { sites } from "../../site-config.ts";
import { completionsUrl, type ModelFailure, type ProviderAddress } from "../../runtime/router/call-byok-model.ts";
import { connectRouter } from "./connect-router.ts";
import { createChatSession } from "./session.ts";
import type { ChatSession, RunAgent } from "./types.ts";

type Choice = Readonly<{
  provider: string;
  model: string;
  destination: string;
  recipient?: string;
  origin: ProviderAddress["origin"];
}>;

const reserved = new Set<string>(Object.values(sites).map(site => site.host));

/** A base URL only. Never accept a desk, peer, MCP path, or query carrying credentials. */
export function deskDestination(provider: string, allowProbe = false): string | undefined {
  if (isLocal(provider)) return completionsUrl(provider);
  if (!/^https:\/\/[^/]/i.test(provider) || /[?#%\p{C}]/u.test(provider)) return;
  try {
    const destination = completionsUrl(provider);
    if (!destination || (!supportedEndpoint(destination) && !(allowProbe && probeOnly(destination)))) return;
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
    onModelFailure: result => { failure = result; },
  });

  function invalidate() {
    preview = pending = approved = address = failure = undefined;
  }

  function review(provider: string, model: string, origin: Choice["origin"], entered = "", recipient?: string): Choice | undefined {
    invalidate();
    // Editing an already saved route immediately retires its key and requests.
    chat.retire();
    const destination = deskDestination(provider, true);
    if (!destination || !model || !validRecipient(destination, model, recipient) || /[\s\p{C}]/u.test(model)) return;
    const token = entered.trim();
    if (token && [provider, destination, model, recipient ?? ""].some(value => value.includes(token))) return;
    preview = Object.freeze({ provider, model, origin, destination, ...(recipient && { recipient }) });
    return preview;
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
    address = { origin: choice.origin, recipient: choice.recipient, confirm: target => approved === choice && target === choice.destination };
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
      if (failure.kind === "REFUSED") chat.rejectKey();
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
        view.caseAllowed = !probeOnly(approved.destination);
        view.recipient = [approved.destination, approved.model, approved.recipient].filter(Boolean).join(" · ");
      }
      if (failure) view.modelFailure = { ...failure };
      return view;
    },
    async askForLookup(messages, signal) {
      if (!approved || probeOnly(approved.destination)) return { state: "SETUP", calls: 0 };
      if (waiting()) return { state: "STOP", calls: 0 };
      const current = approved;
      failure = undefined;
      const result = await chat.askForLookup(messages, signal);
      finish(current);
      return result;
    },
    async send(message, suggest) {
      if (waiting()) return false;
      const { model, keyHeld } = chat.view();
      if (!approved || probeOnly(approved.destination) || !model?.ready ||
          (model.route !== "LOCAL" && (model.route !== "BYOK" || !keyHeld))) {
        chat.showState({ state: "SETUP" });
        return false;
      }
      const current = approved;
      failure = undefined;
      const taken = await chat.send(message, suggest);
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
  return { session, review, save, testConnection };
}

export type ByokChat = ReturnType<typeof createByokChat>;
