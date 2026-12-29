import type { ModelCallResult, ModelFailure, ModelMessage, ProviderAddress } from "../../runtime/router/call-byok-model.ts";
/** Names shared by the chat contract, the session and the screen (D17). */

import type { ReportOutput } from "../card/report.ts";
import type { ResetSignal } from "../write/send-write.ts";

export type Stop = { state: "STOP"; calls: 0 };

export type Settings = { mode: "DEFAULT" | "BYOK" | "LOCAL"; provider?: string; model?: string };

/** The report D13 makes. It is shown as received. */
export type Report = ReportOutput["report"];

type Item = Report["items"][number];
type Receipt = Report["receipts"][number];

/** A report as the screen divides it. Every entry is one of `received`; nothing is made up. */
export type ReportView = {
  received: Report;
  /** How many targets were looked into. */
  investigated: number;
  excluded: Item[];
  held: Item[];
  ready: Item[];
  waiting: Item[];
  unavailable: Item[];
  /** "N submitted", counting `receipts` only. */
  submitted: string;
  receipts: Receipt[];
  /** One line for each kind of write that was sent, with how those writes ended. */
  sends: string[];
  /** Sent or tried, with no receipt number to show for it. */
  unconfirmed: Receipt[];
  rejected: Receipt[];
};

export type ChatOutput =
  | { agent: "Intake"; message: string }
  | { settings: Settings }
  | { display: string | Report; code?: string }
  | Stop;

/** The fields of one screen event, copied out of the input. */
export type ChatFields = Record<string, unknown>;

/** One rule of the contract. `undefined` means the next rule decides. */
export type ChatRule = (fields: ChatFields) => ChatOutput | undefined;

/** Closed vocabulary only. Never a transcript, statement, account or permission. */
export type ChatTopic = "SYNTHETIC" | "IMPERSONATION" | "INTIMATE" | "Weave" | "Frame" | "post link";

/**
 * R05. It answers `{ reply }` or `{ state, code? }`; neither is trusted before it is read.
 * `signal` aborts when the settings or the key change or the tab is cleared: nothing
 * more may be sent for this message after that.
 */
export type RunAgent = (
  input: { agent: "Intake"; message: string },
  options: { signal: AbortSignal; modelRoute?: CallerRoute; callModel: CallModel; topics?: readonly ChatTopic[];
    onInvalidReply?: (stage: "Intake" | "Planner") => void },
) => Promise<unknown>;

/** The one way to ask the model for a message. It holds the route and the key itself. */
export type CallModel = (messages: readonly ModelMessage[], guide?: "get_desk_options") => Promise<ModelCallResult>;

export type ModelRoute = { route: string; ready: boolean; state?: string; provider?: string; model?: string };

/**
 * The route R04 answered ready for, for R05 and its sub-agents to ask the model the same
 * way. `provider` and `model` come with BYOK or LOCAL. It never holds the key.
 */
export type CallerRoute = { route: string; ready: true; provider?: string; model?: string };

/** R04. The key is not part of the settings; it is read through `readKey`. */
export type ConfigureModel = (input: {
  settings: Settings;
  readKey: () => string | undefined;
  /** Whether provider, model or key differ from what was last set up. */
  settingsChanged: boolean;
  /** Whether a peer site just tried to change the router or the key. */
  peerChange: boolean;
}) => ModelRoute | Promise<ModelRoute>;

export type ChatDependencies = {
  runAgent: RunAgent;
  configureModel: ConfigureModel;
  /** The desk binds this address to one confirmed provider, model and save. */
  modelAddress?: (route: CallerRoute) => ProviderAddress | undefined;
  onModelFailure?: (failure: ModelFailure) => void;
};

/** Why the last action stopped: the code value and the English text for it. */
export type StopNotice = { display: string; code?: string; text: string };

/** Everything the screen draws. The key is never part of it, only whether one is held. */
export type ChatView = {
  replies: string[];
  error: StopNotice | null;
  report: ReportView | null;
  /** `route` and `ready` as R04 last answered them. */
  model: Pick<ModelRoute, "route" | "ready"> | null;
  keyHeld: boolean;
  modelFailure?: ModelFailure;
  caseAllowed?: boolean;
  recipient?: string;
};

/** What the session actions share. */
export type ChatStore = {
  deps: ChatDependencies;
  view: ChatView;
  /** Conversation-only hints for the same approved connection. Never sent through askForLookup. */
  topics?: readonly ChatTopic[];
  /** How many times the tab was cleared. */
  epoch: number;
  /** How many times settings were given to R04. */
  saves: number;
  /** Whether R04 still has to answer the last of them. */
  saving: boolean;
  /** Kept in memory only. */
  key?: string;
  /** The provider last saved. The key is not carried to another one. */
  provider?: string;
  /** Key readers belong to a single generation, including during configuration. */
  moves: number;
  /** How many times the settings changed. An answer to a message sent before is not used. */
  changes: number;
  /** The settings last given to R04. */
  settings?: Settings;
  /** An earlier connection ended. Only explicit confirmation may enable the new one. */
  pending: boolean;
  /** What R04 last answered ready for. Without it there is nothing a change could end. */
  setUp?: { keyed: boolean };
  /** The route of the settings in use, as R04 answered it. */
  route?: CallerRoute;
  /** One for each call to R05 still on its way. */
  calls: Set<AbortController>;
  /** Aborted and replaced when the settings or key in use change, or the tab is cleared. */
  connection: AbortController;
};

export type ChatSession = {
  /** Whether a reply was shown. If not, the message is still the visitor's to send. */
  send(message: string, suggest?: (types: import("../eligibility/check-eligibility.ts").HarmType[]) => void): Promise<boolean>;
  /** One bounded R05 call, isolated from chat history. */
  askForLookup(messages: readonly ModelMessage[], signal: AbortSignal): Promise<ModelCallResult>;
  showState(result: { state: unknown; code?: unknown }): void;
  saveSettings(settings: unknown, key?: string): Promise<void>;
  pendingChange(): { version: number; provider?: string; model?: string; recipient?: string; canConfirm: boolean } | undefined;
  confirmChange(version: number): Promise<boolean>;
  /** Synchronous revocation, including before queued model or site responses can run. */
  onReset(discard: () => void): void;
  saveKey(key: string): Promise<void>;
  showReport(input: unknown): void;
  clear(): void;
  /** The write path's RESET signal for the connection in use now. */
  resetSignal(): ResetSignal;
  /** A peer site tried to change the router or the key. R04 decides; nothing of the peer's is taken. */
  notePeerChange(): Promise<void>;
  view(): ChatView;
};
