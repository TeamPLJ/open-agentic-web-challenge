import { isPlainRecord, type HarmType } from "../../eligibility/check-eligibility.ts";
import { chatLink, suggestedTypes } from "../suggestions.ts";
import { handleChat } from "../handle-chat.ts";
import type { ChatStore, ChatTopic } from "../types.ts";
import { modelCaller } from "./call-model.ts";
import { showCallFailure, showState } from "./show-state.ts";

/** Puts a stop up and says the message was not taken. */
function refuse(store: ChatStore, result: { state: unknown; code?: unknown }): false {
  showState(store, result);
  return false;
}

/** The latest successful topic classification and site mentions. Discard all
 * raw text, including model prose, handles, link paths and query parameters. */
function followUp(previous: readonly ChatTopic[], message: string, types?: HarmType[]): ChatTopic[] {
  const topics = new Set<ChatTopic>(types?.map(t => t === "NCII" ? "INTIMATE" : t) ??
    previous.filter(t => t === "SYNTHETIC" || t === "IMPERSONATION" || t === "INTIMATE"));
  const sites = new Set<ChatTopic>();
  for (const word of message.split(/\s+/)) {
    if (word.includes("://")) {
      const address = chatLink(word);
      if ("clue" in address) {
        sites.add(address.site === "SOCIAL" ? "Weave" : "Frame");
        sites.add("post link");
      }
    } else {
      if (/\bWeave\b|위브/i.test(word)) sites.add("Weave");
      if (/\bFrame\b|프레임/i.test(word)) sites.add("Frame");
    }
  }
  if (!sites.size) for (const t of previous) {
    if (t === "Weave" || t === "Frame" || t === "post link") sites.add(t);
  }
  return [...topics, ...sites];
}

export async function send(store: ChatStore, message: string, suggest?: (types: HarmType[]) => void): Promise<boolean> {
  store.view.error = null;
  const output = handleChat({ public: true, start: true, message });
  if (!("agent" in output)) return refuse(store, { state: "STOP" });
  if (store.pending || store.saving || store.view.model?.ready === false || (store.settings && !store.route)) {
    return refuse(store, { state: "SETUP" });
  }
  const { epoch, changes } = store;
  // Even an error from a stale call must not overwrite the current screen.
  const dropped = () => store.epoch !== epoch || store.changes !== changes;
  const call = new AbortController();
  store.calls.add(call);
  // One deadline for the entire consultation turn, including tool use and delegation.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<undefined>(resolve => {
    timer = setTimeout(() => {
      if (!dropped() && !call.signal.aborted) store.deps.onModelFailure?.({ kind: "TIMEOUT", attempted: true });
      resolve(undefined);
      call.abort();
    }, 60_000);
  });
  try {
    // A copy: what R05 does to it does not reach the next call.
    const modelRoute = store.route && { ...store.route };
    const consultation = !!suggest && (modelRoute?.route === "BYOK" || modelRoute?.route === "LOCAL");
    const topics = consultation ? store.topics : undefined;
    let invalidStage: "Intake" | "Planner" | undefined;
    const result = await Promise.race([deadline, store.deps.runAgent(output, { signal: call.signal,
      onInvalidReply: stage => { invalidStage = stage; },
      ...(topics?.length && { topics: [...topics] }),
      callModel: modelCaller(store, call), ...(modelRoute && { modelRoute }) })]);
    if (dropped()) return false;
    if (!isPlainRecord(result)) return refuse(store, { state: "STOP" });
    const { reply, state, code } = result;
    if (state === "STOP" && invalidStage) {
      showState(store, { state: invalidStage === "Intake" ? "INTAKE_FAILED" : "PLANNER_FAILED" });
      return false;
    }
    if (state !== undefined) return refuse(store, { state, code });
    const shown = handleChat({ public: true, reply });
    if (!("display" in shown) || typeof shown.display !== "string") return refuse(store, { state: "STOP" });
    store.view.replies.push(shown.display);
    // Only a current, successfully displayed reply may suggest editable fields.
    if (suggest) {
      const types = suggestedTypes(result);
      if (consultation) store.topics = followUp(topics ?? [], message, types);
      if (types) suggest(types);
    }
    return true;
  } catch {
    if (!dropped()) showCallFailure(store);
    return false;
  } finally {
    clearTimeout(timer);
    store.calls.delete(call);
  }
}
