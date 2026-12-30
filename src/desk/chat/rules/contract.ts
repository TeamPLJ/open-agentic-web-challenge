// Pure screen events and their results do not depend on the model or session.
import type { ReportOutput } from "../../card/report.ts";

export type Stop = { state: "STOP"; calls: 0 };

export type Settings = { mode: "DEFAULT" | "BYOK" | "LOCAL"; provider?: string; model?: string };

/** The report D13 makes. It is shown as received. */
export type Report = ReportOutput["report"];

export type ChatOutput =
  | { agent: "Intake"; message: string }
  | { settings: Settings }
  | { display: string | Report; code?: string }
  | Stop;

/** The fields of one screen event, copied out of the input. */
export type ChatFields = Record<string, unknown>;

/** One rule of the contract. `undefined` means the next rule decides. */
export type ChatRule = (fields: ChatFields) => ChatOutput | undefined;
